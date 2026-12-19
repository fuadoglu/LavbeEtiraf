<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SubtopicClassifier;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Lavbe\Subtopics;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

final class SubtopicIndexTest extends TestCase
{
    use RefreshDatabase;

    public function test_learner_folds_unicode_and_abstains_on_noise_or_competing_evidence(): void
    {
        $model = app(SubtopicClassifier::class);
        $this->assertSame('infidelity', $model->classify('az', 'relationships', '', 'MƏNİ ALDATDI… Bunu dünən öyrəndim.'));
        $this->assertSame('infidelity', $model->classify('az', 'relationships', 'Xəyanətdən sonra', ''));
        $this->assertSame('unrequited-love', $model->classify('en', 'relationships', '', "He doesn't love me back."));
        $this->assertSame('jealousy', $model->classify('en', 'relationships', 'Jealousy', str_repeat('A quiet week. ', 390)));
        $this->assertSame('secret-love', $model->classify('en', 'relationships', 'A secret love!', 'My secret relationship ended after a divorce.'));
        $this->assertNull($model->classify('en', 'relationships', 'Divorce and jealousy', str_repeat('Divorce. Jealousy. ', 20)));
        $this->assertNull($model->classify('en', 'relationships', '', 'I saw some birds yesterday.'));
        $this->assertNull($model->classify('en', 'relationships', '', ''));
        $this->assertNull($model->classify('az', 'family', 'Məni aldatdı', ''));
        $this->assertNull($model->classify('az', 'everyday', '', 'Yalnız dünən axşam başa düşdüm.'));
        $this->assertNull($model->classify('az', 'unknown', 'Xəyanət', ''));
        $this->assertNull($model->classify('unknown', 'relationships', 'Infidelity', ''));
    }

    public function test_contextual_examples_across_languages_including_no_spaces_and_apostrophes(): void
    {
        $model = app(SubtopicClassifier::class);
        foreach ([
            ['az', 'relationships', 'infidelity', 'Meni aldatdi, amma hələ də onun zəngini gözləyirəm.'],
            ['az', 'family', 'siblings', 'Qardaşımın toyuna gedəcəyimi yalnız dünən ona dedim.'],
            ['az', 'friends', 'envy', 'İllərdir ən yaxın rəfiqəmə həsəd aparıram.'],
            ['az', 'money', 'loans', 'Keçən il ipoteka götürdük, indi evdə hər qəpiyin hesabı var.'],
            ['az', 'work', 'unemployment', 'Altı aydır ki, işsizəm. Evdəkilərə deməmişəm.'],
            ['az', 'identity', 'lonely', 'Adamın bəzən danışmağa adam tapmamağı qəribədir.'],
            ['az', 'grief', 'patience', 'Dünən yenə səbrimi itirdim və balamın üzünə baxa bilmədim.'],
            ['az', 'education', 'major', 'Bacım seçdiyi ixtisası çox sevir, mən isə özümü məcbur edirəm.'],
            ['az', 'wellbeing', 'sleep', 'Bir aydır ki, gecələr yuxuya gedə bilmirəm.'],
            ['az', 'everyday', 'funny', 'Düz iclasın ortasında ikimizi də gülmək tutdu.'],
            ['az', 'values', 'guilt', 'Yaxın dostumu tək qoyduğum üçün içim rahat deyil.'],
            ['az', 'life-changes', 'moving', 'İlk dəfə başqa şəhərə tək gedəndə köhnə küçələrimiz üçün darıxdım.'],
            ['en', 'work', 'unemployment', 'I was laid off in March and my old desk is still empty.'],
            ['en', 'grief', 'having-children', 'Everyone assumes I want kids someday. I’m no longer so sure.'],
            ['de', 'relationships', 'breakup', 'Wir haben uns getrennt, aber seine Bücher liegen noch hier.'],
            ['de', 'education', 'exams', 'Ich habe Angst vor der Prüfung am Montag.'],
            ['fr', 'life-changes', 'after-breakup', 'Je déteste l’avouer, mais mon ex me manque encore.'],
            ['fr', 'everyday', 'funny', 'Un fou rire en pleine réunion et tout le monde me regarde.'],
            ['nl', 'life-changes', 'after-breakup', 'Ik mis mijn ex vooral op zondagochtend.'],
            ['nl', 'money', 'debt', 'Ik verberg mijn schulden al een jaar.'],
            ['sv', 'everyday', 'embarrassing', 'Jag ville sjunka genom jorden när de läste upp meddelandet.'],
            ['sv', 'family', 'mother', 'Min mamma ringer på söndagar och jag svarar inte.'],
            ['nb', 'relationships', 'infidelity', 'Jeg var utro og vet ikke hvordan jeg skal fortelle det.'],
            ['nb', 'identity', 'lonely', 'Jeg føler meg ensom selv når alle er rundt meg.'],
            ['da', 'life-changes', 'migration', 'Jeg flyttede til udlandet sidste sommer for at få ro.'],
            ['da', 'friends', 'envy', 'Jeg skammer mig over min misundelse, når hun fortæller om sin nye løn.'],
            ['fi', 'life-changes', 'after-breakup', 'Kaipaan eksääni varsinkin sunnuntaisin.'],
            ['fi', 'everyday', 'funny', 'Sain naurukohtauksen väärällä hetkellä.'],
            ['ja', 'relationships', 'breakup', '昨日振られたけど、まだ信じられない。'],
            ['ja', 'education', 'exams', '試験の前日はいつも眠れなくなる。'],
            ['ko', 'everyday', 'habits', '밤에 문을 세 번 확인하는 이상한 버릇이 있어요.'],
            ['ko', 'relationships', 'infidelity', '부모님의 불륜을 나만 알고 있어요.'],
            ['es', 'family', 'father', 'Mi padre sigue esperando que estudie medicina.'],
            ['es', 'everyday', 'embarrassing', 'Solo pensé «tierra, trágame» al leer el mensaje.'],
            ['it', 'relationships', 'infidelity', 'Mi ha tradito e mi vergogno ancora di dirlo agli amici.'],
            ['it', 'values', 'guilt', 'Il senso di colpa non mi lascia dormire.'],
            ['pt-BR', 'relationships', 'breakup', 'A gente terminou e não contei pra ninguém.'],
            ['pt-BR', 'life-changes', 'after-breakup', 'Ainda sinto saudade do meu ex nos fins de semana.'],
            ['pl', 'relationships', 'breakup', 'Rozstaliśmy się w maju i do dziś trzymam ten list.'],
            ['pl', 'everyday', 'funny', 'Dostałem napad śmiechu na zebraniu w pracy.'],
            ['tr', 'work', 'unemployment', 'Dün işten çıkarıldım, aileme hâlâ söylemedim.'],
            ['tr', 'identity', 'lonely', 'Kalabalıkta bile kendimi yalnız hissediyorum.'],
            ['ru', 'relationships', 'breakup', 'Мы расстались осенью, но он до сих пор мне пишет.'],
            ['ru', 'wellbeing', 'sleep', 'Меня уже месяц мучает бессонница.'],
        ] as [$locale, $category, $expected, $sentence]) {
            $this->assertSame($expected, $model->classify($locale, $category, '', $sentence), "$locale/$category");
        }
    }

