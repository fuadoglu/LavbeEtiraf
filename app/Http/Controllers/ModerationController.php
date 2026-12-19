<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequireModeratorAccount;
use App\Models\CommentResponse;
use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ConfessionContinuation;
use App\Models\ConfessionRevision;
use App\Models\ModerationAppeal;
use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Models\ReportGroup;
use App\Models\ReportSubmission;
use App\Support\Analytics\ExternalTags;
use App\Support\Automation\Engine;
use App\Support\Automation\Review\ReviewMonitor;
use App\Support\Http\ResponseHeaders;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Moderation\AppealService;
use App\Support\Moderation\DecisionReasons;
use App\Support\Moderation\EditorialCalendar;
use App\Support\Moderation\ModerationService;
use App\Support\Moderation\ReportService;
use App\Support\Moderation\StaffDestination;
use App\Support\Moderation\WorkspaceAssignment;
use Illuminate\Database\Eloquent\Builder as ModelQuery;
use Illuminate\Database\Query\Builder as Query;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\View\View;
use Symfony\Component\HttpFoundation\Response;

class ModerationController extends Controller
{
    public function cancelScheduled(Request $request, string $locale, int $entry, EditorialCalendar $calendar): Response
    {
        $calendar->cancel($entry, $request->user());

        return redirect()->route('moderation.calendar', ['locale' => $locale])->with('calendar_status', 'cancelled');
    }

