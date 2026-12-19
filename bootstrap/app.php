<?php

use App\Http\Controllers\ReadinessController;
use App\Http\Middleware\IsolateEnvironment;
use App\Http\Middleware\RetireReaderSession;
use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Route;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        then: function (): void {
            Route::get('/ready', ReadinessController::class)->name('ready');
        },
    )
    ->withCommands()
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->prepend(IsolateEnvironment::class);
        $middleware->authenticateSessions();
        $middleware->web(append: [RetireReaderSession::class]);
        $middleware->redirectGuestsTo(fn (Request $request) => route('moderation.login', ['locale' => $request->route('locale') ?? app(LocaleRegistry::class)->fallback()['segment']]));
        $middleware->redirectUsersTo(fn (Request $request) => route('my.index', ['locale' => $request->route('locale') ?? app(LocaleRegistry::class)->fallback()['segment']]));
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->report(function (QueryException $exception): void {
            $state = (string) ($exception->errorInfo[0] ?? '');
            Log::error('A database operation failed.', [
                'sqlstate' => preg_match('/^[A-Z0-9]{5}$/D', $state) === 1 ? $state : null,
            ]);
        })->stop();
        $exceptions->dontFlash(['confirmation_code', 'recovery_code']);
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
    })->create();