    public function test_each_language_has_distinguishable_local_profiles(): void
    {
        $model = app(SubtopicClassifier::class);
        $topics = app(Subtopics::class);
        $locales = app(LocaleRegistry::class);
        foreach (array_column($locales->all(), 'code') as $locale) {
            foreach (array_column($locales->catalog()['categories'], 'key') as $category) {
                foreach ($topics->keys($category) as $key) {
                    $terms = $topics->terms($category, $key, $locale);
                    $this->assertNotEmpty($terms);
                    foreach ($terms as $example) {
                        $this->assertSame($key, $model->classify($locale, $category, $example, ''), "$locale/$category/$key");
                    }
                }
            }
        }
    }

    public function test_only_current_public_approved_human_revision_contributes_and_restriction_removes_it(): void
    {
        Http::preventStrayRequests();
        foreach ([
            ['status' => 'unpublished'], ['status' => 'hidden'], ['status' => 'withdrawn'],
            ['origin' => 'ai'], ['published_at' => null], ['published_at' => now()->addDay()],
        ] as $attributes) {
            Confession::factory()->create($attributes);
        }
        $this->assertDatabaseCount('confession_subtopics', 0);

        $story = Confession::factory()->create(['locale' => 'en', 'origin' => 'guest', 'category_key' => 'work', 'body' => 'I lost my job on Tuesday.']);
        $row = ['confession_id' => $story->id, 'subtopic_key' => 'unemployment', 'method' => 'local'];
        $this->assertDatabaseHas('confession_subtopics', $row);
        $story->revisions()->create(['revision' => 2, 'category_key' => 'work', 'status' => 'pending',
            'title' => 'My boss', 'body' => 'My supervisor sent me home.']);
        $this->assertDatabaseHas('confession_subtopics', $row);
        $story->publicRevision->update(['status' => 'rejected']);
        $this->assertDatabaseCount('confession_subtopics', 0);
        $story->publicRevision->update(['status' => 'approved']);
        $this->assertDatabaseHas('confession_subtopics', $row);
        foreach ([['status' => 'hidden'], ['origin' => 'ai'], ['category_key' => 'education'], ['status' => 'withdrawn']] as $change) {
            $story->update($change);
            $this->assertDatabaseCount('confession_subtopics', 0);
            $story->update(['status' => 'public', 'category_key' => 'work', 'origin' => 'guest']);
            $this->assertDatabaseHas('confession_subtopics', $row);
        }
        $story->delete();
        $this->assertDatabaseCount('confession_subtopics', 0);
        Http::assertNothingSent();
    }

