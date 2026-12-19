<?php

namespace App\Models;

use App\Models\Concerns\HasStaffAssignee;
use App\Support\Lavbe\ConfessionSearch;
use App\Support\Lavbe\SubtopicIndex;
use Database\Factories\ConfessionFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Confession extends Model
{
    use HasFactory;
    use HasStaffAssignee;

    protected static function booted(): void
    {
        static::saved(ConfessionSearch::update(...));
        static::saved(static function (self $story): void {
            if (($story->status === 'public' || $story->getRawOriginal('status') === 'public')
                && $story->isDirty(['status', 'published_at', 'public_revision_id', 'origin', 'locale', 'category_key', 'deleted_at'])) {
                app(SubtopicIndex::class)->refresh($story->id, restoring: $story->getRawOriginal('status') === 'hidden');
            }
        });
    }

    protected static function newFactory(): ConfessionFactory
    {
        return ConfessionFactory::new();
    }

    protected $fillable = [
        'origin', 'first_published_at',
        'locale', 'category_key', 'status', 'title', 'body', 'excerpt', 'published_at', 'public_updated_at',
        'public_id', 'author_alias', 'response_expectation', 'submission_key_hash', 'payload_fingerprint',
        'age_confirmed_at', 'public_revision_id', 'lock_version', 'visibility_version', 'ever_public', 'deleted_at', 'republish_requested_at',
        'reviews_open', 'support_count', 'unique_read_count',
    ];

    protected function casts(): array
    {
        return [
            'first_published_at' => 'immutable_datetime',
            'published_at' => 'immutable_datetime',
            'public_updated_at' => 'immutable_datetime',
            'age_confirmed_at' => 'immutable_datetime',
            'deleted_at' => 'immutable_datetime',
            'republish_requested_at' => 'immutable_datetime',
            'ever_public' => 'boolean',
            'lock_version' => 'integer',
            'visibility_version' => 'integer',
            'reviews_open' => 'boolean',
            'support_count' => 'integer',
            'unique_read_count' => 'integer',
        ];
    }

    /** @param Builder<Confession> $query */
    public function scopePublic(Builder $query): Builder
    {
        return $query->published()->whereHas('publicRevision', function (Builder $revision): void {
            $revision->whereColumn('confession_revisions.confession_id', 'confessions.id')
                ->where('confession_revisions.status', 'approved');
        });
    }

    /** @param Builder<Confession> $query */
    public function scopePublished(Builder $query): Builder
    {
        return $query->where('confessions.status', 'public')
            ->whereNull('confessions.deleted_at')
            ->where('confessions.published_at', '<=', now())
            ->whereNotNull('confessions.public_revision_id');
    }

    public function canReviewRevision(ConfessionRevision $revision): bool
    {
        return $revision->status === 'pending'
            && (in_array($this->status, ['unpublished', 'public'], true)
                || ($this->status === 'withdrawn' && $this->republish_requested_at !== null));
    }

    public function canSubmitRevision(ConfessionRevision $latest): bool
    {
        return $this->status === 'public'
            || ($this->status === 'unpublished' && in_array($latest->status, ['pending', 'changes_requested'], true))
            || ($this->status === 'withdrawn' && $this->republish_requested_at && $latest->status === 'changes_requested');
    }

    public function revisions(): HasMany
    {
        return $this->hasMany(ConfessionRevision::class);
    }

    public function ownership(): HasOne
    {
        return $this->hasOne(ConfessionOwnership::class);
    }

    public function publicRevision(): BelongsTo
    {
        return $this->belongsTo(ConfessionRevision::class, 'public_revision_id');
    }

    public function comments(): HasMany
    {
        return $this->hasMany(ConfessionComment::class);
    }

    /** @param Builder<Confession> $query */
    public function scopeWithPublicActivity(Builder $query): Builder
    {
        return $query
            ->withCount(['comments as public_comment_count' => fn ($comments) => $comments->publicApproved()->where('origin', '!=', 'ai')->whereNull('parent_comment_id')])
            ->withCount(['continuations as public_continuation_count' => fn ($continuations) => $continuations
                ->where('status', 'public')->whereNotNull('public_revision_id')
                ->whereHas('publicRevision', fn ($revision) => $revision->where('status', 'approved')
                    ->whereColumn('confession_continuation_revisions.continuation_id', 'confession_continuations.id'))]);
    }

    public function continuations(): HasMany
    {
        return $this->hasMany(ConfessionContinuation::class);
    }

    public function supportReactions(): HasMany
    {
        return $this->hasMany(ConfessionSupportReaction::class);
    }
}
