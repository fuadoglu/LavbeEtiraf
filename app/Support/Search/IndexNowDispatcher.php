<?php

namespace App\Support\Search;

use App\Models\Confession;
use App\Models\IndexNowDelivery;
use App\Support\Http\CanonicalOrigin;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\RoutePatterns;
use App\Support\Operations\ReleaseChecks;
use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection as Models;
use Illuminate\Database\Query\Builder as Query;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

class IndexNowDispatcher
{
    public const EVENT_TYPES = ['publish', 'hide', 'withdraw', 'restore', 'terminal_delete', 'update_continuation'];

    public function dispatch(?int $limit = null): array
    {
        $empty = ['delivered' => 0, 'retried' => 0, 'failed' => 0];
        if (! $this->configurationIsValid()) {
            return $empty + ['skipped' => 'configuration'];
        }

        $throttle = 'indexnow:retry-after:'.$this->host();
        if (Cache::has($throttle)) {
            return $empty + ['skipped' => 'retry-after'];
        }

        $limit = max(1, min((int) config('delivery.indexnow.batch_max'), $limit ?? (int) config('delivery.indexnow.batch_size')));
        $batch = $this->candidates($limit)->get()->keyBy('event_key');
        if ($batch->isEmpty()) {
            return $empty;
        }

        $deliveries = $this->claim($batch);
        $failed = $delivered = $retried = 0;
        $siteKey = EvidenceStore::siteKey();
        $urls = [];
        $locales = app(LocaleRegistry::class);
        foreach ($deliveries as $key => $delivery) {
            $event = $batch[$key];
            $locale = $locales->resolveTag($event->locale);
            if (! $locale || $locale['code'] !== $event->story_locale || ! preg_match('/^'.RoutePatterns::UUID_V4.'$/D', $event->target_public_id)) {
                $delivery->forceFill([
                    'claimed_until' => null, 'failed_at' => now(), 'response_code' => null, 'last_error_code' => 'invalid_target',
                ])->save();
                $deliveries->forget($key);
                $failed++;

                continue;
            }

            // The protocol transmits only URLs. One URL covers every change to it in this batch.
            $urls[$event->target_public_id] = rtrim((string) config('app.url'), '/').'/'.$locale['segment'].'/confession/'.$event->target_public_id;
        }
        if (! $urls) {
            return compact('delivered', 'retried', 'failed');
        }

        try {
            $response = Http::acceptJson()->asJson()->withoutRedirecting()
                ->connectTimeout((int) config('delivery.indexnow.connect_timeout_seconds'))
                ->timeout((int) config('delivery.indexnow.timeout_seconds'))
                ->post((string) config('services.indexnow.endpoint'), [
                    'host' => $this->host(),
                    'key' => (string) config('services.indexnow.key'),
                    'urlList' => array_values($urls),
                ]);
        } catch (ConnectionException) {
            $response = null;
        }

        $code = $response?->status();
        $retryAfter = in_array($code, [429, 503], true) ? $this->retryAfter($response->header('Retry-After')) : 0;
        if ($code === 429 && $retryAfter === 0) {
            $retryAfter = $this->backoff($deliveries->max('attempts'));
        }
        if ($retryAfter > 0) {
            Cache::put($throttle, true, $retryAfter);
        }

        // A slow process cannot acknowledge a lease that has since been reclaimed.
        foreach ($deliveries->groupBy('attempts') as $attempts => $group) {
            $records = IndexNowDelivery::query()->whereKey($group->modelKeys())
                ->where('attempts', $attempts)->whereNotNull('claimed_until');
            $outcome = [
                'claimed_until' => null, 'response_code' => $code,
                'last_error_code' => match ($code) {
                    null => 'connection',400 => 'request_invalid',403 => 'key_denied',422 => 'url_mismatch',default => 'http_'.$code,
                },
            ];
            if (in_array($code, [200, 202], true)) {
                $outcome['last_error_code'] = null;
                $delivered += $records->update($outcome + ['delivered_at' => now(), 'site_key' => $siteKey]);
            } elseif (($code === null || $code === 408 || $code === 429 || $code >= 500)
                && $attempts < (int) config('services.indexnow.max_attempts')) {
                $delay = max($retryAfter, $this->backoff($attempts));
                $retried += $records->update($outcome + ['next_attempt_at' => now()->addSeconds($delay)]);
            } else {
                $failed += $records->update($outcome + ['failed_at' => now()]);
            }
        }

        return compact('delivered', 'retried', 'failed');
    }

    /** Unbound historical receipts are not evidence for this origin. They remain delivered for dispatch. */
    public function reportingEvents(): Query
    {
        return $this->events()->where(fn (Query $events) => $events->whereNull('d.delivered_at')
            ->orWhere(fn (Query $receipts) => $receipts->where('d.site_key', EvidenceStore::siteKey())
                ->whereIn('d.response_code', [200, 202])));
    }

