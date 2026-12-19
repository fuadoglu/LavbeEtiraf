<?php

namespace App\Support\Lavbe;

use App\Models\Confession;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\JoinClause;
use Illuminate\Support\Facades\DB;

final class ConfessionSearch
{
    private const MAX_GRAM_LENGTH = 3;

    private const INSERT_BATCH = 300;

    public static function update(Confession $confession): void
    {
        if (! $confession->wasRecentlyCreated && ! $confession->wasChanged(['status', 'published_at', 'public_revision_id', 'locale', 'title', 'body'])) {
            return;
        }

        if ($confession->status !== 'public' || ! $confession->public_revision_id || ! $confession->published_at) {
            if ($confession->getOriginal('status') === 'public') {
                DB::table('confession_search_documents')->where('confession_id', $confession->id)->delete();
            }

            return;
        }

        self::store($confession->id, $confession->locale, $confession->title, $confession->body);
    }

    public static function store(int $confessionId, string $locale, string $title, string $body): void
    {
        $title = SearchPreview::fold($title, $locale);
        $body = SearchPreview::fold($body, $locale);
        $grams = [];
        foreach ([$title, $body] as $text) {
            $characters = mb_str_split($text);
            $length = count($characters);
            for ($position = 0; $position < $length; $position++) {
                $gram = '';
                $limit = min($length, $position + self::MAX_GRAM_LENGTH);
                for ($end = $position; $end < $limit; $end++) {
                    $gram .= $characters[$end];
                    $grams[hash('xxh3', $gram)] = true;
                }
            }
        }

        DB::transaction(function () use ($confessionId, $locale, $title, $body, $grams): void {
            DB::table('confession_search_documents')->upsert(
                [['confession_id' => $confessionId, 'title' => $title, 'body' => $body]],
                ['confession_id'],
                ['title', 'body'],
            );
            DB::table('confession_search_grams')->where('confession_id', $confessionId)->delete();
            foreach (array_chunk(array_keys($grams), self::INSERT_BATCH) as $chunk) {
                DB::table('confession_search_grams')->insert(array_map(fn ($gram): array => [
                    'locale' => $locale, 'gram' => (string) $gram, 'confession_id' => $confessionId,
                ], $chunk));
            }
        });
    }

    /** @return Builder<Confession> */
    public static function query(string $locale, ?string $category, string $term, ?string $subtopic = null): Builder
    {
        $query = $term !== ''
            ? self::matchingText($locale, $term)
            : Confession::query()->join('confession_revisions as search_revision', 'search_revision.id', '=', 'confessions.public_revision_id');

        // A category-only request browses the approved feed without scanning the text index.
        if ($category !== null) {
            $query->where('confessions.category_key', $category)->where('confessions.origin', '!=', 'ai');
        } elseif ($term === '' || $subtopic !== null) {
            $query->whereRaw('1 = 0');
        }

        if ($subtopic !== null) {
            $query->join('confession_subtopics as st', static function (JoinClause $join): void {
                $join->on('st.confession_id', 'confessions.id')
                    ->on('st.revision_id', 'confessions.public_revision_id')
                    ->on('st.category_key', 'confessions.category_key')
                    ->on('st.locale', 'confessions.locale');
            })->where('st.subtopic_key', $subtopic);
        }

        return $query->select('confessions.*')->withPublicActivity()->published()
            ->where('confessions.locale', $locale)->whereNull('confessions.deleted_at')
            ->where('confessions.published_at', '<=', now())
            ->whereColumn('search_revision.confession_id', 'confessions.id')
            ->whereColumn('search_revision.category_key', 'confessions.category_key')
            ->where('search_revision.status', 'approved')
            ->orderByDesc('confessions.published_at')->orderByDesc('confessions.id');
    }

    /** @return Builder<Confession> */
    private static function matchingText(string $locale, string $term): Builder
    {
        $term = SearchPreview::fold($term, $locale);
        $length = min(self::MAX_GRAM_LENGTH, mb_strlen($term));
        $last = mb_strlen($term) - $length;
        $positions = array_unique([0, intdiv($last, 2), $last]);
        $grams = array_unique(array_map(fn (int $position): string => hash('xxh3', mb_substr($term, $position, $length)), $positions));

        // These keys select candidates. The literal check rejects collisions and disjoint matches.
        $candidates = DB::table('confession_search_grams')->select('confession_id')
            ->where('locale', $locale)->whereIn('gram', $grams);
        if (count($grams) > 1) {
            $candidates->groupBy('confession_id')->havingRaw('COUNT(*) = ?', [count($grams)]);
        }
        $mysql = in_array(DB::connection()->getDriverName(), ['mysql', 'mariadb'], true);
        $join = $mysql ? 'STRAIGHT_JOIN' : 'CROSS JOIN';
        $title = $mysql ? 'LOCATE(BINARY ?, BINARY search_document.title)' : 'INSTR(search_document.title, ?)';
        $body = $mysql ? 'LOCATE(BINARY ?, BINARY search_document.body)' : 'INSTR(search_document.body, ?)';

        // Start with indexed candidates even when the optimizer estimates zero matches poorly.
        $source = "({$candidates->toSql()}) AS search_candidates"
            ." $join confessions ON confessions.id = search_candidates.confession_id"
            ." $join confession_revisions AS search_revision ON search_revision.id = confessions.public_revision_id"
            ." $join confession_search_documents AS search_document ON search_document.confession_id = search_candidates.confession_id";

        return Confession::query()->fromRaw($source, $candidates->getBindings())
            ->whereRaw("($title > 0 OR $body > 0)", [$term, $term])
            ->orderByRaw("CASE WHEN $title > 0 THEN 0 ELSE 1 END", [$term]);
    }
}
