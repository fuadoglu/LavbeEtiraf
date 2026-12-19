<x-form-field :label="__('moderation.reason_code')" name="reason_code">
    <select id="reason_code" name="reason_code" required @if($errors->has('reason_code')) aria-invalid="true" aria-describedby="reason_code-description" @endif>
        <option value="">—</option>
        @foreach(\App\Support\Moderation\DecisionReasons::for($reasonDecision) as $reason)
            <option value="{{ $reason }}" @selected(old('reason_code') === $reason)>{{ __('moderation.reason_'.$reason) }}</option>
        @endforeach
    </select>
</x-form-field>
