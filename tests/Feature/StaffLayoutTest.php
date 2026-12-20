<?php

namespace Tests\Feature;

use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use Dom\HTMLDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class StaffLayoutTest extends TestCase
{
    use RefreshDatabase;

    public static function staffRoles(): array
    {
        $shared = ['queue', 'published', 'participation', 'reports', 'appeals', 'confessions.create', 'bulk.create', 'automation'];

        return [
            'admin' => ['admin', 'az', [...$shared, 'audit', 'grants', 'growth', 'settings', 'profile']],
            'moderator' => ['moderator', 'de', $shared],
        ];
    }

    #[DataProvider('staffRoles')]
    public function test_each_staff_destination_has_one_workspace_and_matches_the_active_menu_item(string $role, string $locale, array $pages): void
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create([
            'user_id' => $user->id, 'role' => $role, 'locale' => $role === 'admin' ? '*' : $locale,
            'reason' => 'Synthetic layout test',
        ]);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession(['moderator.mfa_user_id' => $user->id, 'moderator.mfa_verified_at' => time()]);

        foreach ($pages as $page) {
            $url = $page === 'published'
                ? route('moderation.queue', ['locale' => $locale, 'state' => 'public'])
                : route('moderation.'.$page, ['locale' => $locale]);
            $document = $this->staffPage($url);
            $this->assertCount(1, $document->querySelectorAll('.moderation-workspace'), $url);
            $this->assertCount(1, $document->querySelectorAll('.moderation-workspace .moderation-main[aria-labelledby="moderation-page-title"]'), $url);
            $this->assertCount(1, $document->querySelectorAll('.moderation-main > header.moderation-heading h1#moderation-page-title'), $url);
            $this->assertCount(1, $document->querySelectorAll('.moderation-main > header.moderation-heading + .workspace-body'), $url);

            $this->assertCount(count($pages), $document->querySelectorAll('.moderation-navigation a'), $url);
            $active = $document->querySelectorAll('.moderation-navigation a[aria-current="page"]');
            $this->assertCount(1, $active, $url);
            $this->assertSame($url, $active->item(0)->getAttribute('href'), $url);
            $menuIcon = $active->item(0)->querySelector('.icon')?->getAttribute('style');
            $headingIcon = $document->querySelector('.moderation-heading .moderation-heading-icon .icon');
            $this->assertNotEmpty($menuIcon, $url);
            $this->assertSame($menuIcon, $headingIcon?->getAttribute('style'), $url);

            if ($page === 'published') {
                $this->assertSame(__('moderation.published_title'), trim($document->querySelector('h1')->textContent));
                $this->assertSame(__('moderation.published_title'), trim($document->querySelector('title')->textContent));
                $this->assertSame(__('moderation.published_title'), trim($active->item(0)->textContent));
                $this->assertCount(1, $document->querySelectorAll('select[name="state"] option[value="public"][selected]'));
                $this->assertCount(0, $document->querySelectorAll('.workspace-metrics'));
            }

            if (in_array($page, ['queue', 'published', 'participation', 'reports', 'appeals', 'audit'], true)) {
                $filters = $document->querySelectorAll('.workspace-body form.workspace-toolbar');
                $this->assertCount(1, $filters, $url);
                $form = $filters->item(0);
                $isSearch = in_array($page, ['queue', 'published'], true);
                $this->assertSame($isSearch ? 'post' : 'get', $form->getAttribute('method'), $url);
                $this->assertSame($isSearch ? route('moderation.queue.search', ['locale' => $locale]) : $url, $form->getAttribute('action'), $url);
                $this->assertCount($isSearch ? 1 : 0, $form->querySelectorAll('input[name="_token"]'), $url);
                $this->assertCount(1, $form->querySelectorAll('button[type="submit"]'), $url);
                $this->assertCount(1, $document->querySelectorAll('.workspace-body > .workspace-results + .moderation-list'), $url);
                $this->assertCount(1, $document->querySelectorAll('.workspace-body > .workspace-results > h2 + span'), $url);
            }
        }

        if ($role === 'moderator') {
            $this->get(route('moderation.settings', ['locale' => $locale]))->assertNotFound();
        }
    }

    public function test_sign_in_shares_the_heading_without_account_or_navigation(): void
    {
        $document = $this->staffPage('/az/moderation/login');
        $this->assertCount(1, $document->querySelectorAll('.moderation-auth header.moderation-heading h1'));
        $this->assertCount(0, $document->querySelectorAll('.moderation-workspace, .moderation-navigation, .workspace-account'));
    }

    private function staffPage(string $url): HTMLDocument
    {
        $page = $this->get($url)->assertOk()->assertHeaderContains('Cache-Control', 'no-store');
        $document = HTMLDocument::createFromString($page->getContent(), LIBXML_NOERROR, 'UTF-8');
        $this->assertCount(1, $document->querySelectorAll('h1'), $url);

        return $document;
    }
}
