<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Automation\Production\EditorialBrief;
use App\Support\Automation\Production\Planner;
use App\Support\Automation\Production\StoryCalendar;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class StoryCalendarTest extends TestCase
{
    use RefreshDatabase;

    public function test_every_locale_covers_the_whole_catalog_once_even_across_cycles(): void
    {
        Http::preventStrayRequests();
        $calendar = app(StoryCalendar::class);
        $registry = app(LocaleRegistry::class);
        $topics = app(Subtopics::class);
        $expected = [];
        foreach ($registry->catalog()['categories'] as $topic) {
            foreach ($topics->keys($topic['key']) as $key) {
                $expected[] = $topic['key'].'/'.$key;
            }
        }
        $this->assertCount(72, $expected);
        foreach ($registry->all() as ['code' => $locale]) {
            $seen = [];
            $days = $calendar->preview($locale, '2028-02-28');
            $this->assertCount(72, $days);
            foreach ($days as $day => $slots) {
                $this->assertLessThanOrEqual(2, count($slots));
                foreach ($calendar->on($locale, $day) as $category => $subject) {
                    $this->assertNotEmpty($slots[$category]);
                    $this->assertSame($slots[$category], EditorialBrief::for($locale, 'confession', $category, $day, 1, $subject)['subject']);
                    $seen[] = "$category/$subject";
                }
            }
            $this->assertEqualsCanonicalizing($expected, $seen);
        }
        Http::assertNothingSent();
    }

    public function test_story_rotation_honours_zero_limits_and_reader_priority(): void
    {
        Http::preventStrayRequests();
        $this->freezeTime();
        $planner = app(Planner::class);
        DB::table('automation_controls')->update(['story_rotation' => true]);
        $this->assertSame(0, array_sum(array_column($planner->rows(), 'capacity')));
        DB::table('ai_production_rules')->where('kind', 'confession')->update(['minimum' => 5, 'maximum' => 5, 'ceiling' => 4]);
        $active = collect($planner->rows())->where('capacity', '>', 0);
        $this->assertGreaterThan(0, $active->count());
        foreach ($active as $row) {
            $this->assertSame(1, $row['capacity']);
            $this->assertSame(app(StoryCalendar::class)->on($row['locale'], $planner->day())[$row['category']], $row['subject']);
        }
        $first = $active->first();
        Confession::factory()->create(['locale' => $first['locale'], 'category_key' => $first['category'], 'origin' => 'guest', 'first_published_at' => now()]);
        $this->assertSame($active->count() - 1, array_sum(array_column($planner->rows(), 'capacity')));
        Http::assertNothingSent();
    }

    public function test_story_schema_has_no_synthetic_author_or_provider_and_sitemap_keeps_normal_path(): void
    {
        foreach (app(LocaleRegistry::class)->all() as ['code' => $locale, 'segment' => $segment]) {
            $story = Confession::factory()->create(['origin' => 'ai', 'locale' => $locale]);
            $path = '/'.$segment.'/confession/'.$story->public_id;
            $page = $this->get($path)->assertOk()->assertDontSee(__('automation.story_label', [], $locale))
                ->assertDontSee('Lavbe AI')->assertSee($story->author_alias)->assertDontSee('/fiction');
            $this->get('/'.$segment)->assertOk()->assertSee($story->author_alias)->assertDontSee('/fiction')
                ->assertDontSee(__('automation.story_label', [], $locale));
            $head = explode('</head>', $page->getContent())[0];
            $this->assertStringNotContainsString('"genre":', $head);
            $this->assertStringNotContainsString('"author":', $head);
            $this->assertStringContainsString($path, $head);
            $xml = $this->get('/'.$segment.'/sitemap-1.xml')->assertOk()->streamedContent();
            $this->assertStringContainsString($path, $xml);
            $this->assertStringNotContainsString('Lavbe AI', $xml);
        }
    }
}
