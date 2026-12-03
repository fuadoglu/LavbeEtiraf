<?php

namespace App\Models\Concerns;

use App\Models\User;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

trait HasStaffAssignee
{
    public function staffAssignee(): BelongsTo
    {
        return $this->belongsTo(User::class, 'staff_assignee_id');
    }
}
