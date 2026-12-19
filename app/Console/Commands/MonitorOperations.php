<?php

namespace App\Console\Commands;

use App\Support\Operations\Monitor;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Throwable;

final class MonitorOperations extends Command
{
    protected $signature = 'lavbe:monitor {--notify : Notify the configured operator on production}';

    protected $description = 'Check deadlines, failed jobs, backups and AI spend without revealing user data.';

    public function handle(Monitor $monitor): int
    {
        try {
            $signals = $monitor->signals();
        } catch (Throwable) {
            $signals = ['monitor_unavailable'];
        }
        $this->line(json_encode(['signals' => $signals], JSON_THROW_ON_ERROR));
        if ($signals && $this->option('notify')) {
            $recipient = config('operations.alert_to');
            if (! app()->isProduction() || config('app.debug') || ! filter_var($recipient, FILTER_VALIDATE_EMAIL)
                || config('mail.default') !== 'smtp') {
                $this->error('Alert delivery is disabled.');

                return self::INVALID;
            }

            try {
                // A new threshold can alert immediately even if another incident was already sent.
                foreach ($signals as $code) {
                    $budget = str_starts_with($code, 'ai_budget_');
                    $key = 'operations:alert:'.$code.($budget ? ':'.now(config('automation.production.timezone'))->format('Y-m') : '');
                    $ttl = $budget ? now()->addDays(32) : now()->addMinutes(config('operations.alert_repeat_minutes'));
                    if (! Cache::add($key, true, $ttl)) {
                        continue;
                    }
                    try {
                        Mail::raw('Lavbe / '.$code, fn ($mail) => $mail->to($recipient)->subject('Lavbe / '.$code));
                    } catch (Throwable $failure) {
                        Cache::forget($key);
                        throw $failure;
                    }
                }
            } catch (Throwable) {
                $this->error('Alert delivery failed.');

                return self::FAILURE;
            }
        }

        return $signals ? self::FAILURE : self::SUCCESS;
    }
}