    public function createConfession(Request $request, string $locale, LocaleRegistry $locales): Response|View
    {
        abort_unless($locales->bySegment($locale), 404);
        $contentLanguages = $this->contentLanguages($request, $locales);
        abort_if($contentLanguages === [], 404);
        $interfaceLanguage = $locales->contentCode($locale);
        $defaultContentLocale = in_array($interfaceLanguage, array_column($contentLanguages, 'code'), true)
            ? $interfaceLanguage
            : $contentLanguages[0]['code'];

        $schedule = $request->routeIs('moderation.calendar');
        $calendar = $schedule ? DB::table('editorial_calendar')->where('status', 'scheduled')->orderBy('publish_at')
            ->orderBy('id')->paginate(config('lavbe.pagination.moderation')) : null;
        if ($schedule) {
            $page = $request->query('page', '1');
            abort_unless(is_string($page) && preg_match('/^[1-9][0-9]{0,5}$/D', $page) && (int) $page <= $calendar->lastPage(), 404);
            $calendar->through(function ($item) {
                try {
                    $draft = json_decode(Crypt::decryptString($item->ciphertext), true, flags: JSON_THROW_ON_ERROR);
                    $item->title = $draft['title'];
                    $item->subtopic_key = $draft['subtopic_key'] ?? null;
                } catch (\Throwable) {
                    $item->title = __('calendar.blocked');
                }
                unset($item->ciphertext);

                return $item;
            });
        }

        return $this->privateView('moderation.create-confession', [
            'canSchedule' => $request->attributes->get(RequireModeratorAccount::GRANTS_ATTRIBUTE)->contains('role', 'admin'),
            'schedule' => $schedule,
            'calendar' => $calendar,
            'categories' => collect($locales->catalog()['categories'])->map(fn (array $item): array => [
                'key' => $item['key'],
                'label' => $item['labels'][app()->getLocale()] ?? $item['labels']['en'],
                'description' => $item['descriptions'][app()->getLocale()] ?? $item['descriptions']['en'],
                'icon' => $item['icon'],
            ]),
            'contentLanguages' => $contentLanguages,
            'defaultContentLocale' => $defaultContentLocale,
            'idempotencyKey' => rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '='),
        ]);
    }

    public function index(Request $request, string $locale, LocaleRegistry $locales): Response|View
    {
        [$allowed, $selected, $languages, $languageNames] = $this->queueLanguages($request, $locales);
        $topic = $request->input('topic') ?? '';
        $topics = collect($locales->catalog()['categories'])->mapWithKeys(fn ($item) => [$item['key'] => $item['labels'][app()->getLocale()] ?? $item['labels']['en']]);
        abort_unless(is_string($topic) && ($topic === '' || $topics->has($topic)), 404);
        $context = StaffDestination::safeQuery('moderation.queue', $request->all());
        $subtopic = $request->input('subtopic') ?? '';
        abort_unless($subtopic === '' || isset($context['subtopic']), 404);
        $topic = $context['topic'] ?? '';
        $selectedState = $request->input('state', 'review');
        abort_unless(in_array($selectedState, ['review', 'public', 'hidden', 'withdrawn', 'closed', 'ads'], true), 404);

        $isAdmin = ModeratorGrant::activeForLocale($request->user(), '*')->where('role', 'admin')->exists();
        abort_if($selectedState === 'ads' && ! $isAdmin, 404);
        abort_if($request->isMethod('GET') && $request->query->has('q'), 404);
        $search = $request->input('q') ?? '';
        abort_unless(is_string($search) && mb_strlen($search) <= (int) config('lavbe.limits.confession_title'), 422);
        $search = trim($search);
        // The URL carries only a short-lived, opaque reference bound to this staff session.
        $scope = $this->lookupScope($request);
        if ($request->isMethod('POST')) {
            unset($context['lookup']);
            if ($search !== '') {
                $context['lookup'] = bin2hex(random_bytes(16));
                Cache::put($scope.$context['lookup'], Crypt::encryptString($search), now()->addMinutes((int) config('moderation.lookup_minutes')));
            }
        } elseif (isset($context['lookup'])) {
            $entry = Cache::get($scope.$context['lookup']);
            abort_unless(is_string($entry), 410);
            $search = Crypt::decryptString($entry);
        }
        $filter = WorkspaceAssignment::for($request->user(), $isAdmin, $request->input('assignment'));
        $items = $this->queueRows($languages, $selectedState, $topic, $subtopic, $filter, $search)
            ->paginate((int) config('lavbe.pagination.moderation'), ['*'], 'queue_page', $this->queuePage($request))
            ->withQueryString();
        if ($items->currentPage() > $items->lastPage()) {
            abort_unless($request->session()->has('status'), 404);
            $request->session()->keep(['status', 'panel_next']);

            return redirect()->route('moderation.queue', ['locale' => $locale, 'queue_page' => $items->lastPage()] + $context);
        }
        if ($request->session()->get('panel_next') && $selectedState === 'review' && $items->isNotEmpty()) {
            $index = min((int) ($context['position'] ?? 1), $items->count()) - 1;
            $next = $items[$index];
            $request->session()->keep('status');

            return redirect()->route('moderation.show', ['locale' => $locale, 'confessionId' => $next->id,
                'revision_id' => $next->revision_id, 'back' => ['position' => $index + 1] + $context]);
        }

        $focusRow = min($items->count(), (int) ($context['position'] ?? 0));
        $overview = $selectedState === 'public' ? [] : $this->queueOverview($filter, $languages, $isAdmin);

        return $this->privateView('moderation.queue', compact(
            'items', 'allowed', 'selected', 'selectedState', 'isAdmin', 'search', 'context', 'focusRow', 'filter', 'languageNames', 'topics', 'topic', 'subtopic',
        ) + $overview);
    }

    private function queueOverview(WorkspaceAssignment $filter, Collection $languages, bool $isAdmin): array
    {
        $aiCases = $this->reviewCases($languages);
        $stalled = $isAdmin ? DB::table('automation_usage')->where('day', Engine::today())
            ->where('status', 'reserved')->where('created_at', '<', now()->subSeconds(config('review.lease_seconds')))->count() : 0;
        $metrics = $this->metrics($filter, $languages, $isAdmin);
        $urgentId = null;
        if ($metrics['urgent']->total) {
            $urgent = ReportGroup::query()->where('status', 'pending')->where('priority', 'urgent')
                ->whereHas('confession', fn ($parent) => $parent->whereIn('locale', $languages));
            $filter->apply($urgent);
            $urgentId = $urgent->orderByRaw('COALESCE(review_started_at, first_reported_at)')->orderBy('id')->value('id');
        }
        $counts = array_map(fn ($metric) => (int) $metric->total, $metrics);

        return compact('counts', 'urgentId', 'metrics', 'aiCases', 'stalled');
    }

    private function lookupScope(Request $request): string
    {
        // The session ID rotates on every MFA renewal. Keep title searches bound
        // to this login without retaining the previous session ID or the query.
        $scope = $request->session()->remember(StaffDestination::SEARCH_SCOPE, static fn () => bin2hex(random_bytes(32)));

        return 'moderation:lookup:'.$request->user()->id.':'.$scope.':';
    }

    /** Use the same permission and revision rules as the actual AI review screen. */
    private function reviewCases(Collection $languages): Collection
    {
        $cases = collect();
        foreach (['urgent', 'sample'] as $bucket) {
            $groups = ReviewMonitor::cases($languages->all(), $bucket)->reorder()->select('review.locale', 'review.kind')
                ->selectRaw('COUNT(*) AS total')->groupBy('review.locale', 'review.kind')->orderBy('review.locale')->orderBy('review.kind')->get();
            foreach ($groups as $group) {
                $cases->push(['state' => $bucket, 'language' => $group->locale, 'kind' => $group->kind, 'count' => $group->total]);
            }
        }

        return $cases;
    }

    private function queueRows(Collection $languages, string $selectedState, string $topic, string $subtopic, WorkspaceAssignment $filter, string $search): Query
    {
        $published = $selectedState === 'public';
        $query = $published ? Confession::query()->published()->toBase() : DB::table('confessions');
        $query->whereIn('confessions.locale', $languages);
        if ($published) {
            // Match Confession::public() using the revision join needed for the list.
            $query->join('confession_revisions', 'confession_revisions.id', '=', 'confessions.public_revision_id')
                ->whereColumn('confession_revisions.confession_id', 'confessions.id')
                ->where('confession_revisions.status', 'approved');
        } elseif (in_array($selectedState, ['review', 'withdrawn', 'closed'], true)) {
            $this->joinLatestRevision($query);
            match ($selectedState) {
                'review' => $this->onlyPendingReview($query),
                'withdrawn' => $query->where('confessions.status', 'withdrawn'),
                'closed' => $query->whereIn('confession_revisions.status', ['changes_requested', 'rejected'])
                    ->whereIn('confessions.status', ['unpublished', 'public', 'withdrawn']),
            };
        } else {
            $query->join('confession_revisions', 'confession_revisions.id', '=', 'confessions.public_revision_id')
                ->where('confessions.status', $selectedState === 'hidden' ? 'hidden' : 'public');
            if ($selectedState === 'ads') {
                app(ExternalTags::class)->awaitingAdReview($query);
            }
        }
        if ($topic !== '') {
            $query->where('confession_revisions.category_key', $topic);
        }
        // A pending edit must not inherit the live revision's editorial correction.
        // Conversely, on a published item, a manual exclusion must stay empty.
        $childColumn = 'confession_revisions.subtopic_key';
        if (in_array($selectedState, ['public', 'ads'], true)) {
            $query->leftJoin('confession_subtopics as indexed_topic', function ($join) {
                $join->on('indexed_topic.confession_id', 'confessions.id')
                    ->on('indexed_topic.revision_id', 'confession_revisions.id')
                    ->on('indexed_topic.locale', 'confessions.locale')
                    ->on('indexed_topic.category_key', 'confession_revisions.category_key')
                    ->where('confessions.origin', '!=', 'ai');
            });
            $childColumn = 'indexed_topic.subtopic_key';
        }
        if ($subtopic !== '') {
            $query->where($childColumn, $subtopic);
        }
        $filter->apply($query, 'confessions.staff_assignee_id');
        if ($search !== '') {
            $escaped = strtr($search, ['!' => '!!', '%' => '!%', '_' => '!_']);
            $query->where(fn ($items) => $items->whereRaw("LOWER(confession_revisions.title) LIKE LOWER(?) ESCAPE '!'", ['%'.$escaped.'%'])
                ->orWhere('confessions.public_id', $search)
                ->when(ctype_digit($search) && strlen($search) < 19, fn ($ids) => $ids->orWhere('confessions.id', (int) $search)));
        }

        $query->select([
            'confessions.id', 'confessions.public_id', 'confessions.locale',
            'confession_revisions.id as revision_id', 'confession_revisions.title',
            'confession_revisions.category_key', $childColumn.' as subtopic_key',
            $published ? 'confessions.published_at as listed_at' : 'confession_revisions.created_at as listed_at',
        ]);
        if ($selectedState === 'review') {
            $query->leftJoin('users as staff_assignee', 'staff_assignee.id', '=', 'confessions.staff_assignee_id')
                ->addSelect('staff_assignee.name as staff_assignee_name');
        }

        return $published
            ? $query->orderByDesc('confessions.published_at')->orderByDesc('confessions.id')
            : $query->orderBy('confession_revisions.created_at')->orderBy('confessions.id')->orderBy('confession_revisions.id');
    }

    /** The review rail must never silently broaden an expired or unauthorized search. */
    private function relatedCases(Request $request, array $back): Collection
    {
        if (! isset($back['position'])) {
            return collect();
        }
        $languages = $this->allowedLocales($request);
        if (isset($back['language'])) {
            abort_unless($languages->containsStrict($back['language']), 404);
            $languages = collect([$back['language']]);
        }
        $admin = ModeratorGrant::activeForLocale($request->user(), '*')->where('role', 'admin')->exists();
        $state = $back['state'] ?? 'review';
        abort_if($state === 'ads' && ! $admin, 404);
        $search = '';
        if (isset($back['lookup'])) {
            $entry = Cache::get($this->lookupScope($request).$back['lookup']);
            abort_unless(is_string($entry), 410);
            $search = Crypt::decryptString($entry);
        }
        $page = (int) ($back['queue_page'] ?? 1);
        $limit = (int) config('lavbe.pagination.moderation');
        abort_if($page > intdiv(PHP_INT_MAX, $limit), 404);
        $filter = WorkspaceAssignment::for($request->user(), $admin, $back['assignment'] ?? null);

        return $this->queueRows($languages, $state, $back['topic'] ?? '', $back['subtopic'] ?? '', $filter, $search)
            ->forPage($page, $limit)->get();
    }

    private function queueLanguages(Request $request, LocaleRegistry $locales): array
    {
        $allowed = $this->allowedLocales($request);
        $selected = $request->input('language') ?? '';
        abort_unless(is_string($selected) && ($selected === '' || $allowed->containsStrict($selected)), 404);

        return [$allowed, $selected, $selected === '' ? $allowed : collect([$selected]), collect($locales->all())->pluck('native', 'code')];
    }

    private function metrics(WorkspaceAssignment $filter, Collection $languages, bool $isAdmin): array
    {
        $pending = DB::table('confessions')->whereIn('confessions.locale', $languages);
        $this->onlyPendingReview($this->joinLatestRevision($pending));
        $reports = ReportGroup::query()->where('status', 'pending')
            ->whereHas('confession', fn ($parent) => $parent->whereIn('locale', $languages));
        $appeals = ModerationAppeal::query()->where('status', 'pending')
            ->whereHas('confession', fn ($parent) => $parent->whereIn('locale', $languages));
        $filter->apply($pending, 'confessions.staff_assignee_id');
        $filter->apply($reports);
        $filter->apply($appeals);
        $metrics = [
            'review' => $pending->selectRaw('COUNT(*) AS total, MIN(confession_revisions.created_at) AS oldest')->first(),
            'reports' => (clone $reports)->selectRaw('COUNT(*) AS total, MIN(COALESCE(review_started_at, first_reported_at)) AS oldest')->toBase()->first(),
            'urgent' => $reports->where('priority', 'urgent')->selectRaw('COUNT(*) AS total, MIN(COALESCE(review_started_at, first_reported_at)) AS oldest')->toBase()->first(),
            'appeals' => $appeals->selectRaw('COUNT(*) AS total, MIN(created_at) AS oldest')->toBase()->first(),
        ];
        foreach (['comments', 'author_responses', 'continuations'] as $kind) {
            $metrics[$kind] = $this->pendingParticipation($kind, $languages)->selectRaw('COUNT(*) AS total, MIN(created_at) AS oldest')->toBase()->first();
        }
        if ($isAdmin) {
            $ads = DB::table('confessions')->whereIn('confessions.locale', $languages)
                ->join('confession_revisions', 'confession_revisions.id', '=', 'confessions.public_revision_id')
                ->where('confessions.status', 'public');
            $metrics['ads'] = app(ExternalTags::class)->awaitingAdReview($ads)
                ->selectRaw('COUNT(*) AS total, MIN(confession_revisions.created_at) AS oldest')->first();
        }

        return $metrics;
    }

    private function pendingParticipation(string $kind, Collection $languages): ModelQuery
    {
        $parent = fn ($query) => $query->public()->whereIn('locale', $languages);
        $target = match ($kind) {
            'comments' => ConfessionComment::query()->whereHas('confession', $parent),
            'continuations' => ConfessionContinuation::query()->whereHas('confession', $parent),
            'author_responses' => CommentResponse::query()->whereHas('comment', fn ($query) => $query->where('status', 'public')->whereHas('confession', $parent)),
        };

        return $target->where('status', 'unpublished')->whereHas('revisions', fn ($query) => $query->where('status', 'pending'));
    }

    private function joinLatestRevision(Query $query): Query
    {
        return $query->join('confession_revisions', 'confession_revisions.confession_id', '=', 'confessions.id')
            ->where('confession_revisions.revision', '=', function (Query $latest): void {
                $latest->from('confession_revisions as latest')->selectRaw('MAX(latest.revision)')
                    ->whereColumn('latest.confession_id', 'confessions.id');
            });
    }

    private function onlyPendingReview(Query $query): Query
    {
        return $query->where('confession_revisions.status', 'pending')
            ->where(fn (Query $items) => $items->whereIn('confessions.status', ['unpublished', 'public'])
                ->orWhere(fn (Query $withdrawn) => $withdrawn->where('confessions.status', 'withdrawn')
                    ->whereNotNull('confessions.republish_requested_at')));
    }

    private function queuePage(Request $request): int
    {
        $page = $request->input('queue_page', 1);
        abort_unless((is_int($page) || is_string($page)) && filter_var($page, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) !== false, 404);

        return (int) $page;
    }

    public function show(Request $request, string $locale, int $confessionId, LocaleRegistry $locales): Response|View
    {
        $confession = Confession::query()->with('staffAssignee:id,name')->findOrFail($confessionId);
        $this->assertLocaleGrant($request, $confession->locale);
        $requestedRevisionId = $request->query('revision_id');
        $revision = $requestedRevisionId
            ? $confession->revisions()->whereKey((int) $requestedRevisionId)->first()
            : ($confession->status === 'hidden'
                ? $confession->revisions()->whereKey($confession->public_revision_id)->first()
                : $confession->revisions()->where('status', 'pending')->orderByDesc('revision')->first());
        $revision ??= ($confession->public_revision_id ? $confession->revisions()->whereKey($confession->public_revision_id)->first() : null)
            ?? $confession->revisions()->orderByDesc('revision')->first();
        abort_unless($revision, 404);

        $publicRevision = $confession->public_revision_id
            ? ConfessionRevision::query()->whereKey($confession->public_revision_id)->first()
            : null;
        $categories = collect($locales->catalog()['categories'])->map(fn (array $item): array => [
            'key' => $item['key'],
            'label' => $item['labels'][app()->getLocale()] ?? $item['labels']['en'],
        ]);

        $contentLanguages = $this->contentLanguages($request, $locales);

        $back = StaffDestination::safeQuery('moderation.queue', (array) $request->query('back', []));
        $relatedCases = $this->relatedCases($request, $back);
        $position = $relatedCases->search(fn ($item) => $item->id === $confession->id);
        if ($position !== false) {
            $back['position'] = $position + 1;
        }
        // Preserve the original page offsets when linking to a nearby case.
        $relatedCases = $relatedCases->slice(max(0, min($relatedCases->count() - 5, ($back['position'] ?? 1) - 3)), 5);

        return $this->privateView('moderation.show', compact('back', 'relatedCases', 'confession', 'revision', 'publicRevision', 'categories', 'contentLanguages'));
    }

    public function decide(Request $request, string $locale, int $confessionId, ModerationService $moderation, LocaleRegistry $locales): Response
    {
        $confession = Confession::query()->find($confessionId);
        abort_if(! $confession, 404);
        $this->assertLocaleGrant($request, $confession->locale);

        $data = Validator::make($request->all(), [
            'revision_id' => ['required', 'integer', 'min:1'],
            'expected_lock_version' => ['required', 'integer', 'min:1'],
            'decision' => ['required', 'in:approve,request_changes,reject,hide,restore,terminal_delete'],
            'reason_code' => ['required', 'in:acceptable,privacy,harassment,threat,spam,explicit,legal,other'],
            'author_message' => ['required_if:decision,request_changes,reject', 'nullable', 'string', 'max:'.config('lavbe.limits.moderation_author_message')],
            'internal_note' => ['nullable', 'string', 'max:'.config('lavbe.limits.moderation_internal_note')],
            'idempotency_key' => ['required', 'string', 'regex:/^[a-f0-9]{'.config('lavbe.limits.idempotency_key').'}$/'],
            'restore_reviewed' => ['exclude_unless:decision,restore', 'accepted_if:decision,restore'],
            'confirm_terminal_delete' => ['exclude_unless:decision,terminal_delete', 'accepted_if:decision,terminal_delete'],
            'category_key' => ['exclude_unless:decision,approve', 'nullable', 'string', Rule::in(array_column($locales->catalog()['categories'], 'key'))],
            'subtopic_key' => ['exclude_unless:decision,approve', 'nullable', 'string', 'max:64'],
            'content_locale' => ['exclude_unless:decision,approve', 'nullable', 'string', Rule::in(array_column($locales->all(), 'code'))],
        ], [
            'content_locale.*' => __('guest.content_language_invalid'),
            'category_key.*' => __('staffflow.category'),
            'subtopic_key.*' => __('topics.invalid'),
            'author_message.required_if' => __('moderation.author_message_required'),
            'restore_reviewed.*' => __('moderation.restore_reviewed'),
        ])->validate();
        abort_unless(DecisionReasons::allows($data['decision'], $data['reason_code']), 422);

        $moderation->decide(
            $request->user(),
            $confessionId,
            (int) $data['revision_id'],
            (int) $data['expected_lock_version'],
            $data['decision'],
            $data['reason_code'],
            $data['author_message'] ?? null,
            $data['internal_note'] ?? null,
            $data['idempotency_key'],
            $request->boolean('restore_reviewed'),
            (string) ($request->header('X-Request-Id') ?: (string) Str::uuid()),
            $data['content_locale'] ?? null,
            $data['category_key'] ?? null,
            $request->boolean('confirm_terminal_delete'),
            $data['subtopic_key'] ?? null,
        );

        if ($request->boolean('next') && $data['decision'] === 'approve') {
            $request->session()->flash('panel_next', true);
        }

        return $this->afterDecision($request, 'moderation.queue');
    }

    private function afterDecision(Request $request, string $route, array $defaults = []): Response
    {
        $filters = StaffDestination::safeQuery($route, (array) $request->query('back', []));

        return redirect()->route($route, ['locale' => $request->route('locale')] + $filters + $defaults)
            ->with('status', __('moderation.decision_saved'));
    }

    public function participation(Request $request, LocaleRegistry $locales): Response|View
    {
        [$allowed, $selected, $languages, $languageNames] = $this->queueLanguages($request, $locales);
        $state = $request->query('state', 'pending');
        $type = $request->query('type', 'comment');
        $target = $request->query('target');
        abort_unless(in_array($state, ['pending', 'public', 'hidden'], true), 404);
        abort_unless(in_array($type, ['comment', 'response', 'continuation'], true), 404);
        abort_if($target !== null && (! is_string($target) || ! preg_match('/^[1-9][0-9]{0,17}$/D', $target)), 404);
        $section = match ($type) {
            'comment' => 'comments', 'response' => 'author_responses', 'continuation' => 'continuations',
        };
        $relations = match ($type) {
            'comment' => ['confession', 'parent.publicRevision'],
            'response' => ['comment.confession', 'comment.publicRevision'],
            'continuation' => ['confession'],
        };
        if ($state === 'pending') {
            $query = $this->pendingParticipation($section, $languages)
                ->with(['revisions' => fn ($q) => $q->where('status', 'pending')->latest('revision')->limit(1)])
                ->oldest()->orderBy('id');
        } else {
            $parent = fn ($q) => $q->public()->whereIn('locale', $languages);
            $query = match ($type) {
                'comment' => ConfessionComment::query()->whereHas('confession', $parent),
                'continuation' => ConfessionContinuation::query()->whereHas('confession', $parent),
                'response' => CommentResponse::query()->whereHas('comment', fn ($q) => $q->where('status', 'public')->whereHas('confession', $parent)),
            };
            $query->with('publicRevision')->where('status', $state)->whereNotNull('public_revision_id')
                ->latest('published_at')->orderByDesc('id');
        }
        $items = $query->with($relations)->when($target, fn ($q) => $q->whereKey($target))
            ->paginate((int) config('lavbe.pagination.moderation_history'))->withQueryString();
        $context = StaffDestination::safeQuery('moderation.participation', $request->query());
        unset($context['target']);
        if ($items->currentPage() > $items->lastPage()) {
            abort_unless($request->session()->has('status'), 404);
            $request->session()->keep('status');

            return redirect()->route('moderation.participation', ['locale' => $request->route('locale'), 'page' => $items->lastPage()] + $context);
        }

        return $this->privateView('moderation.participation', compact('allowed', 'selected', 'languageNames', 'type', 'state', 'section', 'items', 'context', 'target'));
    }

    public function reports(Request $request, LocaleRegistry $locales): Response|View
    {
        [$allowed, $selected, $languages, $languageNames] = $this->queueLanguages($request, $locales);
        $state = $request->query('state', 'pending');
        abort_unless(in_array($state, ['pending', 'resolved'], true), 404);
        $priority = $request->query('priority') ?? '';
        abort_unless(in_array($priority, ['', 'urgent', 'legal', 'normal'], true), 404);
        $query = ReportGroup::query()->with(['confession', 'staffAssignee:id,name'])->where('status', $state)
            ->whereHas('confession', fn ($parent) => $parent->whereIn('locale', $languages))
            ->when($priority !== '', fn ($items) => $items->where('priority', $priority));
        $isAdmin = ModeratorGrant::activeForLocale($request->user(), '*')->where('role', 'admin')->exists();
        $filter = WorkspaceAssignment::for($request->user(), $isAdmin, $request->input('assignment'));
        $filter->apply($query);
        $items = $query->orderByRaw("CASE priority WHEN 'urgent' THEN 0 WHEN 'legal' THEN 1 ELSE 2 END")
            ->orderByRaw('COALESCE(review_started_at, first_reported_at)')->orderBy('id')->paginate((int) config('lavbe.pagination.moderation'), ['*'], 'reports_page')->withQueryString();
        if ($items->currentPage() > $items->lastPage()) {
            abort_unless($request->session()->has('status'), 404);
            $request->session()->keep('status');

            return redirect()->route('moderation.reports', ['locale' => $request->route('locale'), 'reports_page' => $items->lastPage()] + StaffDestination::safeQuery('moderation.reports', $request->query()));
        }

        return $this->privateView('moderation.reports', compact('allowed', 'selected', 'languageNames', 'items', 'state', 'priority', 'filter'));
    }

    public function report(Request $request, string $locale, int $groupId): Response|View
    {
        $group = ReportGroup::query()->with(['confession.publicRevision', 'staffAssignee:id,name'])->findOrFail($groupId);
        $this->assertLocaleGrant($request, $group->confession->locale);
        $submissions = ReportSubmission::query()->where('report_group_id', $group->id)
            ->orderBy('created_at')->orderBy('id')
            ->paginate((int) config('lavbe.pagination.moderation_history'), ['*'], 'submissions_page')
            ->withQueryString();
        abort_if($submissions->currentPage() > $submissions->lastPage(), 404);
        $target = $group->target_type === 'confession'
            ? $group->confession
            : ConfessionComment::query()->with('publicRevision')->where('confession_id', $group->confession_id)->findOrFail($group->target_id);
        $lastDecision = $this->lastDecision($group);

        return $this->privateView('moderation.report', compact('group', 'target', 'submissions', 'lastDecision'));
    }

    public function decideReport(Request $request, string $locale, int $groupId, ReportService $reports): Response
    {
        $group = ReportGroup::query()->with('confession')->findOrFail($groupId);
        $this->assertLocaleGrant($request, $group->confession->locale);
        $data = Validator::make($request->all(), [
            'expected_group_lock_version' => ['required', 'integer', 'min:1'],
            'expected_parent_lock_version' => ['required', 'integer', 'min:1'],
            'expected_target_lock_version' => ['required', 'integer', 'min:1'],
            'revision_id' => ['required', 'integer', 'min:0'],
            'decision' => ['required', 'in:dismiss,hide,close'],
            'reason_code' => ['required', 'in:no_violation,privacy,harassment,threat,spam,explicit,legal,other'],
            'idempotency_key' => ['required', 'regex:/^[a-f0-9]{'.config('lavbe.limits.idempotency_key').'}$/'],
        ])->validate();
        if (($data['decision'] === 'dismiss') !== ($data['reason_code'] === 'no_violation')) {
            return back()->withErrors(['reason_code' => __('staffflow.reason')]);
        }
        $reports->decide($request->user(), $groupId, (int) $data['expected_group_lock_version'], (int) $data['expected_parent_lock_version'],
            (int) $data['expected_target_lock_version'], (int) $data['revision_id'], $data['decision'], $data['reason_code'], $data['idempotency_key'],
            (string) ($request->header('X-Request-Id') ?: Str::uuid()));

        return $this->afterDecision($request, 'moderation.reports');
    }

    public function appeals(Request $request, LocaleRegistry $locales): Response|View
    {
        [$allowed, $selected, $languages, $languageNames] = $this->queueLanguages($request, $locales);
        $state = $request->query('state', 'pending');
        abort_unless(in_array($state, ['pending', 'resolved'], true), 404);
        $query = ModerationAppeal::query()->with(['confession', 'hideAudit', 'staffAssignee:id,name'])->where('status', $state)
            ->whereHas('confession', fn ($parent) => $parent->whereIn('locale', $languages));
        $isAdmin = ModeratorGrant::activeForLocale($request->user(), '*')->where('role', 'admin')->exists();
        $filter = WorkspaceAssignment::for($request->user(), $isAdmin, $request->input('assignment'));
        $filter->apply($query);
        $items = $query->orderBy('created_at')->orderBy('id')
            ->paginate((int) config('lavbe.pagination.moderation'), ['*'], 'appeals_page')->withQueryString();
        if ($items->currentPage() > $items->lastPage()) {
            abort_unless($request->session()->has('status'), 404);
            $request->session()->keep('status');

            return redirect()->route('moderation.appeals', ['locale' => $request->route('locale'), 'appeals_page' => $items->lastPage()] + StaffDestination::safeQuery('moderation.appeals', $request->query()));
        }

        return $this->privateView('moderation.appeals', compact('allowed', 'selected', 'languageNames', 'items', 'state', 'filter'));
    }

    public function appeal(Request $request, string $locale, int $appealId): Response|View
    {
        $appeal = ModerationAppeal::query()->with(['confession', 'hideAudit', 'staffAssignee:id,name'])->findOrFail($appealId);
        $this->assertLocaleGrant($request, $appeal->confession->locale);
        $target = $appeal->target_type === 'confession'
            ? $appeal->confession
            : ConfessionComment::query()->with('publicRevision')->where('confession_id', $appeal->confession_id)->findOrFail($appeal->target_id);
        $lastDecision = $this->lastDecision($appeal);

        $superseded = AppealService::superseded($appeal, $target, $appeal->confession);

        return $this->privateView('moderation.appeal', compact('appeal', 'target', 'superseded', 'lastDecision'));
    }

    private function lastDecision(ReportGroup|ModerationAppeal $case): ?ModerationAudit
    {
        return ModerationAudit::query()
            ->where('target_type', $case->target_type)
            ->where('target_key', (string) $case->target_id)
            ->whereIn('decision', ['approve', 'approve_comment', 'hide', 'hide_comment', 'restore', 'restore_comment', 'terminal_delete'])
            ->latest('id')->first(['decision', 'reason_code', 'created_at']);
    }

    public function decideAppeal(Request $request, string $locale, int $appealId, AppealService $appeals): Response
    {
        $appeal = ModerationAppeal::query()->with('confession')->findOrFail($appealId);
        $this->assertLocaleGrant($request, $appeal->confession->locale);
        $data = Validator::make($request->all(), [
            'expected_appeal_lock_version' => ['required', 'integer', 'min:1'], 'expected_parent_lock_version' => ['required', 'integer', 'min:1'],
            'expected_target_lock_version' => ['required', 'integer', 'min:1'], 'revision_id' => ['required', 'integer', 'min:0'],
            'decision' => ['required', 'in:uphold,restore,close'], 'reason_code' => ['required', 'in:privacy,harassment,threat,spam,explicit,legal,other'],
            'idempotency_key' => ['required', 'regex:/^[a-f0-9]{'.config('lavbe.limits.idempotency_key').'}$/'],
        ])->validate();
        $appeals->resolve($request->user(), $appealId, (int) $data['expected_appeal_lock_version'], (int) $data['expected_parent_lock_version'],
            (int) $data['expected_target_lock_version'], (int) $data['revision_id'], $data['decision'], $data['reason_code'], $data['idempotency_key'],
            (string) ($request->header('X-Request-Id') ?: Str::uuid()));

        return $this->afterDecision($request, 'moderation.appeals');
    }

    public function decideParticipation(Request $request, string $locale, string $type, int $targetId, ModerationService $moderation): Response
    {
        $data = Validator::make($request->all(), [
            'revision_id' => ['required', 'integer', 'min:1'],
            'expected_lock_version' => ['required', 'integer', 'min:1'],
            'expected_parent_lock_version' => ['required', 'integer', 'min:1'],
            'decision' => ['required', 'in:approve,reject,hide,restore'],
            'reason_code' => ['required', 'in:acceptable,privacy,harassment,threat,spam,explicit,legal,other'],
            'idempotency_key' => ['required', 'regex:/^[a-f0-9]{'.config('lavbe.limits.idempotency_key').'}$/'],
        ])->validate();
        abort_unless(DecisionReasons::allows($data['decision'], $data['reason_code']), 422);
        $moderation->decideParticipation(
            $request->user(), $type, $targetId, (int) $data['revision_id'], (int) $data['expected_lock_version'],
            (int) $data['expected_parent_lock_version'], $data['decision'], $data['reason_code'],
            $data['idempotency_key'], (string) ($request->header('X-Request-Id') ?: Str::uuid()),
        );

        return $this->afterDecision($request, 'moderation.participation', ['state' => $data['decision'] === 'restore' ? 'hidden' : null]);
    }

    private function allowedLocales(Request $request): Collection
    {
        $grants = $request->user()->moderatorGrants()->where('is_active', true)->whereNull('revoked_at')->get(['role', 'locale']);
        if ($grants->contains(fn ($grant) => $grant->role === 'admin' && $grant->locale === '*')) {
            return collect(app(LocaleRegistry::class)->all())->pluck('code');
        }

        return $grants->where('role', 'moderator')->pluck('locale')->unique()->values();
    }

    private function contentLanguages(Request $request, LocaleRegistry $locales): array
    {
        $allowed = $this->allowedLocales($request);

        return array_values(array_filter($locales->all(), fn (array $entry): bool => $allowed->containsStrict($entry['code'])));
    }

    private function assertLocaleGrant(Request $request, string $targetLocale): void
    {
        abort_unless(ModeratorGrant::activeForLocale($request->user(), $targetLocale)->exists(), 404);
    }

    private function privateView(string $view, array $data = []): Response
    {
        return response()->view($view, $data)
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->header('Pragma', 'no-cache')
            ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_PRIVATE)
            ->header('Referrer-Policy', ResponseHeaders::REFERRER_NO_REFERRER);
    }
}
