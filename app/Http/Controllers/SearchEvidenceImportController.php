<?php

namespace App\Http\Controllers;

use App\Support\Search\EvidenceImport;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;

final class SearchEvidenceImportController extends Controller
{
    public function preview(Request $request, string $locale, EvidenceImport $import): RedirectResponse
    {
        try {
            $token = $import->preview($request);
        } catch (ValidationException $exception) {
            // Never flash a submitted URL, filename or CSV into the session.
            return $this->growth($locale)->with('evidence_error', $exception->errors()['evidence_file'][0]);
        }

        return $this->growth($locale)->with('evidence_preview', $token);
    }

    public function confirm(Request $request, string $locale, EvidenceImport $import): RedirectResponse
    {
        $token = $request->post('evidence_preview');
        if (! is_string($token)) {
            return $this->growth($locale)->with('evidence_error', __('evidence.import_expired'));
        }
        if ($request->post('evidence_verified') !== '1') {
            $response = $this->growth($locale)->with('evidence_error', __('evidence.import_required'));

            return $import->review($request, $token) === null ? $response : $response->with('evidence_preview', $token);
        }
        try {
            $result = $import->confirm($request, $token);
        } catch (InvalidArgumentException) {
            return $this->growth($locale)->with('evidence_error', __('evidence.import_expired'));
        }

        return $this->growth($locale)->with('evidence_success', __('evidence.import_saved', $result));
    }

    private function growth(string $locale): RedirectResponse
    {
        return redirect()->route('moderation.growth', ['locale' => $locale], 303)->withFragment('evidence-import');
    }
}
