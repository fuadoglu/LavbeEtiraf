<?php

namespace App\Http\Controllers;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ConfessionContinuation;
use App\Support\Analytics\ExternalTags;
use App\Support\Analytics\PublicTraffic;
use App\Support\Analytics\UniqueReadCounter;
use App\Support\Http\ResponseHeaders;
use App\Support\Lavbe\ConfessionRecommendations;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\RoutePatterns;
use App\Support\Lavbe\SearchDescription;
use App\Support\Lavbe\Subtopics;
use App\Support\Participation\ParticipationService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\View\View;
use Symfony\Component\HttpFoundation\Response;

class PublicConfessionController extends Controller
{
    // A page may remain open long after the reader or operator changed their preferences.
    public function adCheck(Request $request, string $locale, string $publicId, LocaleRegistry $locales, ExternalTags $tags): Response
    {
        if (! $tags->enabled() || $request->cookie(ExternalTags::ADS_COOKIE) !== 'accepted') {
            return response('', 404);
        }
        $story = Confession::query()->public()->where('public_id', $publicId)
            ->where('locale', $locales->contentCode($locale))->first();
        $slot = $story ? $tags->adSlot($request, $story, app(GuestConfessionController::class)->canManage($request, $story)) : null;

        return response('', $slot && $request->header('X-Ad-Version') === $slot['version'] ? 204 : 404);
    }

