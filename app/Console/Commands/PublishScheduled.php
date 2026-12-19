<?php

namespace App\Console\Commands;

use App\Support\Moderation\EditorialCalendar;
use App\Support\Operations\ReleaseChecks;
use Illuminate\Console\Command;

class PublishScheduled extends Command
{
    protected $signature = 'lavbe:publish-scheduled';

    protected $description = 'Publish a bounded batch of due staff submissions';

    public function handle(EditorialCalendar $calendar): int
    {
        if (! app()->environment('testing') && (! app()->isProduction() || config('app.debug') || ReleaseChecks::hasDemo())) {
            return self::FAILURE;
        }

        return $calendar->run() ? self::SUCCESS : self::FAILURE;
    }
}
