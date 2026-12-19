<?php

namespace App\Console\Commands;

use App\Models\Confession;
use App\Support\Lavbe\SubtopicIndex;
use Illuminate\Console\Command;
use Throwable;

final class ReindexSubtopics extends Command
{
    protected $signature = 'lavbe:subtopics {--apply : Refresh current public assignments and remove stale ones}
        {--batch=100 : Number of candidate IDs per query, between 1 and 500}';

    protected $description = 'Rebuild local subtopic assignments without changing stories or contacting a provider.';

    public function handle(SubtopicIndex $index): int
    {
        $batch = filter_var($this->option('batch'), FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 500]]);
        if (! $batch) {
            $this->error('Invalid batch size.');

            return self::INVALID;
        }

        $checked = 0;
        try {
            $last = Confession::query()->max('id') ?? 0;
            $candidates = Confession::query()->select('id')->where('id', '<=', $last)
                ->where(fn ($query) => $query->where(fn ($q) => $q->public()->where('origin', '!=', 'ai'))
                    ->orWhereExists(fn ($q) => $q->selectRaw('1')->from('confession_subtopics')
                        ->whereColumn('confession_id', 'confessions.id')));
            if (! $this->option('apply')) {
                $this->info('Dry run. Candidates: '.$candidates->count());

                return self::SUCCESS;
            }

            foreach ($candidates->lazyById($batch) as $candidate) {
                $index->refresh($candidate->id);
                $checked++;
            }
        } catch (Throwable) {
            $this->error('Indexing interrupted. Run again after checking the migration and language files.');

            return self::FAILURE;
        }

        $this->info('Checked: '.$checked);

        return self::SUCCESS;
    }
}