    public function test_manual_decisions_win_for_their_revision_including_no_topic_and_provider_results_cannot_overwrite_them(): void
    {
        $story = Confession::factory()->create(['locale' => 'en', 'category_key' => 'money', 'body' => 'Nothing to add.']);
        $index = app(SubtopicIndex::class);
        $revision = $story->public_revision_id;
        $this->assertTrue($index->suggest($story->id, $revision, 'salary'));
        $this->assertFalse($index->suggest($story->id, $revision, 'debt'));
        $this->assertDatabaseHas('confession_subtopics', ['method' => 'openai', 'subtopic_key' => 'salary']);
        foreach (['loans', null] as $key) {
            $index->override($story->id, $revision, $key);
            $this->assertFalse($index->suggest($story->id, $revision, 'salary'));
            $this->artisan('lavbe:subtopics --apply')->assertSuccessful();
            $this->assertDatabaseHas('confession_subtopics', ['method' => 'manual', 'subtopic_key' => $key]);
        }
        $later = $story->revisions()->create(['revision' => 2, 'category_key' => 'money', 'status' => 'approved',
            'title' => 'Debt', 'body' => 'I owe money to several people.']);
        $story->update(['public_revision_id' => $later->id, 'body' => $later->body, 'title' => $later->title]);
        $this->assertDatabaseHas('confession_subtopics', ['method' => 'local', 'subtopic_key' => 'debt', 'revision_id' => $later->id]);
        $this->assertFalse($index->suggest($story->id, $revision, 'salary'));
        $this->assertFalse($index->suggest($story->id, $later->id, 'salary'));
        foreach ([[$revision, 'loans', 409], [$later->id, 'mother', 422]] as [$id, $key, $expected]) {
            try {
                $index->override($story->id, $id, $key);
                $this->fail('Override accepted for stale revision or wrong category');
            } catch (HttpException $e) {
                $this->assertSame($expected, $e->getStatusCode());
            }
        }
        $this->assertDatabaseHas('confession_subtopics', ['method' => 'local', 'subtopic_key' => 'debt']);
    }

    public function test_reindex_is_bounded_idempotent_and_writes_only_derived_metadata(): void
    {
        Http::preventStrayRequests();
        $stories = Confession::withoutEvents(fn () => collect(['Məni aldatdı!', 'MƏNİ  ALDATDI …', 'Gizlicə sevirəm'])->map(
            fn ($body) => Confession::factory()->create(['body' => $body, 'locale' => 'az', 'category_key' => 'relationships'])
        ));
        $before = DB::table('confessions')->orderBy('id')->get();
        $this->artisan('lavbe:subtopics --batch=0')->assertExitCode(2);
        $this->artisan('lavbe:subtopics --apply --batch=501')->assertExitCode(2);
        $this->artisan('lavbe:subtopics')->expectsOutput('Dry run. Candidates: 3')->assertSuccessful();
        $this->assertDatabaseCount('confession_subtopics', 0);
        $this->artisan('lavbe:subtopics --apply --batch=1')->expectsOutput('Checked: 3')->assertSuccessful();
        $this->assertDatabaseCount('confession_subtopics', 3);
        $this->assertSame(2, DB::table('confession_subtopics')->distinct()->count('content_hash'));
        $this->assertEquals($before, DB::table('confessions')->orderBy('id')->get());
        $index = DB::table('confession_subtopics')->orderBy('confession_id')->get();
        $this->travel(1)->hour();
        $this->artisan('lavbe:subtopics --apply')->assertSuccessful();
        $this->assertEquals($index, DB::table('confession_subtopics')->orderBy('confession_id')->get());
        DB::table('confessions')->where('id', $stories->last()->id)->update(['status' => 'withdrawn']);
        $this->artisan('lavbe:subtopics --apply')->assertSuccessful();
        $this->assertDatabaseCount('confession_subtopics', 2);
        Http::assertNothingSent();
    }

    public function test_missing_index_fails_readiness_and_cli_without_reporting_user_content(): void
    {
        Schema::rename('confession_subtopics', 'offline_subtopics');
        $this->getJson('/ready')->assertStatus(503);
        $this->artisan('lavbe:subtopics --apply')
            ->expectsOutput('Indexing interrupted. Run again after checking the migration and language files.')
            ->assertFailed();
    }
}