    /** Both dispatch and the admin backlog exclude private, never-published audit events. */
    public function events(): Query
    {
        $targets = Confession::query()->select('public_id', 'locale')
            ->public()->orWhere(fn (Builder $q) => $q->where('ever_public', true)
            ->whereIn('status', ['withdrawn', 'hidden', 'deleted']));

        return DB::table('moderation_outbox AS o')
            ->joinSub($targets, 'targets', 'targets.public_id', '=', 'o.target_public_id')
            ->leftJoin('indexnow_deliveries AS d', 'd.moderation_outbox_id', '=', 'o.id')
            ->whereIn('o.event_type', self::EVENT_TYPES)
            ->where(fn (Query $q) => $q->whereNotNull('d.delivered_at')
                ->orWhereNotIn('o.event_type', ['publish', 'update_continuation', 'restore'])
                ->orWhereNotExists(fn (Query $newer) => $newer->selectRaw('1')->from('moderation_outbox AS removal')
                    ->whereColumn('removal.target_public_id', 'o.target_public_id')
                    ->whereColumn('removal.id', '>', 'o.id')
                    ->whereIn('removal.event_type', ['withdraw', 'hide', 'terminal_delete'])));
    }

    private function candidates(int $limit): Query
    {
        $recent = now()->subSeconds((int) config('delivery.indexnow.update_interval_seconds'));

        return $this->events()->select('o.id', 'o.event_key', 'o.target_public_id', 'o.locale', 'targets.locale as story_locale', 'd.id as delivery_id')
            ->whereNull('d.delivered_at')->whereNull('d.failed_at')
            ->where(fn (Query $q) => $q->whereNull('d.next_attempt_at')->orWhere('d.next_attempt_at', '<=', now()))
            ->where(fn (Query $q) => $q->whereNull('d.claimed_until')->orWhere('d.claimed_until', '<=', now()))
            // Avoid rapid updates, without delaying removals or blocking unrelated stories.
            ->where(fn (Query $q) => $q->whereNotIn('o.event_type', ['publish', 'update_continuation'])
                ->orWhereNotExists(fn (Query $history) => $history->selectRaw('1')
                    ->from('moderation_outbox AS prior')
                    ->join('indexnow_deliveries AS sent', 'sent.moderation_outbox_id', '=', 'prior.id')
                    ->whereColumn('prior.target_public_id', 'o.target_public_id')
                    ->where('sent.delivered_at', '>', $recent)))
            ->orderByRaw("CASE WHEN o.event_type IN ('withdraw','terminal_delete','hide') THEN 0 ELSE 1 END")
            ->orderBy('o.id')->limit($limit);
    }

    /**
     * @param  Collection<string, \stdClass>  $batch
     * @return Models<string, IndexNowDelivery>
     */
    private function claim(Collection $batch): Models
    {
        return DB::transaction(function () use ($batch): Models {
            $now = now();
            // The unique event_key serializes creation when another cron has selected the same batch.
            $new = $batch->whereNull('delivery_id')->values()->map(fn ($event) => [
                'event_key' => $event->event_key, 'moderation_outbox_id' => $event->id,
                'created_at' => $now, 'updated_at' => $now,
            ]);
            if ($new->isNotEmpty()) {
                IndexNowDelivery::query()->insertOrIgnore($new->all());
            }

            $deliveries = IndexNowDelivery::query()->whereIn('event_key', $batch->keys())
                ->whereNull('delivered_at')->whereNull('failed_at')
                ->where(fn (Builder $q) => $q->whereNull('next_attempt_at')->orWhere('next_attempt_at', '<=', $now))
                ->where(fn (Builder $q) => $q->whereNull('claimed_until')->orWhere('claimed_until', '<=', $now))
                ->orderBy('id')->lockForUpdate()->get();
            if ($deliveries->isNotEmpty()) {
                IndexNowDelivery::query()->whereKey($deliveries->modelKeys())->update([
                    'attempts' => DB::raw('attempts + 1'),
                    'claimed_until' => $now->copy()->addSeconds((int) config('delivery.indexnow.claim_seconds')),
                    'next_attempt_at' => null,
                ]);
                foreach ($deliveries as $delivery) {
                    $delivery->attempts++;
                }
            }

            return $deliveries->keyBy('event_key');
        }, (int) config('database.transaction_retries'));
    }

    public function configurationIsValid(): bool
    {
        $key = (string) config('services.indexnow.key');
        $url = (string) config('app.url');

        return app()->environment('production') && ! config('app.debug')
            && preg_match('/^'.RoutePatterns::INDEXNOW_KEY.'$/D', $key) === 1
            && in_array(config('services.indexnow.endpoint'), config('delivery.indexnow.endpoints'), true)
            && CanonicalOrigin::host($url) !== null
            && ! ReleaseChecks::hasDemo();
    }

    private function host(): string
    {
        return (string) parse_url((string) config('app.url'), PHP_URL_HOST);
    }

    private function retryAfter(string $value): int
    {
        if ($value === '') {
            return 0;
        }
        if (ctype_digit($value)) {
            $seconds = (int) $value;
        } else {
            $at = DateTimeImmutable::createFromFormat(DATE_RFC7231, $value, new DateTimeZone('UTC'));
            $seconds = $at ? $at->getTimestamp() - now()->getTimestamp() : 0;
        }

        return max(0, min($seconds, (int) config('delivery.indexnow.retry_max_seconds')));
    }

    private function backoff(int $attempts): int
    {
        return min(
            (int) config('delivery.indexnow.retry_max_seconds'),
            (int) config('delivery.indexnow.retry_initial_seconds') * (2 ** min((int) config('delivery.indexnow.retry_exponent_max'), max(0, $attempts - 1))),
        );
    }
}
