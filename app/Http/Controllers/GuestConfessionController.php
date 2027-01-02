<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequireFreshModeratorMfa;
use App\Models\CommentOwnership;
use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ConfessionOwnership;
use App\Models\ConfessionRevision;
use App\Models\ModerationAudit;
use App\Models\ModerationOutbox;
use App\Models\ModeratorGrant;
use App\Support\Http\ResponseHeaders;
use App\Support\Lavbe\ConfessionSubmission;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\RoutePatterns;
use App\Support\Lavbe\Subtopics;
use App\Support\Moderation\EditorialCalendar;
use App\Support\Participation\ParticipationService;
use App\Support\Security\GuestSession;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\View\View;
use Symfony\Component\HttpFoundation\Response;

class GuestConfessionController extends Controller
{
    public function create(string $locale, LocaleRegistry $locales, Subtopics $topics): Response|View
    {
        abort_unless($locales->bySegment($locale), 404);

        $category = request()->query('category');
        $subtopic = request()->query('subtopic');
        if (($category === null || $category === '') && is_string($subtopic)) {
            $category = $topics->categoryFor($subtopic);
        }
        $initialCategory = is_string($category) && $locales->category($category) ? $category : null;

        $key = $this->randomToken();
        $expires = now()->addDays((int) config('pwa.draft_retention_days'))->timestamp;

        return $this->privateView('confessions.create', [
            'initialCategory' => $initialCategory,
            'initialSubtopic' => is_string($subtopic) && in_array($subtopic, $topics->keys($initialCategory ?? ''), true) ? $subtopic : null,
            'categories' => collect($locales->catalog()['categories'])->map(fn (array $item): array => [
                'key' => $item['key'],
                'label' => $item['labels'][app()->getLocale()] ?? $item['labels']['en'],
                'description' => $item['descriptions'][app()->getLocale()] ?? $item['descriptions']['en'],
                'icon' => $item['icon'],
            ]),
            'idempotencyKey' => $key,
            'draftAttempt' => request()->user() ? null : $this->draftAttempt(request(), $this->keyedHash($key), $expires),
            'contentLanguages' => $locales->all(),
        ]);
    }

    // This reference only selects the original unique submission. It grants
    // no access to a story and never contains the form key or session ID.
    private function draftAttempt(Request $request, string $digest, int $expires): string
    {
        $reference = $digest.'.'.$expires;

        return $reference.'.'.$this->keyedHash('guest-draft:v1:'.$request->session()->getId().':'.$reference);
    }

    public function deviceIndex(Request $request, string $locale, LocaleRegistry $locales): Response|View
    {
        abort_unless($locales->bySegment($locale), 404);
        $token = $request->cookie('lavbe_device');
        $deviceHash = is_string($token) && preg_match('/^[A-Za-z0-9_-]{40,48}$/', $token) ? $this->keyedHash($token) : null;
        $legacyCookies = $this->legacyOwnerCookieHashes($request);
        $legacyCommentCookies = $this->legacyCommentCookieHashes($request);
        $section = $request->query('section', 'confessions');
        if (in_array($section, ['preferences', 'follows', 'notifications'], true)) {
            return redirect()->route('confessions.device', ['locale' => $locale]);
        }
        abort_unless(in_array($section, ['confessions', 'comments'], true), 404);
        $comments = $section === 'comments';
        $sessionHash = $this->keyedHash($request->session()->getId());
        $user = $request->user();
        $staffId = RequireFreshModeratorMfa::isFresh($request) ? $user->id : null;
        $query = $comments ? ConfessionComment::query()->with('confession:id,locale') : Confession::query();
        $query->whereHas('ownership', function ($ownership) use ($deviceHash, $sessionHash, $staffId): void {
            $ownership->where(function ($guest) use ($deviceHash, $sessionHash): void {
                $guest->whereNull('user_id')->where(function ($matches) use ($deviceHash, $sessionHash): void {
                    $matches->where('session_token_hash', $sessionHash);
                    if ($deviceHash !== null) {
                        $matches->orWhere('device_token_hash', $deviceHash);
                    }
                });
            });
            if ($staffId !== null) {
                $ownership->orWhere('user_id', $staffId);
            }
        });
        foreach (($comments ? $legacyCommentCookies : $legacyCookies) as $publicId => $ownerHash) {
            $query->orWhere(fn ($items) => $items->where('public_id', $publicId)
                ->whereHas('ownership', fn ($ownership) => $ownership->whereNull('user_id')->where('owner_token_hash', $ownerHash)));
        }
        $items = $query->with(['revisions' => fn ($revisions) => $revisions->orderByDesc('revision')->limit(1)])
            ->orderByDesc('created_at')->orderByDesc('id')
            ->paginate((int) config('feed.page_size'))->appends(['section' => $section]);
        abort_if($items->currentPage() > $items->lastPage(), 404);

        return $this->privateView('confessions.device-index', [
            'items' => $items,
            'comments' => $comments,
            'canForgetDevice' => $deviceHash !== null || $legacyCookies !== [] || $legacyCommentCookies !== []
                || ConfessionOwnership::whereNull('user_id')->where('session_token_hash', $sessionHash)->exists()
                || CommentOwnership::whereNull('user_id')->where('session_token_hash', $sessionHash)->exists(),
        ]);
    }

