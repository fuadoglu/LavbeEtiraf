import type { Child } from "hono/jsx";
import { ReportFields } from "./report";
import { completedStaffDraft } from "./staff-draft";
import { recordStory } from "./ads-check";
import { countRead } from "./consent";
import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import catalog from "../.generated/catalog.json";
import {
    lang,
    visible,
    submissionKind,
    type Bindings,
    type Language,
} from "./data";
import {
    description,
    detailQueries,
    discussionQuery,
    pages,
    selectCandidates,
    type ReaderStory,
    type Comment,
    type Candidate,
    type History,
} from "./detail-data";
import { Icon } from "./feed";
import { Page, type Metadata } from "./view";
import { Support, supportState } from "./support";
import { Pagination } from "./search-page";
import { grants } from "./grants";
import { csrfToken, sessionHash, digest } from "./session";
import {
    comments,
    Discussion,
    DateLabel,
    Lines,
    authorState,
    Continuation,
} from "./comment";

type Env = { Bindings: Bindings; Variables: { now: string } };
export const detail = new Hono<Env>();
detail.route("/", comments);

// Keep only bounded, opaque IDs in an encrypted browser-session cookie. All picks
// come from the current public query, including repeats after a withdrawal.
async function recommend(
    c: Context<Env>,
    story: ReaderStory,
    l: Language,
    pool: Candidate[],
) {
    const history: History = new Map();
    const agent = [c.req.header("Purpose"), c.req.header("Sec-Purpose")].join(
        " ",
    );
    if (
        (c.env.PRODUCTION &&
            getCookie(c, "__Host-lavbe-suggestions") !== "accepted") ||
        !c.env.TEST_KEY ||
        c.req.method !== "GET" ||
        /prefetch|prerender/i.test(agent)
    )
        return selectCandidates(pool, story, l, history);
    const name = "__Host-lavbe-recent",
        cookie = getCookie(c, name),
        encoder = new TextEncoder();
    const material = await crypto.subtle.digest(
        "SHA-256",
        encoder.encode(name + ":" + c.env.TEST_KEY),
    );
    const key = await crypto.subtle.importKey(
        "raw",
        material,
        "AES-GCM",
        false,
        ["encrypt", "decrypt"],
    );
    if (cookie && cookie.length <= 3800) {
        try {
            const data = Uint8Array.from(atob(cookie), (v) => v.charCodeAt(0));
            const clear = await crypto.subtle.decrypt(
                { name: "AES-GCM", iv: data.slice(0, 12) },
                key,
                data.slice(12),
            );
            for (const [source, ids] of JSON.parse(
                new TextDecoder().decode(clear),
            ))
                history.set(source, ids);
        } catch {
            history.clear();
        }
    }
    const selection = selectCandidates(pool, story, l, history);
    history.delete(String(story.id));
    history.set(
        String(story.id),
        selection.map((v) => String(v.id)),
    );
    const recent = [...history].slice(-l.detail.history);
    let bytes = encoder.encode(JSON.stringify(recent));
    while (bytes.length > 2700 && recent.length > 1) {
        recent.shift();
        bytes = encoder.encode(JSON.stringify(recent));
    }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const box = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        bytes,
    );
    const value = btoa(String.fromCharCode(...iv, ...new Uint8Array(box)));
    setCookie(c, name, value, {
        secure: true,
        httpOnly: true,
        sameSite: "Strict",
        path: "/",
    });
    return selection;
}

