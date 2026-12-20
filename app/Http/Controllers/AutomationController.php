<?php

namespace App\Http\Controllers;

use App\Http\Middleware\RequireModeratorAccount;
use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Support\Automation\Budget;
use App\Support\Automation\Engine;
use App\Support\Automation\Production\EditorGate;
use App\Support\Automation\Production\EditorialBrief;
use App\Support\Automation\Production\Planner;
use App\Support\Automation\Production\StoryCalendar;
use App\Support\Automation\Production\Studio;
use App\Support\Automation\Review\ReviewMonitor;
use App\Support\Lavbe\LocaleRegistry;
use Carbon\CarbonInterface;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class AutomationController extends Controller
{
    public function __construct(private LocaleRegistry $registry) {}

    private function languages(): array
    {
        return array_column($this->registry->all(), 'native', 'code');
    }

    private function panel(Request $request, ?array $preview = null)
    {
        $grants = $request->attributes->get(RequireModeratorAccount::GRANTS_ATTRIBUTE);
        $admin = $grants->contains(fn ($g) => $g->role === 'admin' && $g->locale === '*');
        $languages = $this->languages();
        if (! $admin) {
            $languages = array_intersect_key($languages, array_flip($grants->where('role', 'moderator')->pluck('locale')->all()));
        }
        abort_unless($languages, 404);
        $section = $preview ? 'plan' : $request->query('section', $admin ? 'plan' : 'review');
        abort_unless(in_array($section, $admin ? ['plan', 'drafts', 'review', 'settings'] : ['review'], true), 404);
        $locale = $request->route('locale');
        $default = $this->registry->contentCode($locale);
        $language = $request->input('language', isset($languages[$default]) ? $default : array_key_first($languages));
        $kind = $request->input('kind', 'confession');
        abort_unless(is_string($language) && isset($languages[$language]) && in_array($kind, Engine::KINDS, true), 404);
        $topics = collect($this->registry->catalog()['categories'])->mapWithKeys(fn ($t) => [$t['key'] => $t['labels'][app()->getLocale()] ?? $t['labels']['en']])->all();
        $topic = $request->input('topic', array_key_first($topics));
        abort_unless(is_string($topic) && isset($topics[$topic]), 404);
        $state = $request->query('state', $section === 'drafts' ? 'draft' : 'urgent');
        $data = compact('admin', 'section', 'languages', 'locale', 'language', 'topics', 'topic', 'kind', 'state', 'preview');
        if ($admin) {
            $data['controls'] = Engine::controls();
            $data['ready'] = Engine::ready();
        }
        if ($section === 'plan') {
            $planner = app(Planner::class);
            $plan = collect($planner->rows());
            $data['allocated'] = $plan->sum('reserved') + $plan->sum('ai');
            $rows = $plan->whereStrict('locale', $language)->whereStrict('kind', $kind)->keyBy('category');
            $data['rows'] = $rows;
            $data['row'] = $rows->get($topic);
            $data['configured'] = DB::table('ai_production_rules')->where('kind', $kind)->whereIn('locale', ['*', $language])->get()->keyBy(fn ($v) => $v->locale.'/'.$v->category);
            $data['day'] = $planner->day();
            $data['pool'] = $planner->pool($plan->all());
            $data['limit'] = $data['pool']['available'];
            $data['recent'] = $this->recent($language, $topic, $kind);
            // Use four completed weeks, independent of today's random target.
            // Suggestions can lower a ceiling. Only a confirmed plan changes it.
            $row = $data['row'];
            $data['week'] = $planner->forecast($row);
            $data['brief'] = EditorialBrief::for($language, $kind, $topic, $data['day'], $row['attempts'] + 1, $row['subject'] ?? null);
            if ($kind === 'confession') {
                $data['calendar'] = app(StoryCalendar::class)->preview($language, $data['day']);
            }
            $gap = ($row['minimum'] + $row['maximum']) / 2 - $data['recent']['people'] / 28;
            $data['suggested'] = max(0, min($row['ceiling'], (int) ceil($gap)));
        } elseif ($section === 'drafts') {
            $data['canPublish'] = $data['ready'] && $data['controls']->generate && in_array($language, $data['controls']->languages, true);
            $data['states'] = ['draft', 'published', 'skipped', 'withdrawn', 'failed', 'expired', 'reserved'];
            abort_unless(in_array($state, $data['states'], true), 404);
            $data['items'] = app(Studio::class)->drafts($language, $state)->withQueryString();
        } elseif ($section === 'review') {
            abort_unless(in_array($state, ['urgent', 'sample'], true), 404);
            $data['metrics'] = ReviewMonitor::summary($language, $kind);
            $data['items'] = ReviewMonitor::cases([$language], $state)->where('review.kind', $kind)
                ->paginate(config('lavbe.pagination.moderation_history'))->withQueryString();
        } else {
            $data['samples'] = EditorGate::samples($data['controls']);
            $data['checks'] = Engine::prerequisites($data['controls']);
            $data['month'] = Budget::monthly();
            $data['outcomes'] = Budget::outcomes($data['month']['month']);
            $data['costs'] = Budget::report($data['month']['month']);
            $data['tokens'] = DB::table('automation_usage')->where('day', Engine::today())
                ->selectRaw('sum(input_tokens) as total_in, sum(output_tokens) as total_out')->first();
            $data['spent'] = ['generation' => Engine::spent('generate'), 'review' => Engine::spent('review')];
            $data['last'] = DB::table('automation_usage')->orderByDesc('id')->limit(8)->get();
        }

        return response()->view('moderation.automation', $data);
    }

    public function index(Request $request)
    {
        return $this->panel($request);
    }

    private function recent(string $language, string $topic, string $kind): array
    {
        $start = now(config('automation.production.timezone'))->startOfWeek(CarbonInterface::MONDAY);
        $story = $kind === 'confession';
        $from = $story ? 'p' : 'c';
        $query = DB::table('confessions as p')->where('p.locale', $language)->where('p.category_key', $topic);
        if (! $story) {
            $query->join('confession_comments as c', 'c.confession_id', '=', 'p.id');
        }
        $totals = $query->where($from.'.first_published_at', '>=', $start->copy()->subDays(28)->utc())
            ->where($from.'.first_published_at', '<', $start->copy()->utc())->groupBy($from.'.origin')
            ->selectRaw($from.'.origin, COUNT(*) AS total')->pluck('total', 'origin');

        return ['people' => ($totals['guest'] ?? 0) + ($totals['staff'] ?? 0), 'ai' => $totals['ai'] ?? 0];
    }

    public function rule(Request $request, string $locale, Planner $planner)
    {
        $input = $request->validate([
            'version' => ['required', 'integer', 'min:1'],
            'language' => ['required', 'string', Rule::in(array_keys($this->languages()))],
            'topic' => ['required', 'string', Rule::in(array_column($this->registry->catalog()['categories'], 'key'))],
            'kind' => ['required', Rule::in(Engine::KINDS)], 'scope' => ['required', 'in:pair,language,global'],
            'minimum' => 'required|integer|min:0|lte:maximum', 'maximum' => 'required|integer|min:0|max:'.config('automation.production.max_target'),
            'ceiling' => 'required|integer|min:0|lte:maximum', 'action' => 'required|in:preview,apply', 'inherit' => 'sometimes|in:1',
        ]);
        $args = [$input['scope'] === 'global' ? '*' : $input['language'], $input['scope'] === 'pair' ? $input['topic'] : '*', $input['kind'], (int) $input['minimum'], (int) $input['maximum'], (int) $input['ceiling'], isset($input['inherit'])];
        $impact = $planner->preview(...$args);
        $signature = hash_hmac('sha256', json_encode([$args, (int) $input['version'], $impact, $request->user()->id, $planner->day()], JSON_THROW_ON_ERROR), $request->session()->token());
        if ($input['action'] === 'preview') {
            abort_unless(Engine::controls()->version === (int) $input['version'], 409);

            return $this->panel($request, compact('input', 'impact', 'signature'));
        }
        abort_unless(hash_equals($signature, $request->string('signature')->toString()), 409);
        DB::transaction(function () use ($input, $args, $request, $planner) {
            $this->lock($request, (int) $input['version']);
            $planner->setRule($request->user(), ...$args);
            DB::table('automation_controls')->where('id', 1)->increment('version', 1, ['updated_at' => now()]);
        }, (int) config('database.transaction_retries'));

        return redirect()->route('moderation.automation', compact('locale') + array_intersect_key($input, array_flip(['language', 'kind', 'topic'])), 303)->with('status', __('moderation.settings_saved'));
    }

    private function lock(Request $request, ?int $version): object
    {
        $current = Engine::controls();
        abort_unless(ModeratorGrant::activeForLocale($request->user(), '*')->where('role', 'admin')->lockForUpdate()->first(), 404);
        abort_if($version !== null && (int) $current->version !== $version, 409);

        return $current;
    }

    public function settings(Request $request, string $locale)
    {
        $stop = $request->input('action') === 'stop';
        $data = $request->validate(['version' => 'required|integer|min:1', 'action' => 'required|in:stop,save']);
        $patch = array_fill_keys(Engine::PURPOSES, false);
        if (! $stop) {
            $max = (int) config('automation.max_daily_cents');
            $fields = $request->validate([
                'story_model' => ['sometimes', 'nullable', 'string', Rule::in(array_keys(config('automation.story_profiles')))],
                'story_rotation' => ['sometimes', 'boolean'],
                'model_profile' => ['sometimes', 'nullable', 'string', Rule::in(array_keys(config('automation.profiles')))],
                'languages' => ['array'], 'languages.*' => ['string', 'distinct', Rule::in(array_keys($this->languages()))],
                'generation_budget' => "required|integer|min:0|max:$max", 'review_budget' => "required|integer|min:0|max:$max",
                'monthly_budget' => 'sometimes|integer|min:0|max:'.max(0, (int) config('automation.max_monthly_cents')),
                'purposes' => 'array', 'purposes.*' => ['string', 'distinct', Rule::in(Engine::PURPOSES)],
                'pilot' => 'array', 'pilot.*' => 'string|distinct',
            ]);
            $languages = $fields['languages'] ?? [];
            foreach (['model_profile', 'story_model', 'story_rotation'] as $field) {
                if (array_key_exists($field, $fields)) {
                    $patch[$field] = $fields[$field];
                }
            }
            if (isset($fields['monthly_budget'])) {
                $patch['monthly_budget'] = (int) $fields['monthly_budget'];
            }
            $pilot = $fields['pilot'] ?? [];
            $permitted = [];
            foreach ($languages as $language) {
                foreach (Engine::KINDS as $kind) {
                    $permitted[] = $language.'|'.$kind;
                }
            }
            foreach ($fields['purposes'] ?? [] as $name) {
                $patch[$name] = true;
            }
            if (array_diff($pilot, $permitted) || ($patch['publish'] && ! $patch['generate']) || ($patch['approve'] && ! $patch['review']) ||
                (($patch['publish'] || $patch['approve']) && ! $pilot) || (($patch['review'] || $patch['generate']) && ! $languages)) {
                throw ValidationException::withMessages(['pilot' => __('automation.controls_error')]);
            }
            $patch += ['languages' => json_encode($languages), 'pilot' => json_encode($pilot), 'generation_budget' => (int) $fields['generation_budget'], 'review_budget' => (int) $fields['review_budget']];
        }
        DB::transaction(function () use ($data, $patch, $stop, $request) {
            $current = $this->lock($request, $stop ? null : (int) $data['version']);
            DB::table('automation_controls')->where('id', 1)->update($patch + ['version' => $current->version + 1, 'updated_at' => now()]);
            ModerationAudit::query()->create(['actor_user_id' => $request->user()->id, 'target_type' => 'site_setting', 'target_key' => 'automation',
                'grant_snapshot' => ['role' => 'admin', 'locale' => '*', 'configuration' => $patch], 'decision' => $stop ? 'automation_stop' : 'automation_change',
                'previous_state' => 'version_'.$current->version, 'new_state' => 'version_'.($current->version + 1), 'request_id' => (string) Str::uuid(), 'created_at' => now()]);
        }, (int) config('database.transaction_retries'));

        return redirect()->route('moderation.automation', ['locale' => $locale, 'section' => 'settings'], 303)->with('status', __('moderation.settings_saved'));
    }

    public function draft(Request $request, string $locale, Studio $studio)
    {
        $data = $request->validate(['action' => 'required|in:publish,skip,withdraw,batch', 'id' => 'required_unless:action,batch|integer|min:1', 'batch' => 'required_if:action,batch|uuid', 'confirm' => 'accepted_if:action,withdraw,batch,publish',
            'assessment' => ['nullable', 'string', 'prohibited_unless:action,publish,skip', Rule::in(Studio::ASSESSMENTS)],
            'language' => ['required', 'string', Rule::in(array_keys($this->languages()))]]);
        if (isset($data['assessment']) && ($data['action'] === 'publish') !== ($data['assessment'] === 'natural')) {
            throw ValidationException::withMessages(['assessment' => __('ai_budget.editor').' · '.__('ai_budget.'.$data['assessment'])]);
        }
        $ok = $data['action'] === 'batch' ? $studio->withdrawBatch($request->user(), $data['batch']) > 0 : $studio->decide($request->user(), (int) $data['id'], $data['action'], $data['assessment'] ?? null);
        abort_unless($ok, 409);

        return redirect()->route('moderation.automation', ['locale' => $locale, 'section' => 'drafts', 'language' => $data['language'], 'state' => in_array($data['action'], ['withdraw', 'batch']) ? 'published' : 'draft'], 303)->with('status', __('moderation.decision_saved'));
    }

    public function sample(Request $request, string $locale, int $id)
    {
        ReviewMonitor::clearSample($request->user(), $id);

        return redirect()->route('moderation.automation', ['locale' => $locale, 'section' => 'review', 'state' => 'sample'] + $request->only(['language', 'kind']), 303)->with('status', __('moderation.decision_saved'));
    }
}