    public function forgetDevice(Request $request, string $locale, LocaleRegistry $locales): Response
    {
        abort_unless($locales->bySegment($locale), 404);
        $token = $request->cookie('lavbe_device');
        $deviceHash = is_string($token) && preg_match('/^[A-Za-z0-9_-]{40,48}$/', $token) ? $this->keyedHash($token) : null;
        $legacyCookies = $this->legacyOwnerCookieHashes($request);
        $legacyCommentCookies = $this->legacyCommentCookieHashes($request);
        $sessionHash = $this->keyedHash($request->session()->getId());
        DB::transaction(function () use ($deviceHash, $legacyCookies, $legacyCommentCookies, $sessionHash): void {
            $ownerships = ConfessionOwnership::query()->whereNull('user_id')
                ->where(function ($query) use ($deviceHash, $sessionHash, $legacyCookies): void {
                    $query->where('session_token_hash', $sessionHash);
                    if ($deviceHash !== null) {
                        $query->orWhere('device_token_hash', $deviceHash);
                    }
                    foreach ($legacyCookies as $publicId => $ownerHash) {
                        $query->orWhere(fn ($legacy) => $legacy->whereHas('confession', fn ($confession) => $confession->where('public_id', $publicId))
                            ->where('owner_token_hash', $ownerHash));
                    }
                })->orderBy('confession_id')->lockForUpdate()->get();
            foreach ($ownerships as $ownership) {
                $ownership->forceFill([
                    'session_token_hash' => $this->keyedHash('revoked-device-session|'.random_bytes(32)),
                    'owner_token_hash' => $this->keyedHash('revoked-device-owner|'.random_bytes(32)),
                    'device_token_hash' => null,
                    'credential_version' => $ownership->credential_version + 1,
                ])->save();
            }

            $commentOwnerships = CommentOwnership::query()->whereNull('user_id')
                ->where(function ($query) use ($deviceHash, $sessionHash, $legacyCommentCookies): void {
                    $query->where('session_token_hash', $sessionHash);
                    if ($deviceHash !== null) {
                        $query->orWhere('device_token_hash', $deviceHash);
                    }
                    foreach ($legacyCommentCookies as $publicId => $ownerHash) {
                        $query->orWhere(fn ($legacy) => $legacy->whereHas('comment', fn ($comment) => $comment->where('public_id', $publicId))
                            ->where('owner_token_hash', $ownerHash));
                    }
                })->orderBy('comment_id')->lockForUpdate()->get();
            foreach ($commentOwnerships as $ownership) {
                $ownership->forceFill([
                    'session_token_hash' => $this->keyedHash('revoked-device-session|'.random_bytes(32)),
                    'owner_token_hash' => $this->keyedHash('revoked-device-owner|'.random_bytes(32)),
                    'device_token_hash' => null,
                    'credential_version' => $ownership->credential_version + 1,
                ])->save();
            }
        }, (int) config('database.transaction_retries'));

        $request->session()->forget(['legacy_transfer', 'lavbe_supported', 'lavbe_support_session', 'lavbe_participation_session', 'confession_recommendations']);
        $request->session()->regenerate(true);
        $response = redirect()->route('confessions.device', ['locale' => $locale])
            ->with('status', __('guest.device_forgotten'))
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_PRIVATE)
            ->header('Referrer-Policy', ResponseHeaders::REFERRER_NO_REFERRER);
        $response->headers->clearCookie('lavbe_device');
        // A single device can own many records without any per-record cookies.
        foreach ($request->cookies->keys() as $cookieName) {
            if (preg_match('/^lavbe_(?:owner|comment)_'.RoutePatterns::UUID_V4.'$/iD', (string) $cookieName) === 1) {
                $response->headers->clearCookie($cookieName);
            }
        }

