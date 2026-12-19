<?php

namespace App\Support\Analytics;

use App\Models\SiteIntegrationSetting;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Operations\ReleaseChecks;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use UnexpectedValueException;

final class AdSenseReport
{
    private const HEADERS = [
        'COUNTRY_CODE' => 'DIMENSION',
        'URL_CHANNEL_ID' => 'DIMENSION',
        'IMPRESSIONS' => 'METRIC_TALLY',
        'ESTIMATED_EARNINGS' => 'METRIC_CURRENCY',
    ];

    public function __construct(private readonly LocaleRegistry $locales) {}

    public function channels(): array
    {
        $account = config('adsense.account');
        $mapping = config('adsense.channels');
        if (! app()->isProduction() || config('app.debug') || config('adsense.enabled') !== true
            || ! is_string($account) || ! preg_match('/^pub-[0-9]{16}$/D', $account)
            || ! is_string($mapping) || ReleaseChecks::hasDemo()
            || SiteIntegrationSetting::current()->adsense_client_id !== 'ca-'.$account) {
            return [];
        }
        $languages = array_column($this->locales->all(), 'code');
        $channels = [];
        foreach (explode(',', $mapping) as $entry) {
            [$code, $channel] = array_pad(explode('=', trim($entry), 2), 2, '');
            if (! in_array($code, $languages, true) || ! preg_match('/^[A-Za-z0-9:_-]{1,96}$/D', $channel)
                || isset($channels[$channel]) || in_array($code, $channels, true)) {
                return [];
            }
            $channels[$channel] = $code;
        }

        return $channels;
    }

    public function import(#[\SensitiveParameter] string $token): string
    {
        $channels = $this->channels();
        if (! $channels || ! app()->runningInConsole()) {
            throw new UnexpectedValueException;
        }
        $month = now('America/Los_Angeles')->startOfMonth()->subMonth();
        $start = $this->date($month);
        $end = $this->date($month->copy()->endOfMonth());
        $account = config('adsense.account');
        $query = [
            'dateRange' => 'CUSTOM', 'reportingTimeZone' => 'GOOGLE_TIME_ZONE',
            'currencyCode' => 'USD', 'limit' => config('adsense.limit'),
            'filters' => implode(',', array_map(fn ($id) => 'URL_CHANNEL_ID=='.$id, array_keys($channels))),
        ];
        foreach (['startDate' => $start, 'endDate' => $end] as $name => $date) {
            foreach ($date as $part => $value) {
                $query[$name.'.'.$part] = $value;
            }
        }
        // Google takes repeated query keys, without PHP array brackets.
        $url = 'https://adsense.googleapis.com/v2/accounts/'.$account.'/reports:generate?'
            .http_build_query($query, '', '&', PHP_QUERY_RFC3986)
            .'&dimensions=COUNTRY_CODE&dimensions=URL_CHANNEL_ID&metrics=IMPRESSIONS&metrics=ESTIMATED_EARNINGS';
        $response = Http::withoutRedirecting()->acceptJson()->withToken($token)
            ->connectTimeout(4)->timeout(15)->get($url);
        if (! $response->ok() || strlen($response->body()) > 4 * 1024 * 1024) {
            throw new UnexpectedValueException;
        }
        $period = $month->format('Y-m');
        $rows = $this->validate($response->json(), $start, $end, $channels, $period);
        DB::transaction(function () use ($account, $period, $rows): void {
            $settings = SiteIntegrationSetting::query()->lockForUpdate()->findOrFail(1);
            if ($settings->adsense_client_id !== 'ca-'.$account || ReleaseChecks::hasDemo()) {
                throw new UnexpectedValueException;
            }
            DB::table('adsense_regions')->where('month', $period)->delete();
            foreach (array_chunk($rows, 100) as $chunk) {
                DB::table('adsense_regions')->insert($chunk);
            }
            JobStatus::record('adsense', true);
        });

        return $period;
    }

    private function date(Carbon $day): array
    {
        return ['year' => $day->year, 'month' => $day->month, 'day' => $day->day];
    }

    private function validate(array $data, array $start, array $end, array $channels, string $period): array
    {
        $headers = $data['headers'] ?? null;
        $rows = $data['rows'] ?? null;
        if ((array_key_exists('warnings', $data) && $data['warnings'] !== [])
            || ! is_array($rows) || ! array_is_list($rows) || ! $rows || count($rows) > config('adsense.limit')
            || ($data['totalMatchedRows'] ?? null) !== (string) count($rows)
            || ! is_array($headers) || ! array_is_list($headers) || count($headers) !== count(self::HEADERS)
            || ($headers[3]['currencyCode'] ?? null) !== 'USD') {
            throw new UnexpectedValueException;
        }
        foreach ($headers as $i => $header) {
            $key = array_keys(self::HEADERS)[$i];
            if (($header['name'] ?? null) !== $key || ($header['type'] ?? null) !== self::HEADERS[$key]) {
                throw new UnexpectedValueException;
            }
        }
        foreach (['startDate' => $start, 'endDate' => $end] as $name => $date) {
            foreach ($date as $part => $value) {
                if (($data[$name][$part] ?? null) !== $value) {
                    throw new UnexpectedValueException;
                }
            }
        }
        $result = [];
        $fetched = now();
        foreach ($rows as $row) {
            $cells = $row['cells'] ?? null;
            if (! is_array($cells) || ! array_is_list($cells) || count($cells) !== count(self::HEADERS)
                || count(array_filter(array_column($cells, 'value'), 'is_string')) !== count(self::HEADERS)) {
                throw new UnexpectedValueException;
            }
            [$region, $channel, $impressions, $amount] = array_column($cells, 'value');
            if (! preg_match('/^[A-Z]{2}$/D', $region) || ! isset($channels[$channel])
                || isset($result[$region.'-'.$channel]) || ! preg_match('/^[0-9]{1,12}$/D', $impressions)
                || ! preg_match('/^(-?)([0-9]{1,9})(?:\.([0-9]{1,6}))?$/D', $amount, $parts)) {
                throw new UnexpectedValueException;
            }
            $micros = (int) $parts[2] * 1000000 + (int) str_pad($parts[3] ?? '', 6, '0');
            $result[$region.'-'.$channel] = [
                'month' => $period, 'locale' => $channels[$channel], 'region' => $region, 'fetched_at' => $fetched,
                'impressions' => (int) $impressions, 'usd_micros' => $parts[1] === '-' ? -$micros : $micros,
            ];
        }

        return array_values($result);
    }

    public static function summary(string $month, ?string $language, ?string $country): array
    {
        $page = request()->query('adsense_page', '1');
        $page = is_string($page) && preg_match('/^[1-9][0-9]{0,3}$/D', $page) ? (int) $page : 1;
        $query = DB::table('adsense_regions')->where('month', $month)
            ->when($country, fn ($q) => $q->where('region', config('adsense.regions.'.$country, '')))
            ->when($language, fn ($q) => $q->where('locale', $language));
        $total = (clone $query)->selectRaw('SUM(usd_micros) AS micros, SUM(impressions) AS impressions, MAX(fetched_at) AS fetched')->first();
        $rows = $query->orderByDesc('usd_micros')->orderBy('region')->orderBy('locale')
            ->paginate((int) config('lavbe.pagination.moderation'), ['*'], 'adsense_page', $page)
            ->appends(array_filter(compact('month', 'language', 'country')));

        return compact('total', 'rows');
    }
}
