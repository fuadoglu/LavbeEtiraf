<?php

namespace App\Console\Commands;

use App\Support\Lavbe\LocaleRegistry;
use App\Support\Moderation\StaffInvitation;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Validator;

final class InviteStaff extends Command
{
    protected $signature = 'lavbe:staff:invite {--locale=} {--reset}';

    protected $description = 'Email a one-use invitation or an active staff password reset. Grants are separate.';

    public function handle(LocaleRegistry $locales, StaffInvitation $invitation): int
    {
        $locale = $locales->bySegment((string) ($this->option('locale') ?: $locales->fallback()['segment']));
        if (! $locale || ! $this->input->isInteractive()) {
            $this->error('Choose an enabled locale and use an interactive terminal.');

            return self::FAILURE;
        }
        app()->setLocale($locale['code']);
        $reset = (bool) $this->option('reset');
        $email = mb_strtolower(trim((string) $this->secret('Staff email')));
        $name = $reset ? '' : trim((string) $this->ask('Staff display name'));
        if (Validator::make(compact('name', 'email'), [
            'email' => ['required', 'email:rfc', 'max:'.config('lavbe.limits.account_email')],
            'name' => [$reset ? 'nullable' : 'required', 'string', 'max:'.config('lavbe.limits.account_name')],
        ])->fails() || ! $invitation->send($email, $name, $locale['segment'], $reset)) {
            $this->error('Unable to issue a code. Check the input, account status and delivery mailer.');

            return self::FAILURE;
        }

        $this->info($reset ? 'Recovery email sent. MFA is unchanged.' : 'Invitation sent. Assign grants only after verification.');

        return self::SUCCESS;
    }
}