function Prose({ body }: { body: string }) {
    const paragraphs = body
        .replace(/\r\n?/g, "\n")
        .trim()
        .split(/\n(?:[^\S\n]*\n)+/u);
    return (
        <div class="confession-body">
            {paragraphs.filter(Boolean).map((p) => (
                <p>
                    <Lines text={p} />
                </p>
            ))}
        </div>
    );
}
function Stats({
    reads,
    counted,
    count,
    l,
}: {
    reads: string | number;
    counted: number;
    count: number;
    l: Language;
}) {
    const d = l.detail;
    return (
        <div class="story-stats confession-stats">
            {(
                [
                    ["eye", d.unique_reads, reads],
                    ["message-circle", d.public_comments, counted],
                    ["heart", d.support_count, count],
                ] as const
            ).map(([icon, label, n]) => {
                const number = BigInt(n).toLocaleString("en-US"),
                    aria = label.replace(":count", number);
                const body = (
                    <>
                        <Icon name={icon} cls="icon-small" />
                        <span aria-hidden="true">{number}</span>
                    </>
                );
                return icon === "message-circle" ? (
                    <a
                        class="story-stat story-stat-link"
                        href="#comments"
                        aria-label={aria}
                    >
                        {body}
                    </a>
                ) : (
                    <span
                        class="story-stat"
                        role="img"
                        aria-label={aria}
                        data-support-stat={icon === "heart" ? "" : undefined}
                    >
                        {body}
                    </span>
                );
            })}
        </div>
    );
}
function ReportDialog({
    id,
    title,
    close,
    children,
}: {
    id: string;
    title: string;
    close: string;
    children: Child;
}) {
    return (
        <dialog id={id} class="dialog" aria-labelledby={id + "-title"}>
            <div class="dialog-panel">
                <header class="dialog-header">
                    <h2 id={id + "-title"}>{title}</h2>
                    <button
                        type="button"
                        class="icon-button"
                        data-dialog-close=""
                        aria-label={close}
                    >
                        <Icon name="x" />
                    </button>
                </header>
                <div class="dialog-content">{children}</div>
            </div>
        </dialog>
    );
}
function Controls({
    l,
    base,
    id,
    csrf,
    active,
    count,
    title,
    canonical,
    inlineReports,
}: {
    l: Language;
    base: string;
    id: string;
    csrf: string;
    active: boolean;
    count: number;
    title: string;
    canonical: string;
    inlineReports: boolean;
}) {
    const d = l.detail,
        community = base + "/report/confession/" + id,
        legal = base + "/legal/report/confession/" + id;
    const dialog = "confession-report-options-dialog";
    const choices = [
        {
            channel: "community",
            id: "confession-report-dialog",
            href: community,
            label: d.community_title,
            icon: "message-circle",
        },
        {
            channel: "legal",
            id: "confession-legal-dialog",
            href: legal,
            label: d.legal_title,
            icon: "triangle-alert",
        },
    ] as const;
    return (
        <div
            class="confession-controls"
            data-share-control=""
            data-nosnippet=""
        >
            <div class="confession-actions">
                <Support {...{ l, base, id, csrf, active, count }} />
                <button
                    class="button button-secondary"
                    type="button"
                    data-share-button=""
                    data-share-title={title}
                    data-share-url={canonical}
                    data-copied-label={d.share_copied}
                    data-copy-hint={d.share_copy_hint}
                >
                    <Icon name="share-2" cls="icon-small" />
                    <span>{d.share_confession}</span>
                </button>
                <a
                    class="button button-secondary confession-report-button"
                    href={community}
                    data-dialog-open={dialog}
                >
                    <Icon name="triangle-alert" cls="icon-small" />
                    <span>{d.report_action}</span>
                </a>
            </div>
            <span
                class="muted"
                data-share-status=""
                role="status"
                aria-live="polite"
            ></span>
            <label class="share-fallback" data-share-fallback="" hidden>
                <span>{d.share_copy_hint}</span>
                <input
                    type="url"
                    readonly
                    value={canonical}
                    data-share-url-field=""
                />
            </label>
            <noscript>
                <label class="share-fallback">
                    <span>{d.share_copy_hint}</span>
                    <input type="url" readonly value={canonical} />
                </label>
                <div class="report-nojs-links">
                    <a href={community}>{d.community_title}</a>
                    <a href={legal}>{d.legal_title}</a>
                </div>
            </noscript>
            <ReportDialog id={dialog} title={d.report_action} close={d.close}>
                <nav class="report-choice-actions" aria-label={d.report_action}>
                    {choices.map((choice) => (
                        <a
                            class="button button-secondary"
                            href={choice.href}
                            data-dialog-open={
                                inlineReports ? choice.id : undefined
                            }
                        >
                            <Icon name={choice.icon} cls="icon-small" />
                            {choice.label}
                        </a>
                    ))}
                </nav>
            </ReportDialog>
            {inlineReports &&
                choices.map((choice) => (
                    <ReportDialog
                        id={choice.id}
                        title={choice.label}
                        close={d.close}
                    >
                        <p>
                            {l.report.target_confession}: <bdi>{title}</bdi>
                        </p>
                        <ReportFields
                            l={l}
                            base={base}
                            channel={choice.channel}
                            suffix={"/confession/" + encodeURIComponent(id)}
                            csrf={csrf}
                        />
                    </ReportDialog>
                ))}
        </div>
    );
}

