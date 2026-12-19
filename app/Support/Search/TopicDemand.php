<?php

namespace App\Support\Search;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\RoutePatterns;
use App\Support\Lavbe\Subtopics;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use RuntimeException;

final readonly class TopicDemand
{
    public function __construct(private SearchConsoleClient $client, private LocaleRegistry $catalog, private Subtopics $subtopics) {}

    // Request page and market, never query text. The provider selects the
    // highest-click rows independently for each intent. Samples can overlap.
    public function sample(array $language, array $payload, #[\SensitiveParameter] string $token): array
    {
        $locale = $language['code'];
        $prefix = $this->client->origin().'/'.$language['segment'].'/';
        $path = '(topics/[a-z-]+(?:/[a-z-]+)?|confession/'.RoutePatterns::UUID_V4.')';
        $scope = '^'.preg_quote($prefix).$path.'$';
        $payload['dimensions'] = ['page', 'country'];
        $payload['rowLimit'] = min(1000, max(1, (int) config('seo.topic_demand_row_limit')));
        $payload['dimensionFilterGroups'][0]['filters'][0]['expression'] = $scope;
        $groups = [];
        foreach (['all' => []] + config('search_intents.'.$locale) as $intent => $phrases) {
            $request = $payload;
            if ($phrases) {
                $request['dimensionFilterGroups'][0]['filters'][] = [
                    'dimension' => 'query', 'operator' => 'includingRegex',
                    'expression' => '(?i)('.implode('|', array_map(preg_quote(...), $phrases)).')',
                ];
            }
            $report = $this->client->analytics($request, $token);
            $rows = array_key_exists('rows', $report) ? $report['rows'] : [];
            if (($report['responseAggregationType'] ?? null) !== 'byPage' || ! is_array($rows)
                || ! array_is_list($rows) || count($rows) > $payload['rowLimit']) {
                throw new RuntimeException;
            }
            $groups = array_merge($groups, $this->aggregate($rows, $scope, $locale, $intent));
        }

        return $groups;
    }

    private function aggregate(array $rows, string $scope, string $locale, string $intent): array
    {
        $observed = $ids = [];
        $eligible = null;
        foreach ($rows as $row) {
            $keys = $row['keys'] ?? null;
            if (! is_array($keys) || count($keys) !== 2 || ! is_string($keys[0] ?? null)
                || ! preg_match('~'.$scope.'~D', $keys[0], $match)
                || ! is_string($keys[1] ?? null) || ! preg_match('/^[a-zA-Z]{3}$/D', $keys[1])) {
                throw new RuntimeException;
            }
            $country = strtoupper($keys[1]);
            $parts = explode('/', $match[1]);
            [$type, $key] = $parts;
            if ($type === 'topics' && isset($parts[2])) {
                // Include qualified subtopic pages in the parent rollup without increasing API requests.
                $eligible ??= $this->subtopics->eligible(locale: $locale);
                if (! isset($eligible[$locale][$key][$parts[2]])) {
                    continue;
                }
            }
            if (isset($observed[$match[1]][$country])) {
                throw new RuntimeException;
            }
            if ($type === 'confession') {
                $ids[$key] = true;
            }
            $observed[$match[1]][$country] = SearchConsoleClient::counts($row);
        }

        $topics = [];
        foreach (array_chunk(array_keys($ids), 300) as $chunk) {
            $topics += Confession::query()->public()->where('locale', $locale)->where('origin', '!=', 'ai')
                ->whereIn('public_id', $chunk)->pluck('category_key', 'public_id')->all();
        }
        $groups = [];
        foreach ($observed as $page => $markets) {
            [$type, $key] = explode('/', $page);
            $topic = $type === 'topics' ? $key : ($topics[$key] ?? '');
            if (! $this->catalog->category($topic)) {
                continue;
            }
            foreach ($markets as $country => $metrics) {
                $id = $country.'/'.$topic;
                $groups[$id] ??= ['category_key' => $topic, 'country' => $country, 'intent' => $intent,
                    'impressions' => 0, 'clicks' => 0];
                foreach ($metrics as $name => $count) {
                    $groups[$id][$name] += $count;
                    if (! is_int($groups[$id][$name])) {
                        throw new RuntimeException;
                    }
                }
            }
        }

        $minimum = max(1, (int) config('seo.topic_demand_min_impressions'));

        return array_values(array_filter($groups, fn ($row) => $row['impressions'] >= $minimum));
    }

    public function plan(string $locale, string $month, ?string $country, Collection $coverage): Collection
    {
        $samples = DB::table('growth_search_topics')->where('site_key', $this->client->siteKey())
            ->where('locale', $locale)->where('month', $month)
            ->when($country, fn ($q) => $q->where('country', $country))
            ->selectRaw('category_key, intent, SUM(impressions) AS impressions, SUM(clicks) AS clicks, MAX(fetched_at) AS fetched_at')
            ->groupBy('category_key', 'intent')->get()->groupBy('category_key');

        $published = $this->subtopics->published(locale: $locale)[$locale] ?? [];

        return collect($this->catalog->catalog()['categories'])->mapWithKeys(function ($topic) use ($coverage, $samples, $locale, $published) {
            $key = $topic['key'];
            $metrics = $samples->get($key, collect())->keyBy('intent');
            $all = $metrics->get('all');
            $advice = $metrics->get('advice')?->impressions;
            $peers = $metrics->get('peers')?->impressions;
            $gap = max(0, (int) config('seo.category_min_public_items') - $coverage->get($key, 0));

            return [$key => [
                'label' => $topic['labels'][app()->getLocale()], 'gap' => $gap,
                'example' => trans('topic_tools.examples.'.$key, [], $locale),
                'available' => count($this->subtopics->keys($key)),
                'published' => collect($published[$key] ?? [])->sortDesc()->mapWithKeys(fn ($count, $slug) => [
                    route('subtopic.show', ['locale' => $this->catalog->urlSegment($locale), 'category' => $key, 'subtopic' => $slug]) => $this->subtopics->label($key, $slug, $locale),
                ]),
                'impressions' => $all?->impressions, 'clicks' => $all?->clicks,
                'advice' => $advice, 'peers' => $peers, 'updated' => $metrics->max('fetched_at'),
                'suggestion' => match (true) {
                    $gap > 0 => 'invite',
                    $advice > $peers => 'discuss',
                    $peers > $advice => 'invite',
                    $all && ! $all->clicks => 'review',
                    default => null,
                },
            ]];
        })->sortByDesc('impressions');
    }
}
