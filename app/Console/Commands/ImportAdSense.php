<?php

namespace App\Console\Commands;

use App\Support\Analytics\AdSenseReport;
use App\Support\Analytics\JobStatus;
use Illuminate\Console\Command;
use Throwable;

final class ImportAdSense extends Command
{
    protected $signature = 'lavbe:adsense-report';

    protected $description = 'Import estimated USD revenue from AdSense URL channels for the last complete Google month.';

    public function handle(AdSenseReport $report): int
    {
        // A dedicated CLI environment supplies a short-lived, read-only OAuth token.
        $token = getenv('LAVBE_ADSENSE_READ_TOKEN');
        if (! is_string($token) || ! preg_match('/^[!-~]{1,4096}$/D', $token) || ! $report->channels()) {
            $this->warn('Check the reporting environment, account, channel mapping and CLI credential.');

            return self::INVALID;
        }
        try {
            $month = $report->import($token);
        } catch (Throwable) {
            JobStatus::record('adsense', false);
            $this->error('AdSense report unavailable or incomplete. Previous results preserved.');

            return self::FAILURE;
        }
        $this->info('Imported AdSense estimates for '.$month.'.');

        return self::SUCCESS;
    }
}