    public function show(Request $request, string $locale, string $publicId, LocaleRegistry $locales, ParticipationService $participation, UniqueReadCounter $readCounter, ConfessionRecommendations $recommendations): Response|View
    {
        $localeRecord = $locales->bySegment($locale);
        abort_unless($localeRecord, 404);

        $confession = Confession::query()->with('publicRevision')->withPublicActivity()
            ->where('public_id', $publicId)
            ->where('locale', app(LocaleRegistry::class)->contentCode($locale))
            ->where(fn (Builder $query) => $query->published()->orWhere('confessions.status', 'deleted'))
            ->first();

        if ($confession?->status === 'deleted') {
            abort_if($confession->ever_public, 410);
            abort(404);
        }

        abort_unless(
            $confession
            && $confession->publicRevision?->status === 'approved'
            && (int) $confession->publicRevision->confession_id === (int) $confession->id,
            404,
        );

        $path = '/'.$locale.'/confession/'.$confession->public_id;
        $canonical = rtrim((string) config('app.url'), '/').$path;
        $revision = $confession->publicRevision;
        $description = SearchDescription::fromApprovedText($revision->body);
        $category = $locales->category((string) $revision->category_key);
        $topics = app(Subtopics::class);
        $key = $category ? $topics->publicKey($confession) : null;
        $subtopic = $key ? [
            'name' => $topics->label($revision->category_key, $key, $localeRecord['code']),
            'item' => rtrim((string) config('app.url'), '/').route('subtopic.show', [
                'locale' => $locale, 'category' => $revision->category_key, 'subtopic' => $key,
            ], false),
        ] : null;
        $threadPublicId = $request->query('thread');
        $threadRoot = is_string($threadPublicId) && preg_match('/^'.RoutePatterns::UUID_V4.'$/D', $threadPublicId)
            ? ConfessionComment::query()->publicApproved()->where('confession_id', $confession->id)
                ->whereNull('parent_comment_id')->where('public_id', $threadPublicId)->first()
            : null;
        // Only carry valid discussion state forward, never tracking or arbitrary query data.
        $pages = array_intersect_key($request->query(), array_flip(['comments_page', 'continuations_page']));
        $thread = $threadRoot ? ['thread' => $threadRoot->public_id] : [];
        $threadReplies = $threadRoot
            ? ConfessionComment::query()->publicApproved()->where('parent_comment_id', $threadRoot->id)->with([
                'publicRevision', 'response.publicRevision', 'ownership',
            ])->orderBy('published_at')->orderBy('id')
                ->paginate((int) config('lavbe.pagination.comment_replies'), ['*'], 'reply_page')
                ->appends($pages + $thread)
            : null;
        abort_if($threadReplies && $threadReplies->currentPage() > $threadReplies->lastPage(), 404);
        $comments = ConfessionComment::query()->publicApproved()->with([
            'publicRevision', 'response.publicRevision', 'ownership',
            'replies' => fn ($query) => $query->publicApproved()->with(['publicRevision', 'response.publicRevision', 'ownership'])
                ->orderBy('published_at')->orderBy('id')->limit((int) config('lavbe.pagination.comment_reply_preview')),
        ])->where('confession_id', $confession->id)->whereNull('parent_comment_id')
            ->orderBy('published_at')->orderBy('id')
            ->paginate((int) config('lavbe.pagination.comments'), ['*'], 'comments_page')
            ->appends($pages);
        abort_if($comments->currentPage() > $comments->lastPage(), 404);
        $replyCounts = DB::table('confession_comments as replies')
            ->join('confession_comment_revisions as revisions', function ($join): void {
                $join->on('revisions.id', '=', 'replies.public_revision_id')
                    ->on('revisions.comment_id', '=', 'replies.id')
                    ->where('revisions.status', 'approved');
            })
            ->whereIn('replies.parent_comment_id', $comments->pluck('id'))
            ->where('replies.status', 'public')
            ->groupBy('replies.parent_comment_id')
            ->selectRaw('replies.parent_comment_id, COUNT(*) AS aggregate')
            ->pluck('aggregate', 'parent_comment_id');
        $visibleComments = collect();
        foreach ($comments as $comment) {
            $comment->setAttribute('public_replies_count', (int) ($replyCounts[$comment->id] ?? 0));
            $visibleComments->push($comment);
            foreach ($comment->replies as $reply) {
                $visibleComments->push($reply);
            }
            $this->clearStaleResponseRevision($comment);
            foreach ($comment->replies as $reply) {
                $this->clearStaleResponseRevision($reply);
            }
        }
        if ($threadReplies) {
            foreach ($threadReplies as $reply) {
                $visibleComments->push($reply);
                $this->clearStaleResponseRevision($reply);
            }
        }
        $ownedCommentIds = $visibleComments->filter(fn (ConfessionComment $comment): bool => $participation->ownsComment($request, $comment))
            ->pluck('id')->all();
        $reactedCommentIds = $participation->activeCommentReactionIds($request, $confession, $visibleComments->pluck('id')->all());
        $continuations = ConfessionContinuation::query()->with('publicRevision')
            ->where('confession_id', $confession->id)
            ->where('status', 'public')
            ->whereNotNull('published_at')
            ->whereHas('publicRevision', fn ($query) => $query->where('status', 'approved')
                ->whereColumn('confession_continuation_revisions.continuation_id', 'confession_continuations.id'))
            ->orderBy('published_at')->orderBy('id')
            ->paginate((int) config('lavbe.pagination.continuations'), ['*'], 'continuations_page')
            ->appends($pages + $thread + ($threadRoot ? $request->only('reply_page') : []));
        abort_if($continuations->currentPage() > $continuations->lastPage(), 404);
        $ownerCanParticipate = app(GuestConfessionController::class)->canManage($request, $confession);
        $pendingResponses = $ownerCanParticipate
            ? DB::table('comment_response_revisions as versions')
                ->join('comment_responses as replies', 'replies.id', '=', 'versions.response_id')
                ->whereIn('replies.comment_id', $visibleComments->pluck('id'))
                ->where('versions.status', 'pending')
                ->get(['replies.comment_id', 'versions.id', 'versions.body'])->keyBy('comment_id')
            : collect();
        $hasSupported = $participation->hasSupport($request, $confession);
        $readerCookie = $readCounter->record($request, $confession);
        $recommended = $recommendations->for($request, $confession, (string) $revision->category_key);

        $tags = app(ExternalTags::class);
        $adSlot = $tags->adSlot($request, $confession, $ownerCanParticipate);
        $storyMeasurementId = ! $confession->reviews_open && ! $ownerCanParticipate ? $tags->analytics($request) : null;
        $hasExternalTags = $adSlot !== null || $storyMeasurementId !== null;
        $response = response()->view('confessions.public', compact('storyMeasurementId', 'hasExternalTags', 'adSlot', 'pages', 'confession', 'revision', 'canonical', 'description', 'category', 'subtopic', 'localeRecord', 'comments', 'continuations', 'ownerCanParticipate', 'pendingResponses', 'hasSupported', 'ownedCommentIds', 'recommended', 'threadRoot', 'threadPublicId', 'threadReplies', 'reactedCommentIds'))
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_INDEX)
            ->header('Referrer-Policy', ResponseHeaders::REFERRER_NO_REFERRER)
            ->header('X-Content-Type-Options', ResponseHeaders::CONTENT_TYPE_OPTIONS_NOSNIFF);

        $tags->countResponse($request, $confession, $ownerCanParticipate, $adSlot !== null);
        if (! $ownerCanParticipate) {
            PublicTraffic::record($request, 'story', $adSlot !== null);
        }

        return $readerCookie ? $response->withCookie($readerCookie) : $response;
    }

    private function clearStaleResponseRevision(ConfessionComment $comment): void
    {
        $response = $comment->response;
        if ($response && (int) ($response->publicRevision?->response_id ?? 0) !== (int) $response->id) {
            $response->setRelation('publicRevision', null);
        }
    }
}
