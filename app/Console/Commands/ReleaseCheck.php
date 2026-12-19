<?php

namespace App\Console\Commands;

use App\Support\Operations\ReleaseChecks;
use Illuminate\Console\Command;
use Throwable;

final class ReleaseCheck extends Command
{
    protected $signature = 'lavbe:release-check';

    protected $description = 'Validate local release prerequisites without publishing or contacting a provider.';

    public function handle(): int
    {
        try {
            $checks = ReleaseChecks::checks();
        } catch (Throwable) {
            $this->error('Release checks unavailable.');

            return self::FAILURE;
        }
        $this->line(json_encode($checks, JSON_THROW_ON_ERROR));

        return in_array(false, $checks, true) ? self::FAILURE : self::SUCCESS;
    }
}