        return $response;
    }

    public function store(Request $request, string $locale, LocaleRegistry $locales, Subtopics $topics): Response|View
    {
        abort_unless($locales->bySegment($locale), 404);
        $scheduled = $request->routeIs('moderation.calendar.store');
        $staffSubmission = $scheduled || $request->routeIs('moderation.confessions.store');
        if ($limited = $this->rateLimited($request, 'submission', 'guest_submission')) {
            return $limited;
        }

        $categoryKeys = array_column($locales->catalog()['categories'], 'key');
        $contentCodes = array_column($locales->all(), 'code');
        $input = $request->all();
        // Without JavaScript the grouped selector can submit just a subtopic.
        // An explicit parent always wins and a mismatched child must fail.
        if (($input['category_key'] ?? '') === '' && is_string($input['subtopic_key'] ?? null)) {
            $input['category_key'] = $topics->categoryFor($input['subtopic_key']);
        }
        $subtopicKeys = is_string($input['category_key'] ?? null) ? $topics->keys($input['category_key']) : [];
        $validator = Validator::make($input, [
            'title' => ['required', 'string', 'max:'.config('lavbe.limits.confession_title')],
            'author_display_name' => ['nullable', 'string', 'max:'.config('lavbe.limits.author_display_name')],
            'body' => ['required', 'string', function (string $attribute, mixed $value, \Closure $fail): void {
                if (mb_strlen(trim((string) $value), 'UTF-8') > (int) config('lavbe.limits.confession_body')) {
                    $fail(__('guest.validation_body_max', ['limit' => config('lavbe.limits.confession_body')]));
                }
            }],
            'content_locale' => ['sometimes', 'required', 'string', Rule::in($contentCodes)],
            'category_key' => ['bail', $staffSubmission ? 'required' : 'nullable', 'string', Rule::in($categoryKeys)],
            'subtopic_key' => ['bail', 'nullable', 'string', Rule::in($subtopicKeys)],
            'reviews_open' => ['sometimes', 'boolean'],
            'response_expectation' => ['nullable', Rule::in(['share', 'similar', 'advice'])],
            'age_confirmed' => ['accepted'],
            'publish_at' => $scheduled ? ['required', 'string', 'date_format:Y-m-d\TH:i', 'after:now',
                'before_or_equal:'.now()->addDays(config('moderation.calendar.days'))->toDateTimeString()] : ['prohibited'],
            'remember_device' => ['sometimes', 'accepted'],
            'idempotency_key' => ['required', 'string', 'regex:/^[A-Za-z0-9_-]{'.config('lavbe.limits.guest_idempotency_min').','.config('lavbe.limits.guest_idempotency').'}$/'],
        ], [
            'publish_at.*' => __('calendar.window', ['days' => config('moderation.calendar.days')]),
            'body.required' => __('guest.validation_body_required'),
            'age_confirmed.accepted' => __('guest.validation_age_required'),
            'title.required' => __('guest.validation_title_required'),
            'title.max' => __('guest.validation_title_max'),
            'content_locale.*' => __('guest.content_language_invalid'),
            'category_key.*' => __('guest.validation_topic'),
            'subtopic_key.*' => __('topics.invalid'),
            'response_expectation.in' => __('guest.validation_expectation'),
            'idempotency_key.required' => __('guest.validation_refresh'),
            'idempotency_key.regex' => __('guest.validation_refresh'),
            'idempotency_key.string' => __('guest.validation_refresh'),
        ]);

        if ($validator->fails()) {
            $oldInput = $request->only(['title', 'author_display_name', 'body', 'content_locale', 'response_expectation', 'reviews_open', 'age_confirmed', 'remember_device', 'idempotency_key']);
            $oldInput['category_key'] = is_string($input['category_key'] ?? null) ? $input['category_key'] : null;
            $oldInput['subtopic_key'] = is_string($input['subtopic_key'] ?? null) ? $input['subtopic_key'] : null;
            if ($scheduled && is_string($request->input('publish_at'))) {
                $oldInput['publish_at'] = $request->input('publish_at');
            }
            $oldInput['_form_errors'] = array_map(static fn (array $messages): string => $messages[0] ?? '', $validator->errors()->messages());
            $oldInput['_focus_field'] = array_key_first($validator->errors()->messages());

            $destination = $staffSubmission ? 'moderation.confessions.create' : 'confessions.create';

            return redirect()->route($scheduled ? 'moderation.calendar' : $destination, ['locale' => $locale])
                ->withErrors($validator)
                ->withInput($oldInput);
        }
        $data = $validator->validated();
        $contentLocale = $data['content_locale'] ?? $locales->contentCode($locale);
        if ($staffSubmission) {
            abort_unless(ModeratorGrant::activeForLocale($request->user(), $contentLocale)->exists(), 404);
        }

        $data['title'] = trim($data['title']);
        $data['author_display_name'] = isset($data['author_display_name']) ? trim($data['author_display_name']) : null;
        $data['body'] = trim($data['body']);
        $idempotencyHash = $this->keyedHash($data['idempotency_key']);
        if ($request->has('draft_attempt')) {
            $attempt = $request->input('draft_attempt');
            if ($staffSubmission || $request->user() || ! is_string($attempt)
                || ! preg_match('/^([0-9a-f]{64})\.([0-9]{10})\.[0-9a-f]{64}$/D', $attempt, $parts)
                || (int) $parts[2] <= now()->timestamp
                || ! hash_equals($this->draftAttempt($request, $parts[1], (int) $parts[2]), $attempt)) {
                return $this->privateView('confessions.conflict', [], 409);
            }
            // The original request may still be in flight. Use the same
            // unique index and transaction as an ordinary form submission.
            $idempotencyHash = $parts[1];
        }
        $accountOwnerId = $staffSubmission ? $request->user()->id : null;
        $rememberDevice = $accountOwnerId === null && $request->boolean('remember_device');
        $deviceToken = $rememberDevice ? ($request->cookie('lavbe_device') ?: $this->deviceTokenForSubmission($idempotencyHash)) : null;
        $sessionTokenHash = $this->keyedHash($request->session()->getId());
        $fingerprint = $this->keyedHash(json_encode([
            'locale' => $contentLocale,
            'owner_user_id' => $accountOwnerId,
            ...((bool) ($data['reviews_open'] ?? true) ? [] : ['reviews_open' => false]),
            'title' => $data['title'],
            'body' => $data['body'],
            'category_key' => $data['category_key'] ?? null,
            ...(isset($data['subtopic_key']) ? ['subtopic_key' => $data['subtopic_key']] : []),
            'response_expectation' => $data['response_expectation'] ?? null,
            'author_display_name' => trim((string) ($request->input('author_display_name') ?? '')),
            'age_confirmed' => true,
        ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));

        if ($scheduled) {
            app(EditorialCalendar::class)->schedule(
                $request->user(), $data, $contentLocale, $this->keyedHash('calendar:'.$accountOwnerId.':'.$idempotencyHash),
                $this->keyedHash($fingerprint.'|'.$data['publish_at']),
            );

            return redirect()->route('moderation.calendar', ['locale' => $locale])
                ->with('calendar_status', 'scheduled')
                ->with('calendar_submission', $idempotencyHash);
        }

        if ($request->has('draft_attempt')) {
            $previous = $this->previousSubmission($request, $idempotencyHash, $fingerprint, $deviceToken);
            if ($previous) {
                return $previous;
            }
        }

        for ($aliasAttempt = 0; $aliasAttempt < 5; $aliasAttempt++) {
            try {
                [$confession, $recoveryCode] = DB::transaction(function () use ($data, $idempotencyHash, $fingerprint, $deviceToken, $sessionTokenHash, $accountOwnerId, $staffSubmission, $request, $contentLocale): array {
                    return app(ConfessionSubmission::class)->create(
                        $data, $contentLocale, $idempotencyHash, $fingerprint, $sessionTokenHash,
                        $accountOwnerId, $deviceToken ? $this->keyedHash($deviceToken) : null,
                        $staffSubmission ? $request->user() : null,
                    );
                });
                break;
            } catch (QueryException $exception) {
                if ($aliasAttempt < 4 && ConfessionSubmission::aliasCollision($exception)) {
                    continue;
                }

                return $this->previousSubmission($request, $idempotencyHash, $fingerprint, $deviceToken)
                    ?? $this->submissionFailure($exception);
            }
        }

        $response = $this->privateView($request->routeIs('moderation.confessions.store') ? 'moderation.confession-submitted' : 'confessions.submitted', [
            'confession' => $confession,
            'recoveryCode' => $recoveryCode,
            'hasPublicName' => ! empty($data['author_display_name']),
        ], 201);
        if ($deviceToken !== null && $request->cookie('lavbe_device') !== $deviceToken) {
            $secure = $request->isSecure() || app()->environment('production');
            $response->headers->setCookie(cookie('lavbe_device', $deviceToken, (int) config('lavbe.cookies.owner_minutes'), '/', null, $secure, true, false, 'strict'));
        }

        return $response;
    }

    private function previousSubmission(Request $request, string $idempotencyHash, string $fingerprint, ?string $deviceToken): ?Response
    {
        try {
            $confession = Confession::query()->with('ownership')->where('submission_key_hash', $idempotencyHash)->first();
        } catch (QueryException $lookupException) {
            return $this->submissionFailure($lookupException);
        }
        if (! $confession) {
            return null;
        }
        if (! $this->owns($request, $confession) || ! hash_equals((string) $confession->payload_fingerprint, $fingerprint)) {
            return $this->privateView('confessions.conflict', [], 409);
        }

        $response = $this->privateView('confessions.duplicate', ['confession' => $confession]);
        $ownership = $confession->ownership;
        if ($deviceToken === null || $request->hasCookie('lavbe_device') || ! is_string($ownership->device_token_hash)
            || (int) $ownership->credential_version !== 1
            || ! hash_equals((string) $ownership->session_token_hash, $this->keyedHash($request->session()->getId()))) {
            return $response;
        }

        // A retry can resend only the original device cookie. Never replace a stored grant.
        if (! hash_equals($ownership->device_token_hash, $this->keyedHash($deviceToken))) {
            // Older submissions used the raw form key, available only on a same-form retry.
            $originalKey = $request->input('idempotency_key');
            if (! hash_equals($idempotencyHash, $this->keyedHash($originalKey))) {
                return $response;
            }
            $deviceToken = $this->deviceTokenForSubmission($originalKey, legacy: true);
            if (! hash_equals($ownership->device_token_hash, $this->keyedHash($deviceToken))) {
                return $response;
            }
        }
        $secure = $request->isSecure() || app()->environment('production');
        $response->headers->setCookie(cookie('lavbe_device', $deviceToken, (int) config('lavbe.cookies.owner_minutes'), '/', null, $secure, true, false, 'strict'));

        return $response;
    }

    public function status(Request $request, string $locale, string $publicId): Response|View
    {
        $confession = Confession::query()->where('public_id', $publicId)->first();
        if (! $confession || ! $this->owns($request, $confession)) {
            return $this->privateView('confessions.not-found', [], 404);
        }

        return $this->privateView('confessions.status', [
            'confession' => $confession->load(['revisions' => fn ($query) => $query->orderByDesc('revision')->limit(1)]),
        ]);
    }

    public function revise(Request $request, string $locale, string $publicId): Response
    {
        $confession = Confession::query()->where('public_id', $publicId)->first();
        if (! $confession || ! $this->owns($request, $confession)) {
            return $this->privateView('confessions.not-found', [], 404);
        }
        if ($limited = $this->rateLimited($request, 'owner-revision', 'guest_owner_transition')) {
            return $limited;
        }
        $data = $request->validate([
            'expected_lock_version' => ['required', 'integer', 'min:1'],
            'title' => ['required', 'string', 'max:'.config('lavbe.limits.confession_title')],
            'body' => ['required', 'string', 'max:'.config('lavbe.limits.confession_body')],
            'author_display_name' => ['nullable', 'string', 'max:'.config('lavbe.limits.author_display_name')],
        ]);

        DB::transaction(function () use ($request, $confession, $data): void {
            $locked = Confession::query()->whereKey($confession->id)->lockForUpdate()->firstOrFail();
            abort_unless($this->owns($request, $locked), 404);
            abort_unless($locked->lock_version === (int) $data['expected_lock_version'], 409);
            $latest = $locked->revisions()->orderByDesc('revision')->firstOrFail();
            abort_unless($locked->canSubmitRevision($latest), 409);
            $locked->revisions()->where('status', 'pending')->update(['status' => 'cancelled', 'updated_at' => now()]);
            $locked->revisions()->create($latest->only(['category_key', 'subtopic_key', 'response_expectation']) + [
                'author_display_name' => array_key_exists('author_display_name', $data) ? ($data['author_display_name'] ?: null) : $latest->author_display_name,
                'revision' => $latest->revision + 1,
                'title' => $data['title'],
                'body' => $data['body'],
                'status' => 'pending',
            ]);
            $locked->increment('lock_version');
        }, (int) config('database.transaction_retries'));

        return redirect()->route('confessions.status', ['locale' => $locale, 'publicId' => $publicId]);
    }

    public function canManage(Request $request, Confession $confession): bool
    {
        return $this->owns($request, $confession);
    }

    public function withdraw(Request $request, string $locale, string $publicId): Response
    {
        return $this->ownerTransition($request, $publicId, 'withdraw');
    }

    public function requestRepublish(Request $request, string $locale, string $publicId): Response
    {
        return $this->ownerTransition($request, $publicId, 'request_republish');
    }

    private function ownerTransition(Request $request, string $publicId, string $action): Response
    {
        if ($limited = $this->rateLimited($request, 'owner-transition', 'guest_owner_transition')) {
            return $limited;
        }
        $field = $action === 'withdraw' ? 'confirm_withdraw' : 'confirm_republish';
        $validator = Validator::make($request->all(), [
            'expected_lock_version' => ['required', 'integer', 'min:1'],
            'idempotency_key' => ['required', 'regex:/^[a-f0-9]{'.config('lavbe.limits.idempotency_key').'}$/'],
            $field => ['accepted'],
        ]);
        if ($validator->fails()) {
            return $this->privateView('confessions.conflict', [], 422);
        }
        $data = $validator->validated();
        $idempotencyHash = hash_hmac('sha256', 'owner|'.$publicId.'|'.$action.'|'.$data['idempotency_key'], (string) config('app.key'));
        $fingerprint = hash_hmac('sha256', json_encode([
            'public_id' => $publicId,
            'action' => $action,
            'expected_lock_version' => (int) $data['expected_lock_version'],
        ], JSON_THROW_ON_ERROR), (string) config('app.key'));

        $confession = DB::transaction(function () use ($request, $publicId, $action, $data, $idempotencyHash, $fingerprint): ?Confession {
            $confession = Confession::query()->where('public_id', $publicId)->lockForUpdate()->first();
            if (! $confession || ! $this->owns($request, $confession)) {
                return null;
            }
            $existing = ModerationAudit::query()->where('idempotency_hash', $idempotencyHash)->first();
            if ($existing) {
                abort_unless(hash_equals((string) $existing->idempotency_fingerprint, $fingerprint), 409);

                return $confession;
            }
            $expectedVersion = (int) $data['expected_lock_version'];
            $mayCloseFromOlderView = $action === 'withdraw' && $expectedVersion < $confession->lock_version;
            abort_unless($confession->lock_version === $expectedVersion || $mayCloseFromOlderView, 409);
            $previousState = $confession->status;
            $revisionId = null;

            if ($action === 'withdraw') {
                abort_unless(in_array($confession->status, ['unpublished', 'public'], true), 409);
                $revisionId = $confession->public_revision_id
                    ?: $confession->revisions()->where('status', 'pending')->orderByDesc('revision')->value('id');
                $confession->revisions()->where('status', 'pending')->update(['status' => 'cancelled', 'updated_at' => now()]);
                $confession->forceFill(['status' => 'withdrawn', 'republish_requested_at' => null, 'staff_assignee_id' => null]);
                $eventType = 'withdraw';
                $decision = 'owner_withdraw';
            } else {
                abort_unless($confession->status === 'withdrawn' && $confession->public_revision_id, 409);
                $publicRevision = ConfessionRevision::query()->whereKey($confession->public_revision_id)->firstOrFail();
                $nextRevision = (int) $confession->revisions()->max('revision') + 1;
                $revision = $confession->revisions()->create([
                    'revision' => $nextRevision,
                    'title' => $publicRevision->title,
                    'author_display_name' => $publicRevision->author_display_name,
                    'body' => $publicRevision->body,
                    'category_key' => $publicRevision->category_key,
                    'subtopic_key' => $publicRevision->subtopic_key,
                    'response_expectation' => $publicRevision->response_expectation,
                    'status' => 'pending',
                ]);
                $revisionId = $revision->id;
                $confession->republish_requested_at = now();
                $eventType = null;
                $decision = 'owner_republish_request';
            }

            $confession->lock_version++;
            if ($eventType !== null) {
                $confession->visibility_version++;
            }
            $confession->save();

            $publicRevision = $confession->public_revision_id
                ? ConfessionRevision::query()->whereKey($confession->public_revision_id)->first()
                : null;
            $publicHash = $publicRevision
                ? hash_hmac('sha256', json_encode([
                    $publicRevision->title, $publicRevision->body, $publicRevision->category_key,
                    ...($publicRevision->subtopic_key !== null ? [$publicRevision->subtopic_key] : []),
                ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), (string) config('app.key'))
                : null;
            ModerationAudit::query()->create([
                'actor_user_id' => null,
                'grant_snapshot' => ['source' => 'verified_guest_ownership'],
                'target_type' => 'confession',
                'target_key' => (string) $confession->id,
                'target_public_id' => $confession->public_id,
                'revision_id' => $revisionId,
                'decision' => $decision,
                'reason_code' => $action === 'withdraw' ? 'owner_withdrawal' : 'owner_requested_republication',
                'previous_state' => $previousState,
                'new_state' => $confession->status,
                'expected_lock_version' => (int) $data['expected_lock_version'],
                'resulting_lock_version' => $confession->lock_version,
                'previous_public_revision_hash' => $publicHash,
                'new_public_revision_hash' => $publicHash,
                'idempotency_hash' => $idempotencyHash,
                'idempotency_fingerprint' => $fingerprint,
                'request_id' => (string) ($request->header('X-Request-Id') ?: Str::uuid()),
                'created_at' => now(),
            ]);
            if ($eventType !== null) {
                ModerationOutbox::query()->create([
                    'event_key' => hash('sha256', $confession->public_id.'|'.$confession->visibility_version.'|'.$eventType),
                    'target_public_id' => $confession->public_id,
                    'event_type' => $eventType,
                    'visibility_version' => $confession->visibility_version,
                    'revision_id' => $revisionId,
                    'revision_hash' => $publicHash,
                    'locale' => $confession->locale,
                    'category_key' => $confession->category_key,
                    'occurred_at' => now(),
                ]);
            }

            return $confession;
        }, (int) config('database.transaction_retries'));

        if (! $confession) {
            return $this->privateView('confessions.not-found', [], 404);
        }

        return redirect()->route('confessions.status', ['locale' => app(LocaleRegistry::class)->urlSegment(app()->getLocale()), 'publicId' => $publicId])
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE);
    }

    public function recoveryForm(string $locale, string $publicId): Response|View
    {
        return $this->privateView('confessions.recover', compact('publicId'));
    }

    public function recover(Request $request, string $locale, ?string $publicId = null): Response|View
    {
        if ($limited = $this->rateLimited($request, 'recovery', 'guest_recovery')) {
            return $limited;
        }

        $validator = Validator::make($request->all(), [
            'recovery_code' => ['required', 'string', 'regex:/^[A-Za-z0-9_-]{'.config('lavbe.limits.recovery_code_min').','.config('lavbe.limits.recovery_code').'}$/'],
        ], ['recovery_code.regex' => __('guest.write_not_found'), 'recovery_code.required' => __('guest.write_not_found')]);
        if ($validator->fails()) {
            if ($publicId === null) {
                return redirect()->route('confessions.device', ['locale' => $locale])->withErrors($validator);
            }

            return redirect()->route('confessions.recovery.form', [
                'locale' => $locale,
                'publicId' => $publicId,
            ])->withErrors($validator);
        }
        $data = $validator->validated();

        if ($publicId === null) {
            $proof = $this->keyedHash($data['recovery_code']);
            $story = ConfessionOwnership::whereNull('user_id')->where('recovery_token_hash', $proof)->first()?->confession;
            if (! $story) {
                $comment = CommentOwnership::whereNull('user_id')->where('recovery_token_hash', $proof)->first()?->comment;
                if (! $comment) {
                    return $this->privateView('confessions.not-found', [], 404);
                }

                return app(ParticipationController::class)->recover($request, $locale, $comment->public_id, app(ParticipationService::class));
            }
            $publicId = $story->public_id;
        }
        $rememberDevice = $request->boolean('remember_device');
        $deviceToken = $rememberDevice ? ($request->cookie('lavbe_device') ?: $this->deviceTokenForRecovery($data['recovery_code'])) : null;
        $rotatedRecoveryCode = $this->randomToken();
        $confession = DB::transaction(function () use ($publicId, $data, $deviceToken, $rotatedRecoveryCode, $request): ?Confession {
            $confession = Confession::query()->where('public_id', $publicId)->lockForUpdate()->first();
            if (! $confession) {
                return null;
            }
            $ownership = ConfessionOwnership::query()->where('confession_id', $confession->id)->lockForUpdate()->first();
            if (! $ownership || $ownership->user_id !== null || ! hash_equals($ownership->recovery_token_hash, $this->keyedHash($data['recovery_code']))) {
                return null;
            }

            GuestSession::rotate($request);
            $newSessionHash = $this->keyedHash($request->session()->getId());
            $ownership->forceFill([
                'session_token_hash' => $newSessionHash,
                'owner_token_hash' => $newSessionHash,
                'recovery_token_hash' => $this->keyedHash($rotatedRecoveryCode),
                'device_token_hash' => $deviceToken ? $this->keyedHash($deviceToken) : null,
                'credential_version' => $ownership->credential_version + 1,
            ])->save();

            return $confession;
        });
        if (! $confession) {
            return $this->privateView('confessions.not-found', [], 404);
        }

        $response = $this->privateView('confessions.recovered', [
            'confession' => $confession,
            'recoveryCode' => $rotatedRecoveryCode,
        ]);
        $response->headers->clearCookie($this->ownerCookieName($confession));
        if ($deviceToken !== null && $request->cookie('lavbe_device') !== $deviceToken) {
            $secure = $request->isSecure() || app()->environment('production');
            $response->headers->setCookie(cookie('lavbe_device', $deviceToken, (int) config('lavbe.cookies.owner_minutes'), '/', null, $secure, true, false, 'strict'));
        }

        return $response;
    }

    private function owns(Request $request, Confession $confession): bool
    {
        $token = $request->cookie($this->ownerCookieName($confession));
        $ownership = $confession->ownership;
        if ($ownership?->user_id !== null) {
            return (int) $request->user()?->getAuthIdentifier() === (int) $ownership->user_id
                && RequireFreshModeratorMfa::isFresh($request);
        }
        $sessionHash = $ownership?->session_token_hash;
        $ownerCookieHash = $ownership?->owner_token_hash;
        $sessionMatches = is_string($sessionHash) && hash_equals($sessionHash, $this->keyedHash($request->session()->getId()));
        $cookieMatches = is_string($token) && is_string($ownerCookieHash) && hash_equals($ownerCookieHash, $this->keyedHash($token));
        $deviceToken = $request->cookie('lavbe_device');
        $deviceMatches = is_string($deviceToken) && is_string($ownership?->device_token_hash)
            && hash_equals($ownership->device_token_hash, $this->keyedHash($deviceToken));

        return $sessionMatches || $cookieMatches || $deviceMatches;
    }

    private function ownerCookieName(Confession $confession): string
    {
        return 'lavbe_owner_'.$confession->public_id;
    }

    private function randomToken(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }

    private function deviceTokenForSubmission(string $submission, bool $legacy = false): string
    {
        // The signed draft carries the original submission digest across form and locale changes.
        $scope = $legacy ? 'remembered-device|' : 'remembered-device-v2|';

        return rtrim(strtr(base64_encode(hash_hmac('sha256', $scope.$submission, (string) config('app.key'), true)), '+/', '-_'), '=');
    }

    private function deviceTokenForRecovery(string $recoveryCode): string
    {
        return rtrim(strtr(base64_encode(hash_hmac('sha256', 'remembered-device-recovery|'.$recoveryCode, (string) config('app.key'), true)), '+/', '-_'), '=');
    }

    /** @return array<string, string> UUID => owner-token HMAC */
    private function legacyOwnerCookieHashes(Request $request): array
    {
        $legacy = [];
        foreach ($request->cookies->all() as $name => $token) {
            if (is_string($token) && preg_match('/^[A-Za-z0-9_-]{40,48}$/', $token)
                && preg_match('/^lavbe_owner_('.RoutePatterns::UUID_V4.')$/i', (string) $name, $matches) === 1) {
                $legacy[strtolower($matches[1])] = $this->keyedHash($token);
            }
        }

        return $legacy;
    }

    /** @return array<string, string> UUID => owner-token HMAC */
    private function legacyCommentCookieHashes(Request $request): array
    {
        $legacy = [];
        foreach ($request->cookies->all() as $name => $token) {
            if (is_string($token) && preg_match('/^[A-Za-z0-9_-]{40,48}$/', $token)
                && preg_match('/^lavbe_comment_('.RoutePatterns::UUID_V4.')$/i', (string) $name, $matches) === 1) {
                $legacy[strtolower($matches[1])] = $this->keyedHash($token);
            }
        }

        return $legacy;
    }

    private function keyedHash(string $value): string
    {
        return hash_hmac('sha256', $value, (string) config('app.key'));
    }

    private function rateLimited(Request $request, string $action, string $limitKey): ?Response
    {
        $limit = config('lavbe.rate_limits.actions.'.$limitKey);
        $identity = $request->routeIs('moderation.*')
            ? $action.'|staff|'.$request->user()->id
            : $action.'|'.(string) $request->ip();
        $key = 'lavbe:guest-rate:'.hash_hmac('sha256', $identity, (string) config('app.key'));
        if (RateLimiter::tooManyAttempts($key, $limit['attempts'])) {
            return $this->privateView('confessions.limited', [], 429)
                ->header('Retry-After', (string) RateLimiter::availableIn($key));
        }

        RateLimiter::hit($key, $limit['decay_seconds']);

        return null;
    }

    private function submissionFailure(QueryException $exception): Response
    {
        Log::warning('Guest confession submission could not be stored.', [
            'sqlstate' => $exception->errorInfo[0] ?? 'unknown',
        ]);

        return $this->privateView('confessions.unavailable', [], 503);
    }

    private function privateView(string $view, array $data = [], int $status = 200): Response
    {
        return response()->view($view, $data, $status)
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->header('Pragma', 'no-cache')
            ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_PRIVATE)
            ->header('Referrer-Policy', ResponseHeaders::REFERRER_NO_REFERRER);
    }
}
