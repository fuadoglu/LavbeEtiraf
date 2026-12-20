<?php

namespace App\Support\Lavbe;

use App\Models\Confession;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Database\Query\JoinClause;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Lang;

final class Subtopics
{
    private const CURRENT_INDEX = [
        ['st.confession_id', 'confessions.id'],
        ['st.revision_id', 'confessions.public_revision_id'],
        ['st.locale', 'confessions.locale'],
        ['st.category_key', 'confessions.category_key'],
    ];

    private readonly array $map;

    public function __construct(private readonly LocaleRegistry $locales)
    {
        $this->map = json_decode(file_get_contents(base_path('spec/subtopics.json')), true, flags: JSON_THROW_ON_ERROR);
    }

    /** @return list<string> */
    public function keys(string $category): array
    {
        return $this->map[$category] ?? [];
    }

    /** The grouped, non-JavaScript selector may submit a subtopic on its own. */
    public function categoryFor(string $key): ?string
    {
        $match = null;
        foreach ($this->map as $category => $keys) {
            if (in_array($key, $keys, true)) {
                if ($match !== null) {
                    return null;
                }
                $match = $category;
            }
        }

        return $match;
    }

    /** @return list<string> */
    public function terms(string $category, string $key, string $locale): array
    {
        if (! in_array($key, $this->keys($category), true)) {
            return [];
        }
        $terms = Lang::get("topics.topics.$category.$key", [], $locale, false);

        return is_array($terms) ? $terms : [];
    }

    public function label(string $category, string $key, string $locale): string
    {
        return $this->terms($category, $key, $locale)[0] ?? '';
    }

    /** @return array<string, string> */
    public function labels(string $category, string $locale): array
    {
        $labels = [];
        foreach ($this->keys($category) as $key) {
            $labels[$key] = $this->label($category, $key, $locale);
        }

        return $labels;
    }

    public function title(string $category, string $locale): string
    {
        return trans('topics.titles.'.$category, [], $locale);
    }

    public function pageTitle(string $category, string $key, string $locale): string
    {
        return $this->copy('page_title', $category, $key, $locale);
    }

    public function description(string $category, string $key, string $locale): string
    {
        return $this->copy('description', $category, $key, $locale);
    }

    private function copy(string $field, string $category, string $key, string $locale): string
    {
        return trans('topics.'.$field, [
            'topic' => $this->label($category, $key, $locale),
            'category' => $this->locales->category($category)['labels'][$locale],
        ], $locale);
    }

    /** Opaque state check for two editors reviewing the same publication. */
    public function assignment(Confession $story): array
    {
        $record = DB::table('confession_subtopics')
            ->where('confession_id', $story->id)->where('revision_id', $story->public_revision_id)->first();
        $key = $record?->subtopic_key;
        $selection = $record?->method === 'manual' ? ($key ?? 'none') : 'auto';
        $token = hash_hmac('sha256', implode('|', [$story->id, $story->public_revision_id, $record?->method, $key]), config('app.key'));

        return compact('key', 'selection', 'token');
    }

    /** Join against the currently approved revision even if the index is being rebuilt. */
    private function approved(): Builder
    {
        return Confession::query()->published()
            ->whereHas('publicRevision', static fn (Builder $revision) => $revision
                ->whereColumn('confession_revisions.confession_id', 'confessions.id')
                ->whereColumn('confession_revisions.category_key', 'confessions.category_key')
                ->where('confession_revisions.status', 'approved'));
    }

    private function visible(bool $requireSubtopic = true): Builder
    {
        return $this->approved()
            ->join('confession_subtopics as st', static fn (JoinClause $join) => $join->whereColumn(self::CURRENT_INDEX))
            ->when($requireSubtopic, fn (Builder $query) => $query->whereNotNull('st.subtopic_key'));
    }

    /** Editorial eligibility uses distinct texts. The feed and XML still list every story. */
    public function categoryCounts(?string $category = null, ?string $locale = null): array
    {
        $counts = [];
        $groups = $this->visible(false)
            ->when($category !== null, fn (Builder $q) => $q->where('st.category_key', $category))
            ->when($locale !== null, fn (Builder $q) => $q->where('st.locale', $locale))
            ->select('st.locale', 'st.category_key')->selectRaw('COUNT(DISTINCT st.content_hash) AS stories')
            ->groupBy('st.locale', 'st.category_key')->toBase()->get();
        foreach ($groups as $group) {
            $counts[$group->locale][$group->category_key] = (int) $group->stories;
        }

        return $counts;
    }

    public function indexingMinimum(): int
    {
        return max(1, (int) config('seo.subtopic_min_public_items'));
    }

