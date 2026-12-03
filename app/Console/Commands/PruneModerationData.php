<?php

namespace App\Console\Commands;

use App\Support\Moderation\ModerationRetention;
use Illuminate\Console\Command;

final class PruneModerationData extends Command
{
    protected $signature = 'lavbe:prune-moderation-data {--apply : Apply the configured retention periods}';

    protected $description = 'Count or redact expired moderation payloads without exposing their contents.';

    public function handle(ModerationRetention $retention): int
    {
        $apply = (bool) $this->option('apply');
        $results = $retention->run($apply);
        if ($results === []) {
            $this->info('No moderation retention periods are configured.');
        }
        foreach ($results as $target => $count) {
            $this->line($target.': '.$count.($apply ? ' processed' : ' eligible in this batch'));
        }

        return self::SUCCESS;
    }
}
