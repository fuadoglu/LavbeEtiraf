<?php

namespace App\Http\Controllers;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\UserNotification;
use App\Support\Accounts\AccountOwnershipService;
use App\Support\Http\ResponseHeaders;
use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\View\View;
use Symfony\Component\HttpFoundation\Response;

class AccountController extends Controller
{
    private const LISTS = ['confessions', 'comments', 'follows', 'notifications'];

    public static function homeSection(array $query): ?string
    {
        if (array_key_exists('section', $query)) {
            $section = $query['section'];

            return in_array($section, [...self::LISTS, 'preferences'], true) ? $section : null;
        }

        // Older links put the active list's page parameter last.
        foreach (array_reverse(array_keys($query)) as $parameter) {
            $list = substr((string) $parameter, 0, -5);
            if ($parameter === $list.'_page' && in_array($list, self::LISTS, true)) {
                return $list;
            }
        }

        return 'confessions';
    }

    public function home(Request $request, string $locale): Response|View
    {
        $section = self::homeSection($request->query());
        abort_if($section === null, 404);
        $user = $request->user();
        $query = match ($section) {
            'confessions' => $user->ownedConfessions()
                ->with(['revisions' => fn ($revisions) => $revisions->orderByDesc('revision')->limit(1)])
                ->orderByDesc('confessions.updated_at')->orderByDesc('confessions.id'),
            'comments' => ConfessionComment::query()
                ->with(['confession:id,locale', 'revisions' => fn ($revisions) => $revisions->orderByDesc('revision')->limit(1)])
                ->whereHas('ownership', fn ($ownership) => $ownership->where('user_id', $user->id))
                ->orderByDesc('updated_at')->orderByDesc('id'),
            'follows' => $user->followedConfessions()->public()->with('publicRevision')
                ->orderByPivot('created_at', 'desc')->orderByDesc('confessions.id'),
            'notifications' => $user->accountNotifications()->where('in_app', true)->orderByDesc('created_at')->orderByDesc('id'),
            'preferences' => null,
        };
        $items = $query?->paginate((int) config('lavbe.pagination.account'), ['*'], $section.'_page')->appends('section', $section);
        abort_if($items && $items->currentPage() > $items->lastPage(), 404);
        $unreadCount = $user->accountNotifications()->where('in_app', true)->whereNull('read_at')->count();

        return response()->view('account.home', compact('user', 'section', 'items', 'unreadCount'))
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_PRIVATE)
            ->header('Referrer-Policy', ResponseHeaders::REFERRER_NO_REFERRER);
    }

    public function preferences(Request $request, string $locale): RedirectResponse
    {
        $data = Validator::make($request->all(), [
            'in_app_notifications' => ['required', 'boolean'], 'email_notifications' => ['required', 'boolean'],
        ])->validate();
        $request->user()->forceFill([
            'in_app_notifications' => (bool) $data['in_app_notifications'],
            'email_notifications' => (bool) $data['email_notifications'],
        ])->save();

        return redirect()->route('account.home', ['locale' => $locale, 'section' => 'preferences'])
            ->with('status', __('account.preferences_saved'));
    }

    public function follow(Request $request, string $locale, string $publicId): RedirectResponse
    {
        $confession = Confession::query()->public()->where('locale', app(LocaleRegistry::class)->contentCode($locale))->where('public_id', $publicId)->firstOrFail();
        DB::table('confession_follows')->insertOrIgnore([
            'user_id' => $request->user()->id, 'confession_id' => $confession->id, 'created_at' => now(),
        ]);

        return back()->with('status', __('account.follow_saved'));
    }

    public function unfollow(Request $request, string $locale, string $publicId): RedirectResponse
    {
        $confessionId = $request->user()->followedConfessions()->where('public_id', $publicId)->value('confessions.id');
        if ($confessionId !== null) {
            $request->user()->followedConfessions()->detach($confessionId);
        }

        $page = (int) $request->query('follows_page', 1);
        if ($page > 1) {
            $remaining = $request->user()->followedConfessions()->public()->count();
            $lastPage = max(1, (int) ceil($remaining / (int) config('lavbe.pagination.account')));
            $page = min($page, $lastPage);
        }

        return $this->sectionRedirect($locale, 'follows', $page)->with('status', __('account.follow_removed'));
    }

    public function claimConfession(Request $request, string $locale, string $publicId, AccountOwnershipService $ownership): Response
    {
        $ownership->claimConfession($request, $request->user(), $publicId);

        return redirect()->route('account.home', ['locale' => $locale])->with('status', __('account.claim_complete'))
            ->withCookie(cookie()->forget('lavbe_owner_'.$publicId));
    }

    public function claimComment(Request $request, string $locale, string $publicId, AccountOwnershipService $ownership): Response
    {
        $ownership->claimComment($request, $request->user(), $publicId);

        return redirect()->route('account.home', ['locale' => $locale])->with('status', __('account.claim_complete'))
            ->withCookie(cookie()->forget('lavbe_comment_'.$publicId));
    }

    public function readNotification(Request $request, string $locale, int $notificationId): RedirectResponse
    {
        UserNotification::query()->where('user_id', $request->user()->id)->where('in_app', true)
            ->whereKey($notificationId)->whereNull('read_at')->update(['read_at' => now()]);

        return $this->sectionRedirect($locale, 'notifications', (int) $request->query('notifications_page', 1));
    }

    private function sectionRedirect(string $locale, string $section, int $page): RedirectResponse
    {
        $parameters = ['locale' => $locale, 'section' => $section];
        if ($page > 1) {
            $parameters[$section.'_page'] = $page;
        }

        return redirect()->route('account.home', $parameters);
    }
}
