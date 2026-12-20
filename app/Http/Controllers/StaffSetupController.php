<?php

namespace App\Http\Controllers;

use App\Support\Moderation\StaffInvitation;
use App\Support\Security\NewPassword;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;
use Illuminate\View\View;

final class StaffSetupController extends Controller
{
    public function form(): View
    {
        return view('moderation.setup');
    }

    public function store(Request $request, StaffInvitation $invitation): RedirectResponse
    {
        $validator = Validator::make($request->all(), [
            'email' => ['required', 'email:rfc', 'max:'.config('lavbe.limits.account_email')],
            'confirmation_code' => ['required', 'string', 'max:'.config('lavbe.limits.recovery_code')],
            'password' => NewPassword::rules(),
        ], ['password.not_regex' => __('validation.regex')]);

        if ($validator->fails()) {
            throw (new ValidationException($validator))->redirectTo(route('moderation.setup'));
        }
        $data = $validator->validated();
        if (! $invitation->accept(mb_strtolower(trim($data['email'])), $data['confirmation_code'], $data['password'])) {
            return redirect()->route('moderation.setup')->withErrors(['confirmation_code' => __('transition.invalid')]);
        }

        return redirect()->route('moderation.login')->with('status', __('transition.saved'));
    }
}
