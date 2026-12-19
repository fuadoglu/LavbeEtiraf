<?php

namespace App\Models;

use App\Support\Lavbe\SubtopicIndex;
use App\Support\Lavbe\Subtopics;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use LogicException;

class ConfessionRevision extends Model
{
    protected $fillable = ['confession_id', 'revision', 'title', 'author_display_name', 'body', 'category_key', 'subtopic_key', 'response_expectation', 'status'];

    protected static function booted(): void
    {
        static::creating(function (self $revision): void {
            if ($revision->subtopic_key !== null && ! in_array($revision->subtopic_key, app(Subtopics::class)->keys((string) $revision->category_key), true)) {
                throw new LogicException('The revision subtopic does not belong to its category.');
            }
        });
        static::updating(function (self $revision): void {
            foreach (['confession_id', 'revision', 'title', 'author_display_name', 'body', 'category_key', 'subtopic_key', 'response_expectation'] as $field) {
                if ($revision->isDirty($field)) {
                    throw new LogicException('Confession revision content is immutable.');
                }
            }
        });
        static::updated(static function (self $revision): void {
            if ($revision->wasChanged('status') && $revision->confession()->where('public_revision_id', $revision->id)->exists()) {
                app(SubtopicIndex::class)->refresh($revision->confession_id);
            }
        });
    }

    public function confession(): BelongsTo
    {
        return $this->belongsTo(Confession::class);
    }
}
