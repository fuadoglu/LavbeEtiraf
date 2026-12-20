<?php

namespace App\Support\Automation\Production;

use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Models\User;
use App\Support\Automation\Engine;
use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Planner
{
    public const KINDS = ['confession', 'comment'];

    public function __construct(private LocaleRegistry $catalog) {}

    private function start(): Carbon
    {
        return now()->setTimezone(config('automation.production.timezone') ?: config('feed.week_timezone'))->startOfDay();
    }

    public function day(): string
    {
        return $this->start()->toDateString();
    }

    // Match the lock order of settings, rule updates and provider budget reservations.
    // This is also the cross-language daily cap lock. Never held during HTTP.
    public function lock(?User $admin = null): void
    {
        $controls = DB::table('automation_controls')->where('id', 1);
        if (DB::connection()->getDriverName() === 'sqlite') {
            // SQLite ignores FOR UPDATE. Acquire the writer slot before reading
            // the plan so overlapping ticks cannot deadlock on lock upgrade.
            $controls->update(['version' => DB::raw('version')]);
        }
        $controls->lockForUpdate()->firstOrFail();
        if ($admin) {
            abort_unless(ModeratorGrant::activeForLocale($admin, '*')->where('role', 'admin')->lockForUpdate()->first(), 404);
        }
    }

    public function setRule(User $admin, string $locale, string $category, string $kind, int $minimum, int $maximum, ?int $ceiling = null, bool $inherit = false): void
    {
        $scope = compact('locale', 'category', 'kind');
        $ceiling ??= $maximum;
        $this->validateRule($locale, $category, $kind, $minimum, $maximum, $ceiling);
        DB::transaction(function () use ($admin, $scope, $minimum, $maximum, $ceiling, $inherit) {
            $this->lock($admin);
            $values = compact('minimum', 'maximum', 'ceiling');
            if ($inherit) {
                abort_if($scope['locale'] === '*', 422);
                abort_unless(DB::table('ai_production_rules')->where($scope)->delete() === 1, 409);
                $values = ['inherit' => true];
            } else {
                DB::table('ai_production_rules')->updateOrInsert($scope, $values + ['updated_at' => now()]);
            }
            ModerationAudit::query()->create([
                'actor_user_id' => $admin->id, 'target_type' => 'production_rule',
                'target_key' => implode('/', $scope), 'decision' => 'production_rule',
                'grant_snapshot' => ['role' => 'admin'] + $scope + $values,
                'request_id' => (string) Str::uuid(), 'created_at' => now(),
            ]);
            $this->synchronize();
        }, (int) config('database.transaction_retries'));
    }

    private function validateRule(string $locale, string $category, string $kind, int $minimum, int $maximum, int $ceiling): void
    {
        abort_unless(in_array($kind, self::KINDS, true)
            && ($locale === '*' ? $category === '*' : in_array($locale, array_column($this->catalog->all(), 'code'), true))
            && ($category === '*' || $this->catalog->category($category))
            && $minimum >= 0 && $minimum <= $maximum && $maximum <= (int) config('automation.production.max_target', 25)
            && $ceiling >= 0 && $ceiling <= $maximum, 422);
    }

    public function preview(string $locale, string $category, string $kind, int $minimum, int $maximum, ?int $ceiling = null, bool $inherit = false): array
    {
        $ceiling ??= $maximum;
        $this->validateRule($locale, $category, $kind, $minimum, $maximum, $ceiling);
        abort_if($inherit && $locale === '*', 422);
        $proposal = (object) compact('locale', 'category', 'kind', 'minimum', 'maximum', 'ceiling', 'inherit');
        $affected = $total = $ai = 0;
        foreach ($this->rules($proposal) as $row) {
            if ($row['kind'] === $kind) {
                $affected += (int) $row['affected'];
                $total += $row['maximum'];
                $ai += $row['ceiling'];
            }
        }

        return ['affected' => $affected, 'maximum' => $total, 'ceiling' => min($ai, $this->limit())];
    }

    private function rules(?object $proposal = null): iterable
    {
        $rules = [];
        foreach (DB::table('ai_production_rules')->get() as $rule) {
            $rules[$rule->kind][$rule->locale][$rule->category] = $rule;
        }
        if ($proposal) {
            if ($proposal->inherit) {
                $existing = $rules[$proposal->kind][$proposal->locale][$proposal->category] ?? null;
                abort_unless($existing, 409);
                $parent = $proposal->category === '*' ? null : ($rules[$proposal->kind][$proposal->locale]['*'] ?? null);
                $proposal = clone ($parent ?? $rules[$proposal->kind]['*']['*']);
                $rules[$existing->kind][$existing->locale][$existing->category] = $proposal;
            } else {
                $rules[$proposal->kind][$proposal->locale][$proposal->category] = $proposal;
            }
        }
        foreach (array_column($this->catalog->all(), 'code') as $locale) {
            foreach (array_column($this->catalog->catalog()['categories'], 'key') as $category) {
                foreach (self::KINDS as $kind) {
                    $rule = $rules[$kind][$locale][$category] ?? $rules[$kind][$locale]['*'] ?? $rules[$kind]['*']['*'];
                    $source = $rule->locale === '*' ? 'global' : ($rule->category === '*' ? 'language' : 'pair');
                    yield compact('locale', 'category', 'kind', 'source') + [
                        'minimum' => (int) $rule->minimum, 'maximum' => (int) $rule->maximum,
                        'ceiling' => (int) $rule->ceiling, 'affected' => $rule === $proposal,
                    ];
                }
            }
        }
    }

    public function limit(): int
    {
        return max(0, (int) config('automation.production.daily_limit', 25));
    }

    /** A busy combination must not simply move the displaced AI job to a different language. */
    public function pool(array $rows): array
    {
        $maximum = $this->limit();
        $percentage = max(0, min(100, (int) config('automation.production.daily_min_percent')));
        $minimum = (int) ceil($maximum * $percentage / 100);
        $target = $this->draw('pool|'.$this->day(), $minimum, $maximum);
        $languages = Engine::controls()->languages;
        $people = 0;
        foreach ($rows as $row) {
            if ($row['ceiling'] > 0 && in_array($row['locale'], $languages, true)) {
                $people += min($row['target'], $row['guest'] + $row['staff']);
            }
        }

        return compact('minimum', 'maximum', 'target', 'people') + ['available' => max(0, $target - $people)];
    }

    /** Pace both aggregate and individual limits so real posts can fill today's target. */
    public function due(int $limit): int
    {
        $start = $this->start();
        $duration = $start->copy()->addDay()->timestamp - $start->timestamp;
        $elapsed = now()->timestamp - $start->timestamp;

        return min($limit, 1 + intdiv($limit * $elapsed, $duration));
    }

    private function target(array $rule, string $day): int
    {
        $key = implode('|', [$day, $rule['locale'], $rule['category'], $rule['kind']]);

        return $this->draw($key, $rule['minimum'], $rule['maximum']);
    }

    private function draw(string $key, int $minimum, int $maximum): int
    {
        $seed = hash_hmac('sha256', $key, (string) config('app.key'));
        $fraction = hexdec(substr($seed, 0, 8)) / 4294967296;

        return $minimum + (int) floor($fraction * (1 + $maximum - $minimum));
    }

    /** The same draw drives the preview and the real job, even through DST. */
    public function forecast(array $rule): array
    {
        $start = $this->start();
        $days = [];
        for ($offset = 0; $offset < 7; $offset++) {
            $day = $start->copy()->addDays($offset);
            $days[] = ['date' => $day->toDateString(), 'label' => $day->format('d.m'), 'target' => $this->target($rule, $day->toDateString())];
        }

        return $days;
    }

    /** First spread a scarce shared budget among languages, then rotate topics and kinds.
     * Count attempts, including failures, so a problem in one lane cannot starve the rest.
     */
    public function schedule(array $rows): array
    {
        $today = $this->day();
        $week = DB::table('ai_production_tasks')->where('day', '>=', $this->start()->subDays(7)->toDateString())
            ->where('day', '<', $today)->groupBy('locale', 'category', 'kind')
            ->selectRaw('locale, category, kind, count(*) as attempts')->get();
        $history = $totals = $attempts = $groups = [];
        foreach ($week as $entry) {
            $history[$entry->locale][$entry->category][$entry->kind] = (int) $entry->attempts;
            $totals[$entry->locale] = ($totals[$entry->locale] ?? 0) + $entry->attempts;
        }
        foreach ($rows as $row) {
            ['locale' => $locale, 'category' => $category, 'kind' => $kind] = $row;
            $attempts[$locale] = ($attempts[$locale] ?? 0) + $row['attempts'];
            if (! $row['remaining'] || (isset($row['subject']) && $row['attempts'] > 0) || $row['attempts'] > $row['ceiling']
                || $this->due(min($row['target'], $row['ceiling'])) <= $row['ai'] + $row['reserved']) {
                continue;
            }
            $rank = [$row['attempts'], $history[$locale][$category][$kind] ?? 0, -($row['signals']['priority'] ?? 0), hash_hmac('sha256', "order|$today|$locale|$category|$kind", (string) config('app.key'))];
            $groups[$locale][] = [$rank, $row];
        }
        $queue = [];
        foreach ($groups as $locale => $candidates) {
            sort($candidates);
            foreach ($candidates as $turn => [$_, $row]) {
                $queue[] = [$attempts[$locale] + $turn, $totals[$locale] ?? 0, -($row['signals']['priority'] ?? 0), hash('sha256', "$today|$locale|$turn"), $row];
            }
        }
        sort($queue);

        return array_map(static fn (array $entry) => end($entry), $queue);
    }

    /** Read-only projection; target remains stable before and after the scheduler runs. */
    public function rows(): array
    {
        $day = $this->day();
        $stored = [];
        foreach (DB::table('ai_production_days')->where('day', $day)->get() as $item) {
            $stored[$item->kind][$item->locale][$item->category] = (int) $item->target;
        }
        $counts = $this->supply();
        $demand = new EditorialDemand($this->start());
        $rotation = Engine::controls()->story_rotation ? app(StoryCalendar::class) : null;
        $calendar = [];
        $rows = [];
        foreach ($this->rules() as $rule) {
            ['locale' => $locale, 'category' => $category, 'kind' => $kind] = $rule;
            $saved = $stored[$kind][$locale][$category] ?? null;
            // A range edit recalculates today's projection without rolling the dice again.
            $target = $this->target($rule, $day);
            $row = $rule + ($counts[$kind][$locale][$category] ?? []) + [
                'guest' => 0, 'staff' => 0, 'unknown' => 0, 'ai' => 0, 'reserved' => 0, 'pending' => 0, 'attempts' => 0,
            ];
            // Pending human contributions hold at most one place, for a short grace period.
            $capacity = max(0, min($target - $row['guest'] - $row['staff'] - min(1, $row['pending']), $rule['ceiling']) - $row['ai']);
            if ($rotation && $kind === 'confession') {
                $calendar[$locale] ??= $rotation->on($locale, $day);
                $row['subject'] = $calendar[$locale][$category] ?? null;
                // A real submission takes precedence even when the general target is higher.
                $open = $row['subject'] && ! ($row['pending'] || $row['guest'] || $row['staff'] || $row['ai']);
                $capacity = $open ? min(1, $capacity) : 0;
            }
            if ($kind === 'confession') {
                $signals = $demand->signals($locale, $category, $rotation !== null);
                $adjusted = EditorialDemand::reduce($capacity, $signals, $this->draw("history|$day|$locale|$category", 0, 629));
                $row['signals'] = $signals + ['reduction' => $capacity - $adjusted];
                $capacity = $adjusted;
            }
            $remaining = max(0, $capacity - $row['reserved']);
            $rows[] = $row + compact('target', 'capacity', 'remaining', 'saved');
        }

        return $rows;
    }

    /** Called only inside lock(). No delayed production from yesterday is retained. */
    public function synchronize(): array
    {
        $day = $this->day();
        DB::table('ai_production_tasks')->whereIn('status', ['reserved', 'draft'])
            ->where(fn ($q) => $q->where('day', '!=', $day)->orWhere('lease_until', '<=', now()))
            ->update(['status' => 'expired', 'ciphertext' => null, 'lease_until' => null, 'updated_at' => now()]);
        $rows = $this->rows();
        $updates = [];
        $cancelled = [];
        $free = max(0, $this->pool($rows)['available'] - array_sum(array_column($rows, 'ai')));
        $capacities = [];
        foreach ($rows as $row) {
            $capacities[$row['locale']][$row['category']][$row['kind']] = $row['capacity'];
            if ($row['saved'] !== $row['target']) {
                $updates[] = ['day' => $day] + array_intersect_key($row, array_flip(['locale', 'category', 'kind', 'target']));
            }
        }
        foreach (array_chunk($updates, 150) as $chunk) {
            DB::table('ai_production_days')->upsert($chunk, ['day', 'locale', 'category', 'kind'], ['target']);
        }

        // Keep earlier reservations first. A new guest contribution or a lower cap
        // releases excess reservations even when no one visits the drafts screen.
        if (array_sum(array_column($rows, 'reserved')) > 0) {
            $active = DB::table('ai_production_tasks')->where('day', $day)->whereIn('status', ['reserved', 'draft'])
                ->orderBy('id')->lockForUpdate()->get(['id', 'locale', 'category', 'kind']);
            foreach ($active as $task) {
                if ($free > 0 && $capacities[$task->locale][$task->category][$task->kind] > 0) {
                    $capacities[$task->locale][$task->category][$task->kind]--;
                    $free--;
                } else {
                    $cancelled[] = $task->id;
                }
            }
        }
        if ($cancelled) {
            DB::table('ai_production_tasks')->whereIn('id', $cancelled)
                ->update(['status' => 'skipped', 'lease_until' => null, 'ciphertext' => null, 'updated_at' => now()]);

            return $this->rows();
        }

        return $rows;
    }

    private function supply(): array
    {
        $start = $this->start();
        $zone = config('app.timezone');
        $from = $start->copy()->setTimezone($zone);
        $until = $start->copy()->addDay()->setTimezone($zone);
        $counts = [];
        foreach (self::KINDS as $kind) {
            $story = $kind === 'confession';
            $table = $story ? 'confessions' : 'confession_comments';
            $query = DB::table("$table as t");
            if (! $story) {
                $query->join('confessions as parent', 't.confession_id', '=', 'parent.id');
            }
            $group = $story ? 't' : 'parent';
            $published = (clone $query)->where('t.first_published_at', '>=', $from)->where('t.first_published_at', '<', $until)
                ->selectRaw("$group.locale, $group.category_key as category, t.origin, count(*) as total")
                ->groupBy("$group.locale", "$group.category_key", 't.origin')->get();
            foreach ($published as $item) {
                $counts[$kind][$item->locale][$item->category][$item->origin] = (int) $item->total;
            }
            $revision = $story ? 'confession_revisions' : 'confession_comment_revisions';
            $key = $story ? 'confession_id' : 'comment_id';
            $category = $story ? 'r.category_key' : 'parent.category_key';
            $pending = $query->join("$revision as r", "r.$key", '=', 't.id')
                ->whereNull('t.first_published_at')->where('t.status', 'unpublished')->where('r.status', 'pending')
                ->whereIn('t.origin', ['guest', 'staff'])->where('r.created_at', '>=', now()->subMinutes(config('production.pending_grace_minutes')))
                ->selectRaw("$group.locale, $category as category, count(*) as total")->groupBy("$group.locale", $category)->get();
            foreach ($pending as $item) {
                $counts[$kind][$item->locale][$item->category]['pending'] = (int) $item->total;
            }
        }
        $tasks = DB::table('ai_production_tasks')->where('day', $this->day())
            ->selectRaw("kind, locale, category, count(*) as attempts, count(published_at) as releases,
                sum(case when status in ('draft','reserved') then 1 else 0 end) as held")
            ->groupBy('kind', 'locale', 'category')->get();
        foreach ($tasks as $task) {
            $bucket = &$counts[$task->kind][$task->locale][$task->category];
            $bucket['attempts'] = (int) $task->attempts;
            $bucket['reserved'] = (int) $task->held;
            $bucket['ai'] = max($bucket['ai'] ?? 0, (int) $task->releases);
            unset($bucket);
        }

        return $counts;
    }
}
