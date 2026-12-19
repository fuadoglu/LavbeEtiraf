<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Support\Accounts\LegacyTransfer;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

final class ReaderTransitionStatus extends Command
{
    protected $signature = 'lavbe:readers:status';

    protected $description = 'Count former reader accounts and outstanding transfers without identifying anyone.';

    public function handle(): int
    {
        $readers = User::query()->whereNull('staff_enrolled_at')->whereDoesntHave('moderatorGrants');
        $ids = (clone $readers)->select('id');
        $counts = [
            'active_staff' => User::query()->whereHas('moderatorGrants', fn ($grants) => $grants
                ->where('is_active', true)->whereNull('revoked_at'))->count(),
            'former_readers' => $readers->count(),
            'transfer_owners' => LegacyTransfer::owners()->count(),
            'linked_confessions' => DB::table('confession_ownerships')->whereIn('user_id', $ids)->count(),
            'linked_comments' => DB::table('comment_ownerships')->whereIn('user_id', $ids)->count(),
            'pending_reports' => DB::table('report_groups')->where('status', 'pending')->count(),
            'pending_appeals' => DB::table('moderation_appeals')->where('status', 'pending')->count(),
            'retired_email_backlog' => DB::table('user_notifications')->whereNull('email_sent_at')->whereNull('email_skipped_at')->count(),
        ];
        $this->line(json_encode($counts, JSON_THROW_ON_ERROR));

        return self::SUCCESS;
    }
}
