<?php

namespace App\Http\Controllers;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Support\Http\ResponseHeaders;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\RoutePatterns;
use App\Support\Moderation\AppealService;
use App\Support\Participation\ParticipationService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Validator;
use Symfony\Component\HttpFoundation\Response;

class ParticipationController extends Controller
{
    public function supported(Request $request, string $locale, LocaleRegistry $locales): Response
    {
        abort_unless($locales->bySegment($locale), 404);
        $ids = $request->session()->get('lavbe_supported', []);
        $ids = is_array($ids) ? array_slice(array_values(array_unique(array_filter($ids, 'is_string'))), -(int) config('lavbe.limits.supported_session_items')) : [];
        $query = Confession::query()->public()->whereIn('public_id', $ids)->withPublicActivity();
        if ($ids !== []) {
            $positions = array_map(fn (int $position): string => 'WHEN ? THEN '.$position, array_keys($ids));
            $query->orderByRaw('CASE public_id '.implode(' ', $positions).' END DESC', $ids);
        }
        $confessions = $query->paginate((int) config('lavbe.pagination.supported'));
        abort_if($confessions->currentPage() > $confessions->lastPage(), 404);

        return response()->view('participation.supported', compact('confessions'))
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_PRIVATE)
            ->header('Referrer-Policy', ResponseHeaders::REFERRER_NO_REFERRER);
    }

    public function commentForm(string $locale, string $publicId, LocaleRegistry $locales): Response
    {
        $story = Confession::query()->public()->where('locale', $locales->contentCode($locale))
            ->where('public_id', $publicId)->firstOrFail();

        return response()->view('participation.comment-form', ['story' => $story])
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_PRIVATE)
            ->header('Referrer-Policy', ResponseHeaders::REFERRER_NO_REFERRER);
    }

    public function comment(Request $request, string $locale, string $publicId, ParticipationService $participation): Response
    {
        if ($limited = $this->limit($request, 'comment')) {
            return $limited;
        }
        $request->merge(['body' => is_string($request->input('body')) ? trim($request->input('body')) : $request->input('body')]);
        $validator = Validator::make($request->all(), [
            'body' => ['required', 'string', 'max:'.config('lavbe.limits.comment_body')],
            'idempotency_key' => ['required', 'regex:/^[a-f0-9]{'.config('lavbe.limits.idempotency_key').'}$/'],
            'parent_public_id' => ['nullable', 'regex:/^'.RoutePatterns::UUID_V4.'$/'],
            'remember_device' => ['sometimes', 'accepted'],
        ]);
        if ($validator->fails()) {
            $input = $request->except(['_token', '_comment_body_error']);
            if ($validator->errors()->has('body')) {
                $input['_comment_body_error'] = $validator->errors()->first('body');
            }

            return back()->withErrors($validator)->withInput($input);
        }
        $data = $validator->validated();
        $body = $data['body'];
        $deviceToken = $request->boolean('remember_device') ? $this->deviceToken($request) : null;
        $result = $participation->submitComment($request, $publicId, $body, $data['idempotency_key'], $data['parent_public_id'] ?? null, $deviceToken);
        $response = response()->view('participation.submitted', [
            'confession' => $result['confession'],
            'comment' => $result['comment'],
            'recoveryCode' => $result['recovery_code'],
        ], 201);
        if ($deviceToken !== null) {
            $response->headers->setCookie(cookie(
                'lavbe_device',
                $deviceToken,
                (int) config('lavbe.cookies.owner_minutes'),
                '/',
                null,
                $request->isSecure() || app()->environment('production'),
                true,
                false,
                'strict',
            ));
        }

        return $response;
    }

    public function commentReaction(Request $request, string $locale, string $publicId, string $commentPublicId, ParticipationService $participation): Response
    {
        if ($limited = $this->limit($request, 'comment_reaction')) {
            return $limited;
        }
        $data = Validator::make($request->all(), [
            'action' => ['required', 'in:react,unreact'],
            'idempotency_key' => ['required', 'regex:/^[a-f0-9]{'.config('lavbe.limits.idempotency_key').'}$/'],
        ])->validate();
        $participation->setCommentReaction($request, $publicId, $commentPublicId, $data['action'] === 'react', $data['idempotency_key']);

        $context = array_intersect_key($request->query(), array_flip(['comments_page', 'continuations_page', 'reply_page']));
        $thread = $request->query('thread');
        if (is_string($thread) && preg_match('/^'.RoutePatterns::UUID_V4.'$/D', $thread) === 1) {
            $context['thread'] = $thread;
        }

        return redirect()->to(route('confessions.public', ['locale' => $locale, 'publicId' => $publicId] + $context).'#comment-'.$commentPublicId);
    }

    public function continuation(Request $request, string $locale, string $publicId, ParticipationService $participation): Response
    {
        if ($limited = $this->limit($request, 'continuation')) {
            return $limited;
        }
        $data = Validator::make($request->all(), [
            'body' => ['required', 'string', 'max:'.config('lavbe.limits.continuation_body')],
            'idempotency_key' => ['required', 'regex:/^[a-f0-9]{'.config('lavbe.limits.idempotency_key').'}$/'],
            'confirm_continuation' => ['accepted'],
        ])->validateWithBag('continuation');
        $body = trim((string) $data['body']);
        abort_if($body === '' || mb_strlen($body, 'UTF-8') > (int) config('lavbe.limits.continuation_body'), 422);
        $participation->submitContinuation($request, $publicId, $body, $data['idempotency_key']);

        return redirect()->route('confessions.status', ['locale' => $locale, 'publicId' => $publicId])->with('status', __('participation.continuation_pending'));
    }

    public function respond(Request $request, string $locale, string $publicId, string $commentPublicId, ParticipationService $participation): Response
    {
        if ($limited = $this->limit($request, 'author_response')) {
            return $limited;
        }
        $request->merge(['body' => is_string($request->input('body')) ? trim($request->input('body')) : $request->input('body')]);
        $validator = Validator::make($request->all(), [
            'body' => ['required', 'string', 'max:'.config('lavbe.limits.response_body')],
            'replace_revision' => ['sometimes', 'integer', 'min:1'],
            'idempotency_key' => ['required', 'regex:/^[a-f0-9]{'.config('lavbe.limits.idempotency_key').'}$/'],
        ]);
        if ($validator->fails()) {
            $input = $request->except(['_token', '_response_body_error']);
            $input['response_comment_public_id'] = $commentPublicId;
            if ($validator->errors()->has('body')) {
                $input['_response_body_error'] = $validator->errors()->first('body');
            }

            return back()->withErrors($validator)->withInput($input);
        }
        $data = $validator->validated();
        $body = $data['body'];
        $participation->respondToComment($request, $publicId, $commentPublicId, $body, $data['idempotency_key'], isset($data['replace_revision']) ? (int) $data['replace_revision'] : null);

        return redirect()->route('confessions.public', ['locale' => $locale, 'publicId' => $publicId])->with('status', __('participation.response_pending'));
    }

    public function support(Request $request, string $locale, string $publicId, ParticipationService $participation): Response
    {
        if ($limited = $this->limit($request, 'support')) {
            return $limited;
        }
        $data = Validator::make($request->all(), [
            'action' => ['required', 'in:support,unsupport'],
            'idempotency_key' => ['required', 'regex:/^[a-f0-9]{'.config('lavbe.limits.idempotency_key').'}$/'],
        ])->validate();
        $hasSupport = $participation->setSupport($request, $publicId, $data['action'] === 'support', $data['idempotency_key']);
        $ids = $request->session()->get('lavbe_supported', []);
        $ids = is_array($ids) ? $ids : [];
        $ids = $hasSupport ? [...$ids, $publicId] : array_values(array_diff($ids, [$publicId]));
        $request->session()->put('lavbe_supported', array_slice(array_values(array_unique($ids)), -(int) config('lavbe.limits.supported_session_items')));

        return redirect()->route('confessions.public', ['locale' => $locale, 'publicId' => $publicId]);
    }

    public function reviews(Request $request, string $locale, string $publicId, ParticipationService $participation): Response
    {
        $data = Validator::make($request->all(), [
            'open' => ['required', 'boolean'],
            'idempotency_key' => ['required', 'regex:/^[a-f0-9]{'.config('lavbe.limits.idempotency_key').'}$/'],
        ])->validate();
        $participation->setReviewsOpen($request, $publicId, (bool) $data['open'], $data['idempotency_key']);

        return redirect()->route('confessions.status', ['locale' => $locale, 'publicId' => $publicId])->with('status', __('participation.reviews_saved'));
    }

    public function commentStatus(Request $request, string $locale, string $commentPublicId, ParticipationService $participation, AppealService $appeals): Response
    {
        $comment = ConfessionComment::query()
            ->with(['confession', 'revisions' => fn ($query) => $query->orderByDesc('revision')->limit(1)])
            ->withExists(['confession as has_public_story' => fn ($query) => $query->public()])
            ->where('public_id', $commentPublicId)->firstOrFail();
        abort_unless($participation->ownsComment($request, $comment), 404);

        $appealState = $appeals->commentAppealState($comment);

        return response()->view('participation.comment-status', compact('comment', 'appealState'))
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_NO_ARCHIVE)
            ->header('Referrer-Policy', ResponseHeaders::REFERRER_NO_REFERRER);
    }

    public function recoveryForm(string $locale, string $commentPublicId): Response
    {
        abort_unless(ConfessionComment::query()->where('public_id', $commentPublicId)->exists(), 404);

        return response()->view('participation.comment-recover', compact('commentPublicId'))
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_NO_ARCHIVE)
            ->header('Referrer-Policy', ResponseHeaders::REFERRER_NO_REFERRER);
    }

    public function recover(Request $request, string $locale, string $commentPublicId, ParticipationService $participation): Response
    {
        if ($limited = $this->limit($request, 'comment_recovery')) {
            return $limited;
        }
        $data = Validator::make($request->all(), [
            'recovery_code' => ['required', 'string', 'min:'.config('lavbe.limits.recovery_code_min'), 'max:'.config('lavbe.limits.recovery_code'), 'regex:/^[A-Za-z0-9_-]+$/'],
            'remember_device' => ['sometimes', 'accepted'],
        ])->validate();
        $deviceToken = $request->boolean('remember_device') ? $this->deviceToken($request) : null;
        $result = $participation->recoverComment($request, $commentPublicId, $data['recovery_code'], $deviceToken);
        $response = response()->view('confessions.recovered', [
            'comment' => $result['comment'], 'recoveryCode' => $result['recovery_code'],
        ])->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_PRIVATE)
            ->header('Referrer-Policy', ResponseHeaders::REFERRER_NO_REFERRER);
        if ($deviceToken !== null) {
            $response->headers->setCookie(cookie(
                'lavbe_device',
                $deviceToken,
                (int) config('lavbe.cookies.owner_minutes'),
                '/',
                null,
                $request->isSecure() || app()->environment('production'),
                true,
                false,
                'strict',
            ));
        }

        return $response;
    }

    public function withdrawComment(Request $request, string $locale, string $commentPublicId, ParticipationService $participation): Response
    {
        $data = Validator::make($request->all(), [
            'confirm_withdraw' => ['accepted'],
            'idempotency_key' => ['required', 'regex:/^[a-f0-9]{'.config('lavbe.limits.idempotency_key').'}$/'],
        ])->validate();
        $participation->withdrawComment($request, $commentPublicId, $data['idempotency_key']);

        return redirect()->route('confessions.device', ['locale' => $locale, 'section' => 'comments'])
            ->with('status', __('notebook.removed'));
    }

    private function limit(Request $request, string $action): ?Response
    {
        $limit = config('lavbe.rate_limits.actions.'.$action);
        $key = 'participation:'.hash_hmac('sha256', $action.'|'.(string) $request->ip(), (string) config('app.key'));
        if (RateLimiter::tooManyAttempts($key, $limit['attempts'])) {
            return response()->view('confessions.limited', [], 429)
                ->header('Retry-After', (string) RateLimiter::availableIn($key))
                ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
                ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_NO_ARCHIVE);
        }
        RateLimiter::hit($key, $limit['decay_seconds']);

        return null;
    }

    private function deviceToken(Request $request): string
    {
        $existing = $request->cookie('lavbe_device');
        if (is_string($existing) && preg_match('/^[A-Za-z0-9_-]{40,48}$/', $existing) === 1) {
            return $existing;
        }

        return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }
}
