<?php

namespace App\Support\Analytics;

use App\Models\ModerationAudit;
use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class MonthlyReports
{
    public const SEARCH = ['locale', 'indexed_pages', 'impressions', 'clicks'];

    public const ADS = ['locale', 'ad_impressions', 'earnings', 'currency'];

    public const ADS_VIEWABILITY = [...self::ADS, 'ad_page_views', 'active_view_pct'];

    public static function recordResponse(string $locale, bool $withAd): void
    {
        DB::table('growth_months')->upsert([[
            'month' => now()->format('Y-m'), 'locale' => $locale,
            'measured_responses' => 1, 'ad_responses' => (int) $withAd,
        ]], ['month', 'locale'], [
            'measured_responses' => DB::raw('COALESCE(measured_responses, 0) + 1'),
            'ad_responses' => DB::raw('COALESCE(ad_responses, 0) + '.(int) $withAd),
        ]);
    }

    public function import(UploadedFile $file, string $month, int $actorId): void
    {
        $allowed = array_column(app(LocaleRegistry::class)->all(), 'code');
        $csv = preg_split('/\r\n|\n|\r/', rtrim($file->get(), "\r\n"));
        $columns = str_getcsv(Str::chopStart(array_shift($csv), "\xef\xbb\xbf"), escape: '');
        if (! in_array($columns, [self::SEARCH, self::ADS, self::ADS_VIEWABILITY], true) || ! $csv || count($csv) > count($allowed)) {
            throw ValidationException::withMessages(['report' => __('moderation.bulk_invalid')]);
        }
        $source = $columns === self::SEARCH ? 'search' : 'ads';
        $time = now();
        $rows = [];
        foreach ($csv as $position => $line) {
            $values = str_getcsv($line, escape: '');
            $row = count($values) === count($columns) ? array_combine($columns, $values) : [];
            $language = $row['locale'] ?? '';
            if (! in_array($language, $allowed, true) || isset($rows[$language]) || ! $this->valid($source, $row)) {
                throw ValidationException::withMessages(['report' => __('moderation.bulk_row_invalid', ['row' => $position + 1])]);
            }
            if ($source === 'search' && $row['indexed_pages'] === '') {
                $row['indexed_pages'] = null;
            }
            // Replacing a report must not combine new revenue with stale denominators.
            if ($source === 'ads') {
                foreach (['ad_page_views', 'active_view_pct'] as $key) {
                    $row[$key] = ($row[$key] ?? '') === '' ? null : $row[$key];
                }
            }
            $rows[$language] = $row + ['month' => $month, $source.'_updated_at' => $time];
        }

        DB::transaction(function () use ($rows, $source, $actorId, $month, $time): void {
            $update = array_diff(array_keys(reset($rows)), ['locale', 'month']);
            DB::table('growth_months')->upsert(array_values($rows), ['month', 'locale'], array_values($update));
            ModerationAudit::query()->create([
                'actor_user_id' => $actorId,
                'grant_snapshot' => ['role' => 'admin', 'locale' => '*'],
                'target_type' => 'site_setting', 'target_key' => 'growth_'.$source,
                'decision' => 'import_metrics', 'reason_code' => 'aggregate_import',
                'reason' => $month.' / '.count($rows),
                'previous_state' => 'metrics', 'new_state' => 'imported',
                'request_id' => (string) Str::uuid(), 'created_at' => $time,
            ]);
        }, (int) config('database.transaction_retries'));
    }

    private function valid(string $source, array $row): bool
    {
        $count = static fn (?string $value): bool => preg_match('/^[0-9]{1,15}$/D', (string) $value) === 1;
        if ($source === 'search') {
            return ($row['indexed_pages'] === '' || $count($row['indexed_pages']))
                && $count($row['impressions']) && $count($row['clicks']) && $row['clicks'] <= $row['impressions'];
        }

        $percent = $row['active_view_pct'] ?? '';

        return ($percent === '' || (preg_match('/^[0-9]{1,3}(\.[0-9]{1,2})?$/D', $percent) === 1 && (float) $percent <= 100))
            && (($row['ad_page_views'] ?? '') === '' || $count($row['ad_page_views']))
            && $count($row['ad_impressions'])
            && preg_match('/^-?[0-9]{1,12}(\.[0-9]{1,4})?$/D', (string) $row['earnings']) === 1
            && preg_match('/^[A-Z]{3}$/D', (string) $row['currency']) === 1;
    }
}
