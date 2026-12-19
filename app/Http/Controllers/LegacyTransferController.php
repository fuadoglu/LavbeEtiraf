<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Support\Accounts\LegacyTransfer;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Security\GuestSession;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Timebox;
use Illuminate\View\View;

final class LegacyTransferController extends Controller
{
    private const SESSION = 'legacy_transfer';

    public function index(Request $request): View
    {
        abort_if($request->user(), 404);
        $owner = $this->owner($request);
        if (! $owner) {
            abort_unless(LegacyTransfer::available(), 404);

            return view('transition.transfer', ['step' => 'verify']);
        }

        $size = (int) config('lavbe.pagination.account');
        $stories = LegacyTransfer::items($owner, 'confession')->with(['revisions' => fn ($q) => $q->latest('revision')->limit(1)])
            ->latest('id')->paginate($size, ['*'], 'confessions_page');
        $comments = LegacyTransfer::items($owner, 'comment')->with('confession:id,locale')->latest('id')->paginate($size, ['*'], 'comments_page');

        return view('transition.transfer', ['step' => 'select', 'stories' => $stories, 'comments' => $comments]);
    }

    public function verify(Request $request): RedirectResponse
    {
        abort_if($request->user(), 404);
        $request->session()->forget(self::SESSION);
        $data = $request->validate([
            'email' => ['required', 'email:rfc', 'max:'.config('lavbe.limits.account_email')],
            'password' => ['required', 'string', 'max:'.config('lavbe.limits.account_password')],
        ]);

        $owner = (new Timebox)->call(function () use ($data): ?User {
            $user = LegacyTransfer::owners()->where('email', mb_strtolower(trim($data['email'])))->first();

            return $user && Hash::check($data['password'], $user->getAuthPassword()) ? $user : null;
        }, config('auth.timebox_duration', 200000));
        if (! $owner) {
            return redirect()->route('legacy.start')->withErrors(['email' => __('transition.invalid')]);
        }

        // No Auth login. This proof only allows an explicit, per-item transfer.
        DB::transaction(fn () => GuestSession::rotate($request));
        $request->session()->put(self::SESSION, [
            'owner' => $owner->id,
            'fingerprint' => LegacyTransfer::fingerprint($owner),
            'expires' => now()->addMinutes((int) config('lavbe.legacy_transfer_minutes'))->timestamp,
        ]);

        return redirect()->route('legacy.start');
    }

    public function select(Request $request, LocaleRegistry $locales): View
    {
        $owner = $this->owner($request);
        abort_unless($owner, 404);
        $data = $request->validate(['kind' => ['required', 'in:confession,comment'], 'item' => ['required', 'uuid']]);
        $kind = $data['kind'];
        $item = LegacyTransfer::items($owner, $kind)->where('public_id', $data['item'])->firstOrFail();
        $code = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $request->session()->put(self::SESSION.'.selected', [
            'kind' => $kind, 'id' => $item->public_id,
            'code' => hash_hmac('sha256', $code, (string) config('app.key')),
        ]);
        $link = $kind === 'comment'
            ? route('participation.comment.recovery.form', ['locale' => $locales->urlSegment($item->confession->locale), 'commentPublicId' => $item->public_id])
            : route('confessions.recovery.form', ['locale' => $locales->urlSegment($item->locale), 'publicId' => $item->public_id]);

        return view('transition.transfer', ['step' => 'confirm', 'code' => $code, 'link' => $link]);
    }

    public function confirm(Request $request, LegacyTransfer $transfer): RedirectResponse
    {
        $owner = $this->owner($request);
        $selection = $request->session()->get(self::SESSION.'.selected');
        abort_unless($owner && $selection, 404);
        $code = $request->input('recovery_code');
        if (! is_string($code) || ! hash_equals($selection['code'], hash_hmac('sha256', $code, (string) config('app.key')))) {
            return redirect()->route('legacy.start')->withErrors(['recovery_code' => __('transition.invalid')]);
        }

        $transfer->release($owner, $selection['kind'], $selection['id'], $selection['code'], $request->session()->getId());
        $request->session()->forget(self::SESSION.'.selected');
        $next = $this->owner($request) ? 'legacy.start' : 'my.index';

        return redirect()->route($next)->with('status', __('guest.write_recovery_success'));
    }

    public function exit(Request $request): RedirectResponse
    {
        $request->session()->forget(self::SESSION);

        return redirect()->route('my.index');
    }

    private function owner(Request $request): ?User
    {
        $proof = $request->session()->get(self::SESSION);
        if (! $request->user() && ($proof['expires'] ?? 0) > now()->timestamp) {
            $owner = LegacyTransfer::owners()->find($proof['owner']);
            if ($owner && hash_equals($proof['fingerprint'], LegacyTransfer::fingerprint($owner))) {
                return $owner;
            }
        }

        $request->session()->forget(self::SESSION);

        return null;
    }
}
