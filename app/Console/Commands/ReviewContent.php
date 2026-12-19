<?php

namespace App\Console\Commands;

use App\Support\Automation\Review\ReviewRunner;
use Illuminate\Console\Command;

final class ReviewContent extends Command
{
    protected $signature = 'lavbe:review';

    protected $description = 'Assess a bounded batch of eligible new submissions under the configured review policy';

    public function handle(ReviewRunner $runner): int
    {
        $this->info('Review tasks: '.$runner->run());

        return self::SUCCESS;
    }
}
