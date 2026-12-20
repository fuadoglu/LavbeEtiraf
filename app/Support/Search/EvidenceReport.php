<?php

namespace App\Support\Search;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

final readonly class EvidenceReport
{
    public const PROBLEMS = ['privacy', 'service_error', 'unavailable', 'not_indexable', 'wrong_canonical', 'sitemap_errors', 'missing_link', 'stalled_job', 'quota', 'category_gap', 'subtopic_gap'];

    public function __construct(private LocaleRegistry $locales, private SearchConsoleClient $google) {}

    public function filters(Request $request): array
    {
        $filters = $this->sanitize($request->query());
        abort_if($filters === null, 404);

        return $filters;
    }

    public function sanitize(array $query): ?array
    {
        $rules = [
            'engine' => ['string', Rule::in(EvidenceStore::ENGINES)],
            'language' => ['string', Rule::in(array_column($this->locales->all(), 'code'))],
            'category' => ['string', Rule::in(array_column($this->locales->catalog()['categories'], 'key'))],
            'from' => ['string', 'date_format:Y-m-d', 'after_or_equal:1970-01-01', 'before_or_equal:today'],
            'to' => ['string', 'date_format:Y-m-d', 'after_or_equal:1970-01-01', 'before_or_equal:today'],
            'version' => ['string', 'regex:/^(?:0|[1-9][0-9]{0,15})$/D'],
            'signal' => ['string', Rule::in([...EvidenceStore::SIGNALS, 'unknown', 'delivered'])],
            'problem' => ['string', Rule::in(self::PROBLEMS)],
            'details' => ['string', Rule::in(['1'])],
            'observations_page' => ['string', 'regex:/^[1-9][0-9]{0,5}$/D'],
        ];
        $validator = Validator::make(array_filter($query, static fn ($v) => $v !== null && $v !== ''), $rules);
        if ($validator->fails()) {
            return null;
        }
        $filters = $validator->validated();
        if (isset($filters['from'],$filters['to']) && $filters['from'] > $filters['to']) {
            return null;
        }

        return $filters;
    }

    public function dashboard(array $filters): array
    {
        $query = $this->observations($filters);
        $groups = (clone $query)->select('engine', 'source', 'signal')
            ->selectRaw('COUNT(DISTINCT confession_id) AS amount, MAX(observed_at) AS latest')
            ->groupBy('engine', 'source', 'signal')->orderByDesc('latest')->orderBy('engine')->orderBy('signal')->get();
        $details = null;
        if (isset($filters['details'])) {
            $details = $this->ordered($query)->paginate(config('seo.evidence.per_page'), ['*'], 'observations_page', (int) ($filters['observations_page'] ?? 1))
                ->appends($filters);
            abort_if($details->currentPage() > $details->lastPage(), 404);
            $details->through(fn ($row) => $this->present($row));
        }

        return ['filters' => $filters, 'groups' => $groups, 'details' => $details, 'latest' => $groups->first()?->latest,
            'eligible' => $this->catalogue($filters)->count()];
    }

    public function export(array $filters): iterable
    {
        // Bounded snapshot. Never truncate or export rows from a hidden or superseded revision.
        $limit = (int) config('seo.evidence.export_rows');
        $rows = $this->ordered($this->observations($filters))->limit($limit + 1)->get();
        abort_if($rows->count() > $limit, 422, __('evidence.export_limit', ['rows' => $limit]));

        return $rows->map(fn ($row) => $this->present($row));
    }

    private function ordered(Builder $query): Builder
    {
        return $query->orderByDesc('observed_at')->orderBy('confession_id')->orderBy('engine')->orderBy('source')->orderBy('signal');
    }

    private function catalogue(array $filters): Builder
    {
        return Confession::query()->public()
            ->when(isset($filters['language']), fn ($q) => $q->where('confessions.locale', $filters['language']))
            ->when(isset($filters['category']), fn ($q) => $q->where('confessions.category_key', $filters['category']))
            ->when(isset($filters['version']), fn ($q) => $q->where('confessions.visibility_version', $filters['version']))
            ->toBase();
    }

    private function observations(array $filters): Builder
    {
        $public = $this->catalogue($filters)->select(['confessions.id as confession_id', 'confessions.public_id', 'confessions.locale', 'confessions.category_key', 'confessions.visibility_version']);
        $recorded = (clone $public)->join('search_evidence as e', function ($join) {
            $join->on('confessions.id', '=', 'e.confession_id')->on('confessions.visibility_version', '=', 'e.visibility_version')
                ->on('confessions.public_revision_id', '=', 'e.public_revision_id');
        })->where(fn (Builder $q) => $q->where('e.site_key', EvidenceStore::siteKey())
            ->orWhere(fn (Builder $sub) => $sub->where('e.engine', 'google')->where('e.source', 'api')->where('e.site_key', $this->google->siteKey())))
            ->whereRaw('e.observed_at >= COALESCE(confessions.public_updated_at, confessions.published_at)')
            ->addSelect(['e.engine', 'e.source', 'e.signal', 'e.observed_at', 'e.value'])
            ->when(isset($filters['engine']), fn ($q) => $q->where('e.engine', $filters['engine']));

        if (! isset($filters['engine']) || $filters['engine'] === 'google') {
            $inspected = (clone $public)->join('search_url_checks as g', function ($join) {
                $join->on('confessions.id', '=', 'g.confession_id')->on('confessions.visibility_version', '=', 'g.visibility_version');
            })->where('g.site_key', $this->google->siteKey())
                ->whereRaw('g.checked_at >= COALESCE(confessions.public_updated_at, confessions.published_at)');
            $recorded->unionAll((clone $inspected)->selectRaw("'google' as engine, 'api' as source,
                CASE WHEN g.indexed=1 THEN 'indexed' WHEN g.reason='excluded' THEN 'excluded' ELSE 'unknown' END AS `signal`,
                g.checked_at as observed_at, NULL AS value"));
            $recorded->unionAll($inspected->whereRaw('g.last_crawled_at >= COALESCE(confessions.public_updated_at, confessions.published_at)')
                ->whereColumn('g.last_crawled_at', '<=', 'g.checked_at')
                ->selectRaw("'google' AS engine, 'api' AS source, 'crawled' AS `signal`, g.last_crawled_at AS observed_at, NULL AS value"));
        }
        if (! isset($filters['engine'])) {
            // Delivery to IndexNow is never attributed to a particular search engine.
            $recorded->unionAll($public->join('moderation_outbox as o', function ($join) {
                $join->on('o.target_public_id', '=', 'confessions.public_id')->on('o.visibility_version', '=', 'confessions.visibility_version');
            })->join('indexnow_deliveries as d', 'd.moderation_outbox_id', '=', 'o.id')
                ->where('d.site_key', EvidenceStore::siteKey())->whereIn('d.response_code', [200, 202])
                ->whereIn('o.event_type', ['publish', 'restore', 'update_continuation'])
                ->whereRaw('d.delivered_at >= COALESCE(confessions.public_updated_at, confessions.published_at)')
                ->selectRaw("'IndexNow' AS engine, 'api' AS source, 'delivered' AS `signal`, d.delivered_at AS observed_at, NULL AS value"));
        }

        // Rank before selecting a signal. An exclusion supersedes a PASS within
        // the user's interval, while a later click cannot change the verdict.
        $ranked = DB::query()->fromSub($recorded, 'observations')
            ->selectRaw("observations.*, ROW_NUMBER() OVER (PARTITION BY confession_id, engine, source,
                CASE WHEN observations.signal IN ('indexed','excluded','unknown') THEN 'verdict' ELSE observations.signal END ORDER BY observed_at DESC) AS recency")
            ->where('observed_at', '<=', now())
            ->when(isset($filters['from']), fn ($q) => $q->where('observed_at', '>=', $filters['from'].' 00:00:00'))
            ->when(isset($filters['to']), fn ($q) => $q->where('observed_at', '<', CarbonImmutable::parse($filters['to'])->addDay()));

        return DB::query()->fromSub($ranked, 'latest_evidence')->where('recency', 1)
            ->when(isset($filters['signal']), fn ($q) => $q->where('signal', $filters['signal']));
    }

    private function present(object $row): array
    {
        return ['engine' => $row->engine, 'source' => $row->source, 'confidence' => $row->source === 'api' ? 'verified' : 'attested',
            'locale' => $row->locale, 'category' => $row->category_key, 'version' => $row->visibility_version,
            'url' => rtrim(config('app.url'), '/').route('confessions.public', ['locale' => $this->locales->urlSegment($row->locale), 'publicId' => $row->public_id], false),
            'signal' => $row->signal, 'observed_at' => CarbonImmutable::parse($row->observed_at, 'UTC')->toIso8601String(), 'value' => $row->value];
    }
}
