<?php

namespace App\Console\Commands;

use App\Support\Automation\Production\Studio;
use Illuminate\Console\Command;

final class ProduceContent extends Command
{
    protected $signature = 'lavbe:produce {--limit= : Optional lower cap on this batch}';

    protected $description = 'Prepare bounded fictional drafts for today’s unmet targets';

    public function handle(Studio $studio): int
    {
        $limit = $this->option('limit');
        if ($limit !== null && ! ctype_digit((string) $limit)) {
            return self::INVALID;
        }
        $result = $studio->run($limit !== null ? (int) $limit : null);
        $this->line(json_encode($result, JSON_THROW_ON_ERROR));

        return $result['errors'] === 0 ? self::SUCCESS : self::FAILURE;
    }
}
