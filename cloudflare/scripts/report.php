<?php

use App\Support\Moderation\ReportService;

// Compile the authoritative reason codes together with locale-specific labels.
// No runtime Laravel dependency is needed in the synthetic Worker.
return (static function (string $locale): array {
    $limit = (int) config('lavbe.limits.report_details');
    $label = static function (string $key) use ($locale, $limit): string {
        if (! app('translator')->hasForLocale($key, $locale)) {
            throw new LogicException("Missing report label $key in $locale");
        }

        return trans($key, ['max' => $limit], $locale);
    };
    $data = ['limit' => $limit];
    foreach ([
        'target_confession', 'target_comment', 'reason', 'details', 'legal_details', 'details_hint',
        'legal_separation', 'submit', 'submit_legal', 'received_title', 'received_duplicate',
        'received_updated', 'received_community', 'received_legal',
    ] as $name) {
        $data[$name] = $label('reports.'.$name);
    }
    $data['required'] = $label('validation.required');
    $data['invalid'] = $label('validation.in');
    $data['tooLong'] = $label('validation.max.string');
    $service = new ReflectionClass(ReportService::class);
    foreach (['community' => 'reason_', 'legal' => 'legal_'] as $channel => $prefix) {
        $codes = $service->getConstant(strtoupper($channel).'_REASONS');
        if (! is_array($codes) || ! $codes) {
            throw new LogicException("Missing $channel report reasons");
        }
        foreach ($codes as $code) {
            $data['reasons'][$channel][$code] = $label('reports.'.$prefix.$code);
        }
    }

    return $data;
})($locale);
