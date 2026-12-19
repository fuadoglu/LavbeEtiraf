<?php

namespace App\Models;

use App\Support\Lavbe\LocaleRegistry;
use Database\Factories\UserFactory;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Contracts\Translation\HasLocalePreference;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

#[Fillable(['name', 'email', 'password', 'preferred_locale'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable implements HasLocalePreference, MustVerifyEmail
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable;

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'staff_enrolled_at' => 'immutable_datetime',
            'password' => 'hashed',
        ];
    }

    public function preferredLocale(): string
    {
        $registry = app(LocaleRegistry::class);

        return ($registry->bySegment((string) $this->preferred_locale) ?? $registry->fallback())['code'];
    }

    public function scopeStaffCandidates(Builder $query): Builder
    {
        return $query->whereNotNull('email_verified_at')->where(function (Builder $candidates): void {
            $candidates->whereNotNull('staff_enrolled_at')->orWhereHas('moderatorGrants');
        });
    }

    public function moderatorGrants(): HasMany
    {
        return $this->hasMany(ModeratorGrant::class);
    }

    public function moderatorMfa(): HasOne
    {
        return $this->hasOne(ModeratorMfa::class);
    }

    public function ownedConfessions(): BelongsToMany
    {
        return $this->belongsToMany(Confession::class, 'confession_ownerships', 'user_id', 'confession_id');
    }
}