detail.get("/:locale/confession/:id", async (c) => {
    const l = lang(c.req.param("locale"));
    const { origin, searchParams, pathname } = new URL(c.req.url),
        page = pages(searchParams);
    if (!l || !page) return c.notFound();
    const now = c.get("now"),
        db = c.env.DB;
    const story = await db
        .prepare(
            "SELECT stories.*, " +
                submissionKind("stories") +
                " AS submission_kind FROM stories WHERE locale=? AND public_id=? AND ((" +
                visible +
                ") OR (status='deleted' AND ever_public=1))",
        )
        .bind(l.code, c.req.param("id"), now)
        .first<ReaderStory>();
    if (!story) return c.notFound();
    if (story.status === "deleted")
        return c.html(
            <Page
                language={l}
                title={l.gone}
                heading={l.gone}
                csrf={csrfToken(c)}
                origin={origin}
                rows={[]}
            />,
            410,
        );
    const session = await sessionHash(c, c.req.method === "GET");
    const credentials = await grants(c);
    const batch = await db.batch(
        detailQueries(db, now, l, story.id, story.category_key, page, {
            session: session ?? null,
            comments: credentials.comments,
        }),
    );
    const d = l.detail,
        counts = batch[0]!.results[0] as {
            roots: number;
            counted: number;
            series: number;
        };
    const commentsLast = Math.max(1, Math.ceil(counts.roots / d.comments)),
        seriesLast = Math.max(1, Math.ceil(counts.series / d.continuations));
    const thread = batch[4]?.results[0] as { n: number } | undefined;
    if (
        (searchParams.has("reply_page") && !thread) ||
        page.comments_page > commentsLast ||
        page.continuations_page > seriesLast ||
        (thread &&
            page.reply_page > Math.max(1, Math.ceil(thread.n / d.replies)))
    )
        return c.notFound();
    if (!thread) delete page.thread;
    const continuations = batch[1]!.results as {
        body: string;
        published_at: string;
    }[];
    const roots = batch[2]!.results as Comment[],
        replies = (batch[5]?.results ?? []) as Comment[];
    const pool = batch[3]!.results as Candidate[];
    story.unique_read_count = await countRead(c, story);
    const [{ active, count }, author] = await Promise.all([
        supportState(c, story.public_id),
        authorState(c, story, roots, replies),
    ]);
    const recommended = await recommend(c, story, l, pool);
    const base = origin + "/" + l.segment,
        canonical = base + "/confession/" + story.public_id;
    const sourceLabel =
        l.automation[`submission_${story.submission_kind ?? "unknown"}`];
    const excerpt = description(story.body, catalog.excerpt);
    const title =
        story.title ||
        Array.from(excerpt).slice(0, d.titleLength).join("") ||
        d.untitled_confession;
    const cat = story.category_key,
        category = l.categories[cat],
        topicURL = base + "/topics/" + cat;
    const sub = story.subtopic ?? undefined,
        topic = sub ? category?.subtopics[sub] : undefined;
    const scene =
        Number.parseInt((await digest(story.public_id)).slice(0, 6), 16) % 9;
    const csrf = csrfToken(c);
    const meta: Metadata = {
        language: l,
        origin,
        url: canonical,
        title,
        story,
        index: true,
        alternates: [],
        description: excerpt,
        cat,
        sub,
    };
    const cleared = await completedStaffDraft(c);
    const content = (
        <article
            class="confession-detail"
            aria-labelledby="confession-title"
            data-clear-confession-draft={cleared?.scope}
            data-submission={cleared?.submission}
        >
            <nav class="confession-breadcrumb" aria-label={l.ui.breadcrumb}>
                <a href={base}>{l.title}</a>
                {category && (
                    <>
                        <span aria-hidden="true">›</span>
                        <a href={topicURL}>
                            <Icon name={category.icon} cls="icon-small" />
                            {category.label}
                        </a>
                    </>
                )}
                {topic && (
                    <>
                        <span aria-hidden="true">›</span>
                        <a href={topicURL + "/" + sub}>{topic.label}</a>
                    </>
                )}
            </nav>
            <header class="page-heading confession-heading">
                <h1 id="confession-title">{title}</h1>
                <div class="confession-author-meta">
                    <span
                        class="valley-mark"
                        data-scene={scene}
                        aria-hidden="true"
                    ></span>
                    <div>
                        <bdi>
                            {story.author_display_name || story.author_alias}
                        </bdi>
                        <DateLabel l={l} value={story.published_at} />
                        <span data-nosnippet="">
                            <a
                                class="story-submission"
                                href={base + "/editorial-policy"}
                                aria-label={
                                    sourceLabel +
                                    " · " +
                                    l.publisher["editorial-policy"].title
                                }
                            >
                                {sourceLabel}
                            </a>
                        </span>
                    </div>
                </div>
            </header>
            <div class="confession-text">
                <Prose body={story.body} />
                <Stats
                    l={l}
                    reads={story.unique_read_count}
                    counted={counts.counted}
                    count={count}
                />
            </div>
            {continuations.length > 0 && (
                <section
                    class="participation-section confession-continuations"
                    aria-labelledby="continuation-heading"
                >
                    <h2 id="continuation-heading">{d.continuation_heading}</h2>
                    {continuations.map((row) => (
                        <article class="participation-card">
                            <Prose body={row.body} />
                            <p class="muted">
                                <DateLabel l={l} value={row.published_at} />
                            </p>
                        </article>
                    ))}
                    <Pagination
                        l={l}
                        page={page.continuations_page}
                        last={seriesLast}
                        href={(n) =>
                            canonical +
                            discussionQuery({
                                ...page,
                                continuations_page: n,
                            }) +
                            "#continuation-heading"
                        }
                    />
                </section>
            )}
            <Controls
                {...{
                    l,
                    base,
                    id: story.public_id,
                    csrf,
                    active,
                    count,
                    // Keep sensitive fields on dedicated first-party routes in tag-enabled profiles.
                    inlineReports: !c.env.TEST_TAGS,
                    title,
                    canonical,
                }}
            />
            {!!story.reviews_open && (
                <a
                    class="comment-jump"
                    href="#comment-body-new"
                    data-nosnippet=""
                >
                    <Icon name="pen-line" cls="icon-small" />
                    {d.comment_label}
                </a>
            )}
            {(recommended.length > 0 || category) && (
                <section
                    class="participation-section recommended-stories"
                    aria-labelledby="recommended-heading"
                    data-nosnippet=""
                >
                    <h2 id="recommended-heading">{d.recommended_heading}</h2>
                    <ul class="recommended-story-list">
                        {recommended.map((row) => (
                            <li>
                                <a
                                    class="recommended-story-link"
                                    href={base + "/confession/" + row.public_id}
                                >
                                    <span>
                                        {row.title || d.untitled_confession}
                                    </span>
                                    <Icon name="arrow-left" cls="icon-small" />
                                </a>
                            </li>
                        ))}
                        {category && recommended.length < d.recommendations && (
                            <li>
                                <a
                                    class="recommended-topic-link"
                                    href={topicURL}
                                >
                                    {category.label}
                                </a>
                            </li>
                        )}
                    </ul>
                </section>
            )}
            <Discussion
                {...{
                    l,
                    base,
                    csrf,
                    story,
                    canonical,
                    page,
                    roots,
                    replies,
                    commentsLast,
                    author,
                }}
            />
            {author && <Continuation {...{ l, csrf, canonical }} />}
        </article>
    );
    c.header("X-Robots-Tag", "index, follow");
    const analytics = await recordStory(
        c,
        l,
        story,
        !!(
            author ||
            counts.roots ||
            counts.series ||
            replies.length ||
            page.thread
        ),
        !!author,
    );
    return c.html(
        <Page
            analytics={analytics}
            language={l}
            origin={origin}
            title={title}
            heading={title}
            rows={[]}
            meta={meta}
            content={content}
            returnTo={pathname}
            csrf={csrf}
        />,
    );
});
