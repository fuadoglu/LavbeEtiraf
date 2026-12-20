<?php

namespace App\Console\Commands;

use App\Support\Search\EvidenceStore;
use App\Support\Search\Providers\BingWebmaster;
use App\Support\Search\Providers\WebmasterClient;
use App\Support\Search\Providers\YandexWebmaster;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use Throwable;

final class SyncWebmasterEvidence extends Command
{
    protected $signature = 'lavbe:webmaster-evidence {engine : bing or yandex}
                            {--after-id= : Bing only. Start after this numeric story ID}
                            {--limit= : Bing only. Number of public stories to inspect}
                            {--sample-offset= : Yandex only. Read one page of positive samples instead of monitored URLs}';

    protected $description = 'Read one bounded batch of official webmaster observations for the production origin.';

    public function handle(WebmasterClient $client, BingWebmaster $bing, YandexWebmaster $yandex, EvidenceStore $store): int
    {
        $engine = $this->argument('engine');
        $max = (int) config('search_providers.bing.max_stories');
        $offset = $this->option('sample-offset');
        $after = $this->option('after-id');
        $limit = $this->option('limit');

        try {
            if (! $client->configured($engine) ||
                ($engine === 'bing' && ($offset !== null || ! $this->valid($after, 0, PHP_INT_MAX) || ! $this->valid($limit, 1, $max))) ||
                ($engine === 'yandex' && ($limit !== null || $after !== null || ! $this->valid($offset, 0, 49999)))) {
                $this->error('Check engine, options, production origin and provider authorization.');

                return self::INVALID;
            }

            // Finish all network reads before taking any database locks.
            $batch = $engine === 'bing'
                ? $bing->batch((int) ($after ?? 0), (int) ($limit ?? $max))
                : $yandex->batch($offset === null ? null : (int) $offset);
            [$recorded, $duplicate, $skipped] = DB::transaction(static function () use ($batch, $store, $engine): array {
                $recorded = $duplicate = $skipped = 0;
                foreach ($batch['signals'] as [$story, $signal, $time]) {
                    try {
                        if ($store->record($story, $engine, $signal, 'api', $time)) {
                            $recorded++;
                        } else {
                            $duplicate++;
                        }
                    } catch (InvalidArgumentException) {
                        // Stale version, newly private story, impossible time or conflicting verdict.
                        $skipped++;
                    }
                }

                return [$recorded, $duplicate, $skipped];
            }, 3);
        } catch (Throwable $exception) {
            $this->error(match ($exception->getCode()) {
                401, 403, 404 => 'Check provider authorization and verified site.',
                429 => 'Provider quota reached. Wait for the provider reset before retrying.',
                default => 'Provider read or local import failed. No batch was saved.',
            });

            return self::FAILURE;
        }

        $this->info("checked={$batch['checked']} recorded=$recorded duplicate=$duplicate skipped=$skipped");
        if ($batch['after'] !== null && $batch['checked'] > 0) {
            $this->line(($engine === 'bing' ? '--after-id=' : '--sample-offset=').$batch['after']);
        }

        return self::SUCCESS;
    }

    private function valid(?string $number, int $min, int $max): bool
    {
        return $number === null || (preg_match('/^(0|[1-9]\d*)$/D', $number) &&
            filter_var($number, FILTER_VALIDATE_INT, ['options' => ['min_range' => $min, 'max_range' => $max]]) !== false);
    }
}