    /** Only these groups may appear in sitemaps or search reports. */
    public function eligible(?string $category = null, ?string $locale = null): array
    {
        return $this->counts($category, $locale, $this->indexingMinimum());
    }

    /**
     * XML needs only the existence of the Nth distinct approved text. The
     * (locale, category, subtopic, hash) index lets each probe stop there.
     * Feed pagination and reporting still use exact counts.
     *
     * @param  array<string,array<string,int>>  $categories  Distinct counts from the same sitemap run.
     * @return array<string,array<string,array<string,int>>> Qualifying topics, with counts capped at the minimum for dense catalogues.
     */
    public function sitemapEligible(QueryBuilder $markets, array $categories): array
    {
        $minimum = $this->indexingMinimum();
        $size = array_sum(array_map('count', $this->map));
        // Keep the grouped MySQL/MariaDB plan. On SQLite the index probes
        // win only for dense catalogues. The estimate never decides eligibility.
        if (DB::connection()->getDriverName() !== 'sqlite'
            || array_sum(array_map('array_sum', $categories)) < count($this->locales->all()) * $size * $minimum) {
            return $this->eligible();
        }

        $topics = null;
        foreach ($this->map as $category => $keys) {
            foreach ($keys as $key) {
                $row = DB::query()->selectRaw('? AS parent_key, ? AS topic_key', [$category, $key]);
                $topics = $topics ? $topics->unionAll($row) : $row;
            }
        }
        if (! $topics) {
            return [];
        }
        $approved = $this->approved()->whereColumn(self::CURRENT_INDEX)->selectRaw('1');
        $threshold = DB::table('confession_subtopics as st')
            ->whereColumn('st.locale', 'markets.code')
            ->whereColumn('st.category_key', 'topics.parent_key')
            ->whereColumn('st.subtopic_key', 'topics.topic_key')
            ->whereExists($approved->toBase())
            // A grouped scalar preserves the offset across correlated probes,
            // including on MariaDB when different languages reach the threshold.
            ->select('st.content_hash')->groupBy('st.content_hash')->offset($minimum - 1)->limit(1);
        $groups = DB::query()->fromSub($markets, 'markets')->crossJoinSub($topics->limit($size), 'topics')
            ->where($threshold, '<>', null)->get(['markets.code', 'topics.parent_key', 'topics.topic_key']);
        $eligible = [];
        foreach ($groups as $group) {
            $eligible[$group->code][$group->parent_key][$group->topic_key] = $minimum;
        }

        return $eligible;
    }

    /** A reader can open a collection as soon as one approved story exists. */
    public function published(?string $category = null, ?string $locale = null): array
    {
        return $this->counts($category, $locale, 1);
    }

    /** @return array<string,array<string,array<string,int>>> */
    private function counts(?string $category, ?string $locale, int $minimum): array
    {
        $groups = $this->visible()
            ->when($category !== null, fn ($q) => $q->where('st.category_key', $category))
            ->when($locale !== null, fn ($q) => $q->where('st.locale', $locale))
            ->select('st.locale', 'st.category_key', 'st.subtopic_key')
            ->selectRaw('COUNT(DISTINCT st.content_hash) AS stories')
            ->groupBy('st.locale', 'st.category_key', 'st.subtopic_key')
            ->havingRaw('COUNT(DISTINCT st.content_hash) >= ?', [$minimum])
            ->toBase()->get();

        $counts = [];
        foreach ($groups as $group) {
            if (in_array($group->subtopic_key, $this->keys($group->category_key), true) && $this->locales->resolveTag($group->locale)) {
                $counts[$group->locale][$group->category_key][$group->subtopic_key] = (int) $group->stories;
            }
        }

        return $counts;
    }

    /** Only expose a breadcrumb for an archive the reader could open now. */
    public function publicKey(Confession $story): ?string
    {
        $key = $this->visible()->whereKey($story->id)
            ->where('st.revision_id', $story->public_revision_id)
            ->where('st.locale', $story->locale)->where('st.category_key', $story->category_key)
            ->toBase()->value('st.subtopic_key');

        return in_array($key, $this->keys($story->category_key), true) ? $key : null;
    }

    public function stories(string $locale, string $category, string $key): Builder
    {
        $ids = $this->visible()->where('st.locale', $locale)->where('st.category_key', $category)
            ->where('st.subtopic_key', $key)->selectRaw('MIN(st.confession_id)')->groupBy('st.content_hash');

        return Confession::query()->public()
            ->where('locale', $locale)->where('category_key', $category)->whereIn('confessions.id', $ids);
    }
}
