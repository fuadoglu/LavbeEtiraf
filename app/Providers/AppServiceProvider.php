<?php

namespace App\Providers;

use App\Support\Http\ResponseHeaders;
use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Auth\Notifications\VerifyEmail;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Facades\View;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->singleton(LocaleRegistry::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        RateLimiter::for('reader-search', function (Request $request) {
            if (! $request->isMethod('POST')) {
                return Limit::none();
            }

            return Limit::perMinute(max(1, (int) config('lavbe.rate_limits.routes.reader_search.attempts')))
                ->by((string) $request->ip())
                ->response(fn (Request $request, array $headers) => abort(429, '', $headers + [
                    'Cache-Control' => ResponseHeaders::CACHE_PRIVATE_NO_STORE,
                    'X-Robots-Tag' => ResponseHeaders::ROBOTS_PRIVATE,
                    'Referrer-Policy' => ResponseHeaders::REFERRER_NO_REFERRER,
                ]));
        });

        VerifyEmail::createUrlUsing(fn ($user): string => URL::temporarySignedRoute(
            'verification.verify', now()->addMinutes((int) config('auth.verification.expire')),
            ['locale' => app(LocaleRegistry::class)->urlSegment($user->preferredLocale()), 'id' => $user->getKey(), 'hash' => sha1($user->getEmailForVerification())],
        ));
        ResetPassword::createUrlUsing(fn ($user, string $token): string => URL::route('password.reset', [
            'locale' => app(LocaleRegistry::class)->urlSegment($user->preferredLocale()), 'token' => $token, 'email' => $user->getEmailForPasswordReset(),
        ]));
        View::composer(['errors::*', 'components.site-header', 'components.site-navigation'], function ($view): void {
            $registry = app(LocaleRegistry::class);
            $segment = request()->route('locale') ?? request()->segment(1);
            $locale = $registry->bySegment((string) $segment) ?? $registry->fallback();
            if (str_starts_with($view->name(), 'errors::')) {
                app()->setLocale($locale['code']);
            }
            $view->with('lavbeLocale', $locale);
        });
    }
}
