<?php

namespace App\Console\Commands;

use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class BootstrapModeratorAdmin extends Command
{
    protected $signature = 'lavbe:moderator:bootstrap-admin {--reason=} {--confirm}';

    protected $description = 'Grant the first moderator admin role to a verified staff member.';

    public function handle(): int
    {
        if (! config('moderation.allow_bootstrap') || ! $this->option('confirm') || ! $this->input->isInteractive()) {
            $this->error('Interactive bootstrap requires LAVBE_ALLOW_ADMIN_BOOTSTRAP=true and --confirm.');

            return self::FAILURE;
        }

        $reason = trim((string) $this->option('reason'));
        $minimumReasonLength = (int) config('lavbe.limits.bootstrap_reason_min');
        $maximumReasonLength = (int) config('lavbe.limits.bootstrap_reason');
        if (mb_strlen($reason, 'UTF-8') < $minimumReasonLength || mb_strlen($reason, 'UTF-8') > $maximumReasonLength) {
            $this->error("Provide a reason between {$minimumReasonLength} and {$maximumReasonLength} characters.");

            return self::FAILURE;
        }

        $email = $this->secret('Staff email');
        $created = DB::transaction(function () use ($email, $reason): bool {
            // Serialize first-admin creation even if two operators select different candidates.
            User::query()->orderBy('id')->lockForUpdate()->first(['id']);
            $user = User::query()->staffCandidates()->lockForUpdate()->where('email', mb_strtolower(trim((string) $email)))->first();
            if (! $user) {
                $this->error('No verified staff candidate was found.');

                return false;
            }
            if (ModeratorGrant::query()->where('role', 'admin')->lockForUpdate()->first()) {
                $this->error('An admin grant already exists. Use an authenticated admin to change grants.');

                return false;
            }

            $grant = ModeratorGrant::query()->create([
                'user_id' => $user->id,
                'role' => 'admin',
                'locale' => '*',
                'is_active' => true,
                'reason' => $reason,
            ]);
            ModerationAudit::query()->create([
                'actor_user_id' => null,
                'grant_snapshot' => ['source' => 'one_time_authorized_cli_bootstrap', 'grant_id' => $grant->id],
                'target_type' => 'moderator_grant',
                'target_key' => (string) $user->id,
                'decision' => 'bootstrap_admin',
                'reason_code' => 'authorized_initial_provisioning',
                'reason' => mb_substr(strip_tags($reason), 0, (int) config('lavbe.limits.bootstrap_reason'), 'UTF-8'),
                'request_id' => (string) Str::uuid(),
                'created_at' => now(),
            ]);

            return true;
        }, (int) config('database.transaction_retries'));

        if (! $created) {
            return self::FAILURE;
        }

        $this->info('Initial admin grant created. Turn off LAVBE_ALLOW_ADMIN_BOOTSTRAP and configure MODERATOR_MFA_KEY before sign-in.');

        return self::SUCCESS;
    }
}
