<?php

namespace App\Http\Controllers;

use App\Support\Http\ResponseHeaders;
use App\Support\Operations\ReleaseChecks;
use Illuminate\Database\Migrations\Migrator;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Throwable;

final class ReadinessController
{
    public function __invoke(Migrator $migrator): JsonResponse
    {
        try {
            $database = DB::connection();
            $database->getPdo();
            $repository = $migrator->getRepository();
            $required = array_keys($migrator->getMigrationFiles(database_path('migrations')));
            $ready = $repository->repositoryExists() && array_diff($required, $repository->getRan()) === [];

            if ($ready && app()->environment('production')) {
                $ready = ! ReleaseChecks::hasDemo();
            }

            if ($ready) {
                $database->table('confessions')->select('public_revision_id', 'published_at')->limit(0)->get();
                $database->table('confession_revisions')->select('subtopic_key')->limit(0)->get();
                $database->table('confession_search_documents')->select('confession_id')->limit(0)->get();
                $database->table('confession_search_grams')->select('gram')->limit(0)->get();
                $database->table('confession_subtopics')->select('revision_id', 'subtopic_key', 'content_hash')->limit(0)->get();
            }
        } catch (Throwable) {
            $ready = false;
        }

        return response()->json(['status' => $ready ? 'ready' : 'unavailable'], $ready ? 200 : 503, [
            'Cache-Control' => ResponseHeaders::CACHE_NO_STORE,
            'X-Robots-Tag' => ResponseHeaders::ROBOTS_PRIVATE,
        ]);
    }
}
