<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Lavbe\SearchPreview;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class ConfessionSearchTest extends TestCase
{
    use RefreshDatabase;

    public function test_previews_use_the_same_dotted_i_and_graphemes_as_search(): void
    {
        foreach (['az', 'tr'] as $locale) {
            app()->setLocale($locale);
            foreach ([
                ['I və İ', 'i', 'İ'],
                ['i I', 'ı', 'I'],
                ['ı i', 'İ', 'i'],
                ['İ ı', 'I', 'ı'],
                ["I\u{0307} i", 'i', "I\u{0307}"],
                ['x👩‍💻 çay', 'cay', 'çay'],
                ['I', 'i', null],
            ] as [$body, $term, $match]) {
                $this->assertSame($match, SearchPreview::make($body, $term, 160)['match'] ?? null);
            }
        }
    }

    #[DataProvider('previewCases')]
    public function test_preview_keeps_whole_graphemes_at_both_edges(string $body, string $query, int $limit, array $expected): void
    {
        app()->setLocale('az');
        $this->assertSame($expected, SearchPreview::make($body, $query, $limit));
    }

    public static function previewCases(): array
    {
        return json_decode(file_get_contents(__DIR__.'/../Fixtures/search-preview.json'), true, flags: JSON_THROW_ON_ERROR);
    }

    public function test_search_indexes_literal_fragments_and_tracks_visibility(): void
    {
        $story = Confession::factory()->create(['title' => 'Görüşdən sonra', 'body' => 'Sınaq: işıqlı küçə!']);
        $this->post('/az/search', ['q' => 'İŞIQLI'])->assertOk()->assertSeeText($story->title);
        $story->forceFill(['status' => 'hidden'])->save();
        $this->assertDatabaseMissing('confession_search_documents', ['confession_id' => $story->id]);
        $this->assertDatabaseMissing('confession_search_grams', ['confession_id' => $story->id]);
        $this->post('/az/search', ['q' => 'küçə!'])->assertOk()->assertDontSeeText($story->title);
        $story->forceFill(['status' => 'public'])->save();
        $this->post('/az/search', ['q' => 'küçə!'])->assertOk()->assertSeeText($story->title);

        $japanese = Confession::factory()->create(['locale' => 'ja', 'title' => '短い告白', 'body' => 'あのガラス']);
        $this->post('/ja/search', ['q' => 'ガ'])->assertOk()->assertSeeText($japanese->title);
        $this->post('/ja/search', ['q' => 'カ'])->assertOk()->assertDontSeeText($japanese->title);
    }

    public function test_search_budget_is_shared_across_languages_and_expires(): void
    {
        config(['lavbe.rate_limits.routes.reader_search.attempts' => 2]);
        $this->post('/az/search', ['q' => 'sınaq'])->assertOk();
        $this->post('/en/search', ['q' => 'test'])->assertOk();
        $this->post('/de/search', ['q' => 'Probe'])->assertTooManyRequests()
            ->assertHeader('Referrer-Policy', 'no-referrer')
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $this->get('/az/search')->assertOk();
        $this->travel(61)->seconds();
        $this->post('/az/search', ['q' => 'sınaq'])->assertOk();
    }

    public function test_migration_backfills_preexisting_public_confessions(): void
    {
        $migration = require database_path('migrations/2026_12_18_000000_index_public_confession_search.php');
        $migration->down();
        $story = Confession::withoutEvents(fn () => Confession::factory()->create(['title' => 'Sample before update']));
        Confession::factory()->create(['title' => 'Sample private', 'status' => 'unpublished']);

        $migration->up();
        $migration->up();

        $this->assertSame(1, DB::table('confession_search_documents')->count());
        $this->post('/az/search', ['q' => 'before upd'])->assertOk()->assertSeeText($story->title);
    }
}
