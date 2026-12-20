<?php

use App\Support\Lavbe\ConfessionSearch;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SearchPreview;
use Illuminate\Support\Facades\DB;

if (! isset($temporary) || ! is_resource($temporary)) {
    exit(2);
}
$bench = json_decode(file_get_contents(__DIR__.'/search.json'), true, flags: JSON_THROW_ON_ERROR);
$codes = array_column(app(LocaleRegistry::class)->all(), 'code');
$pdo = DB::connection()->getPdo();
$story = $pdo->prepare("INSERT INTO confessions(id,locale,category_key,status,title,body,published_at) VALUES(?,?,'family',?,'t',?,?)");
$revision = $pdo->prepare("INSERT INTO confession_revisions(id,confession_id,revision,category_key,status,title,body) VALUES(?,?,1,'family','approved','t',?)");
$link = $pdo->prepare('UPDATE confessions SET public_revision_id=id WHERE id=?');
$grams = $pdo->prepare('INSERT INTO confession_search_grams (locale,gram,confession_id) SELECT locale,gram,? FROM confession_search_grams WHERE confession_id=?');
$doc = $pdo->prepare('INSERT INTO confession_search_documents(confession_id,title,body) SELECT ?,title,body FROM confession_search_documents WHERE confession_id=?');
$seen = [];
$i = 0;
$report = [];
foreach ($bench['sizes'] as $size) {
    $start = hrtime(true);
    DB::transaction(function () use (&$i, $size, $codes, $bench, $story, $revision, $link, &$seen, $grams, $doc) {
        while ($i < $size) {
            $code = $codes[$i % count($codes)];
            $body = $bench['texts'][$i % count($bench['texts'])];
            $status = $i % 31 === 0 ? 'hidden' : 'public';
            $date = $i % 37 === 0 ? '2028-01-01 00:00:00' : '2026-12-15 10:00:00';
            $i++;
            $story->execute([$i, $code, $status, $body, $date]);
            $revision->execute([$i, $i, $body]);
            $link->execute([$i]);
            // Copy the exact gram set for repeats of the same language and text.
            $key = $code.'|'.$body;
            if (isset($seen[$key])) {
                $doc->execute([$i, $seen[$key]]);
                $grams->execute([$i, $seen[$key]]);
            } else {
                ConfessionSearch::store($i, $code, 't', $body);
                $seen[$key] = $i;
            }
        }
    });
    $build = (hrtime(true) - $start) / 1e6;
    $result = [];
    $start = hrtime(true);
    foreach ($codes as $code) {
        app()->setLocale($code);
        foreach ($bench['queries'] as $query) {
            $ids = ConfessionSearch::query($code, null, $query)->pluck('confessions.id')->all();
            $result[] = [count($ids), hash('sha256', implode(',', $ids)),
                array_map(fn ($text) => SearchPreview::make($text, $query, 10), $bench['texts'])];
        }
    }
    $report[] = ['size' => $size, 'build' => $build, 'query' => (hrtime(true) - $start) / 1e6,
        'bytes' => $pdo->query('pragma page_count')->fetchColumn() * $pdo->query('pragma page_size')->fetchColumn(),
        'cases' => $result];
    fwrite(STDERR, "Laravel $size complete\n");
}
echo json_encode($report, JSON_THROW_ON_ERROR);
