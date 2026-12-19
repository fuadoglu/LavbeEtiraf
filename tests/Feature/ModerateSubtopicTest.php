<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Lavbe\Subtopics;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Lang;
use Tests\TestCase;

final class ModerateSubtopicTest extends TestCase
{
    use RefreshDatabase;

    private function staff(string $locale): void
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => $locale === '*' ? 'admin' : 'moderator',
            'locale' => $locale, 'reason' => 'Synthetic test']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession(['moderator.mfa_user_id' => $user->id, 'moderator.mfa_verified_at' => time()]);
    }

    private function form(Confession $story, string $choice): array
    {
        return ['revision_id' => $story->public_revision_id, 'selection' => $choice,
            'previous' => app(Subtopics::class)->assignment($story)['token']];
    }

    public function test_published_revision_has_an_audited_localized_edit_with_conflict_detection(): void
    {
        $this->staff('az');
        $story = Confession::factory()->create();
        $url = '/az/moderation/confessions/'.$story->id;
        $post = $url.'/subtopic';
        $this->get($url)->assertOk()->assertSee('Alt mövzu')->assertSee($post);
        $stale = $this->form($story, 'mother');
        $this->post($post, $this->form($story, 'divorce'))->assertUnprocessable();
        $this->post($post, $stale)->assertRedirect($url.'?revision_id='.$story->public_revision_id);
        $this->get($url)->assertSee('Alt mövzu yeniləndi.');
        $this->post($post, $stale)->assertConflict();
        $this->post($post, $this->form($story, 'mother'))->assertRedirect();
        $this->assertDatabaseCount('moderation_audits', 1);
        $this->assertDatabaseHas('moderation_audits', ['decision' => 'set_subtopic', 'new_state' => 'mother']);
        $this->post($post, $this->form($story, 'none'))->assertRedirect();
        app(SubtopicIndex::class)->refresh($story->id);
        $this->assertDatabaseHas('confession_subtopics', ['confession_id' => $story->id, 'subtopic_key' => null, 'method' => 'manual']);
        $this->post($post, $this->form($story, 'auto'))->assertRedirect();
        $this->assertDatabaseHas('confession_subtopics', ['confession_id' => $story->id, 'method' => 'local']);
        $this->assertDatabaseCount('moderation_audits', 3);
        $this->assertSame('family', $story->fresh()->category_key);
    }

    public function test_only_authorized_staff_can_change_a_current_public_non_ai_revision(): void
    {
        $story = Confession::factory()->create();
        $endpoint = fn ($item) => '/az/moderation/confessions/'.$item->id.'/subtopic';
        $this->post($endpoint($story), $this->form($story, 'mother'))->assertRedirect();
        $this->staff('en');
        $this->post($endpoint($story), $this->form($story, 'mother'))->assertNotFound();
        $this->staff('*');
        $ai = Confession::factory()->create(['origin' => 'ai']);
        $this->post($endpoint($ai), $this->form($ai, 'mother'))->assertNotFound();
        $this->post($endpoint($story), ['revision_id' => $ai->public_revision_id] + $this->form($story, 'mother'))->assertConflict();
        $this->post($endpoint($story), $this->form($story, 'mother'))->assertRedirect();
        $previous = $this->form($story, 'father');
        $story->update(['status' => 'hidden']);
        $this->post($endpoint($story), $previous)->assertNotFound();
        $this->assertDatabaseCount('moderation_audits', 1);
    }

    public function test_each_language_has_complete_tools_and_category_specific_editorial_examples_without_fallback(): void
    {
        $catalog = app(LocaleRegistry::class);
        $categories = array_column($catalog->catalog()['categories'], 'key');
        foreach ($catalog->all() as $language) {
            $locale = $language['code'];
            $tools = Lang::get('topic_tools', [], $locale, false);
            $this->assertSame($categories, array_keys($tools['examples']), $locale);
            $this->assertCount(12, array_unique($tools['examples']));
            foreach (['label', 'auto', 'none', 'save', 'saved', 'query', 'published', 'note'] as $field) {
                $this->assertNotEmpty($tools[$field]);
            }
        }
    }
}
