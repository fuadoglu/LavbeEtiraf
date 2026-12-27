import { description } from "./detail-data";
import { Pagination } from "./search-page";
import { Banner } from "./consent";
import type { Child } from "hono/jsx";
import { Feed, ReaderHeader, Icon } from "./feed";
import { query } from "./navigation";
import assets from "../.generated/assets.json";
import { raw } from "hono/html";
import catalog from "../.generated/catalog.json";
import { iso, languages, type Language, type Story, type Topic } from "./data";
import { preview } from "./search";
type Context = { language: Language; origin: string };
export type Metadata = Context & {
    title: string;
    description: string;
    url: string;
    story?: Story;
    cat?: string;
    sub?: string;
    index: boolean;
    alternates: { path: string; code: string }[];
    next?: string;
};
function Structured({
    title,
    url,
    origin,
    language: l,
    story,
    cat,
    sub,
}: Metadata) {
    const base = origin + "/" + l.segment,
        topic = cat ? l.categories[cat] : undefined;
    const trail = [[l.title, base]];
    if (topic) trail.push([topic.label, base + "/topics/" + cat]);
    if (topic && sub && topic.subtopics[sub])
        trail.push([
            topic.subtopics[sub].label,
            base + "/topics/" + cat + "/" + sub,
        ]);
    if (story) trail.push([title, url]);
    const data = {
        "@context": "https://schema.org",
        "@type": story ? "WebPage" : "CollectionPage",
        name: title,
        url,
        inLanguage: l.code,
        ...(story
            ? {
                  datePublished: iso(story.published_at),
                  dateModified: iso(
                      story.public_updated_at ?? story.published_at,
                  ),
              }
            : {}),
        breadcrumb: {
            "@type": "BreadcrumbList",
            itemListElement: trail.map(([name, item], i) => ({
                "@type": "ListItem",
                position: i + 1,
                name,
                item,
            })),
        },
    };
    return (
        <script type="application/ld+json">
            {raw(
                JSON.stringify(data)
                    .replaceAll("<", "\\u003c")
                    .replaceAll(">", "\\u003e")
                    .replaceAll("&", "\\u0026"),
            )}
        </script>
    );
}
function Meta(m: Metadata) {
    const { language: l, title, description, url, story, origin } = m;
    const locale = l.code.includes("-")
        ? l.code.replace("-", "_")
        : l.code + "_" + l.flag;
    const tags = {
        type: story ? "article" : "website",
        title,
        description,
        url,
        locale,
        site_name: catalog.site,
        image: origin + "/" + catalog.image.path,
        "image:width": catalog.image.width,
        "image:height": catalog.image.height,
        "image:alt": catalog.site,
    };
    return (
        <>
            <meta name="description" content={description} />
            <link rel="canonical" href={url} />
            {Object.entries(tags).map(([k, v]) => (
                <meta property={"og:" + k} content={String(v)} />
            ))}
            <meta name="twitter:card" content="summary" />
            {story &&
                ["published", "modified"].map((key) => (
                    <meta
                        property={"article:" + key + "_time"}
                        content={iso(
                            key === "modified"
                                ? (story.public_updated_at ??
                                      story.published_at)
                                : story.published_at,
                        )}
                    />
                ))}
            {!m.index && <meta name="robots" content="noindex,follow" />}
            {m.index && (story || (m.sub && !url.includes("?"))) && (
                <Structured {...m} />
            )}
            {m.alternates.map((a) => (
                <link
                    rel="alternate"
                    hreflang={a.code}
                    href={origin + a.path}
                />
            ))}
            {m.next && <link rel="next" href={m.next} />}
        </>
    );
}
export async function Byline({
    r,
    l,
    base,
    cat,
    sort,
}: {
    r: Story;
    l: Language;
    base: string;
    cat?: string;
    sort?: string;
}) {
    const digest = new Uint8Array(
        await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(r.public_id),
        ),
    );
    const scene = (digest[0]! * 65536 + digest[1]! * 256 + digest[2]!) % 9;
    const topic = l.categories[r.category_key];
    const time = iso(r.published_at);
    const label =
        Number(time.slice(8, 10)) +
        " " +
        l.months[Number(time.slice(5, 7)) - 1] +
        " " +
        time.slice(0, 4);
    return (
        <header class="story-meta">
            <div class="story-byline">
                <span
                    class="valley-mark"
                    data-scene={scene}
                    aria-hidden="true"
                ></span>
                <div>
                    <bdi class="story-author">{r.author_alias}</bdi>
                    <time datetime={time} lang={l.code}>
                        {label}
                    </time>
                    <span class="story-submission" data-nosnippet="">
                        {l.automation[`submission_${r.submission_kind ?? "unknown"}`]}
                    </span>
                </div>
            </div>
            {topic && cat !== r.category_key && (
                <a
                    class="story-topic"
                    data-topic={r.category_key}
                    href={
                        base +
                        "/topics/" +
                        r.category_key +
                        query(sort ?? "new", 1)
                    }
                >
                    <Icon name={topic.icon} cls="icon-small" />
                    {topic.label}
                </a>
            )}
        </header>
    );
}
function Activity({ l, r }: { l: Language; r: Story }) {
    const counts = [
        ["eye", l.detail.unique_reads, r.unique_read_count ?? 0],
        [
            "message-circle",
            l.detail.public_comments,
            r.public_comment_count ?? 0,
        ],
        ["heart", l.detail.support_count, r.active_supports],
    ] as const;
    const stats = counts.filter(([, , value]) => Number(value) > 0);
    if (!r.has_continuation && !stats.length) return null;
    return (
        <footer class="story-card-footer">
            {!!r.has_continuation && (
                <span class="story-activity">
                    <Icon name="message-circle" cls="icon-small" />
                    {l.participation.has_continuation}
                </span>
            )}
            {!!stats.length && (
                <div class="story-stats">
                    {stats.map(([icon, label, count]) => {
                        const number = BigInt(count).toLocaleString("en-US");
                        return (
                            <span
                                class="story-stat"
                                role="img"
                                aria-label={label.replace(":count", number)}
                                data-support-stat={
                                    icon === "heart" ? "" : undefined
                                }
                            >
                                <Icon name={icon} cls="icon-small" />
                                <span aria-hidden="true">{number}</span>
                            </span>
                        );
                    })}
                </div>
            )}
        </footer>
    );
}

export function Cards({
    language: l,
    origin,
    rows,
    search,
    cat,
    sort,
    notice,
}: {
    notice?: Child;
    language: Language;
    origin: string;
    rows: Story[];
    search?: string;
    cat?: string;
    sort?: string;
}) {
    const base = origin + "/" + l.segment;
    return (
        <>
            {rows.map((r, index) => {
                const match = search
                    ? preview(r.body, search, l.code, catalog.excerpt)
                    : null;
                return (
                    <>
                        <article class="story-card" lang={r.locale}>
                            <Byline
                                r={r}
                                l={l}
                                base={base}
                                cat={cat}
                                sort={sort}
                            />
                            <h2 class="story-title">
                                <a
                                    href={
                                        origin +
                                        "/" +
                                        (languages.find(
                                            (x) => x.code === r.locale,
                                        )?.segment ?? l.segment) +
                                        "/confession/" +
                                        r.public_id
                                    }
                                >
                                    <span>
                                        {r.title ||
                                            l.detail.untitled_confession}
                                    </span>
                                </a>
                            </h2>
                            <p
                                class={
                                    match
                                        ? "story-excerpt search-match-excerpt"
                                        : "story-excerpt"
                                }
                            >
                                {match ? (
                                    <>
                                        {match.before}
                                        <mark>{match.match}</mark>
                                        {match.after}
                                    </>
                                ) : (
                                    description(r.body, catalog.excerpt)
                                )}
                            </p>
                            <div class="story-end">
                                <span class="story-open" aria-hidden="true">
                                    {l.ui.read}
                                    <Icon name="arrow-left" cls="icon-small" />
                                </span>
                                <Activity l={l} r={r} />
                            </div>
                        </article>
                        {index === Math.min(1, rows.length - 1) && notice}
                    </>
                );
            })}
        </>
    );
}
type Props = Context & {
    csrf?: string;
    editing?: boolean;
    returnTo?: string;
    content?: Child;
    iconName?: string;
    title: string;
    heading: string;
    rows: Story[];
    search?: string;
    sort?: string;
    available?: string[];
    topicCounts?: ReadonlyMap<string, number>;
    topicTotal?: number;
    page?: number;
    lastPage?: number;
    meta?: Metadata;
    analytics?: Child;
};
export function Page({
    language: l,
    title,
    heading,
    rows,
    meta,
    analytics,
    origin,
    search,
    csrf,
    editing = false,
    returnTo,
    content: custom,
    iconName,
    sort,
    available = [],
    topicCounts,
    topicTotal,
    page = 1,
    lastPage = 1,
}: Props) {
    const base = origin + "/" + l.segment;
    const inFeed = !!meta && !!sort && custom == null;
    const notice = <Banner l={l} />;
    const content = (
        <>
            {" "}
            {meta?.story ? (
                <article class="story-card" lang={l.code}>
                    <p>{meta.story.body}</p>
                </article>
            ) : (
                <Cards
                    language={l}
                    origin={origin}
                    rows={rows}
                    notice={inFeed ? notice : undefined}
                    search={search}
                    cat={meta?.cat}
                    sort={sort}
                />
            )}
        </>
    );
    const categoryIcon = meta?.cat ? l.categories[meta.cat]?.icon : undefined;
    const icon =
        iconName ??
        categoryIcon ??
        (search !== undefined
            ? "search"
            : sort === "weekly"
              ? "calendar-days"
              : sort === "popular"
                ? "flame"
                : undefined);
    const directory = categoryIcon ? "category-favicons" : "page-favicons";
    return (
        <>{raw("<!doctype html>")}<html data-theme="day" lang={l.code} dir={l.dir}>
            <head>
                <meta charset="utf-8" />
                <meta
                    name="viewport"
                    content="width=device-width,initial-scale=1"
                />
                <link
                    rel="manifest"
                    href={origin + "/" + l.segment + "/manifest.webmanifest"}
                />
                <link
                    rel="apple-touch-icon"
                    href={origin + "/icons/lavbe-feather-192.png"}
                />
                <link
                    rel="icon"
                    type="image/png"
                    sizes={icon ? "32x32" : "192x192"}
                    href={
                        origin +
                        "/icons/" +
                        (icon
                            ? directory + "/" + icon + ".png"
                            : "lavbe-feather-192.png")
                    }
                />
                <link
                    rel="icon"
                    sizes="any"
                    type="image/svg+xml"
                    href={
                        origin +
                        "/icons/" +
                        (icon ? "lucide/" + icon + ".svg" : "lavbe-feather.svg")
                    }
                />
                <meta
                    name="theme-color"
                    content={catalog.theme.day.page}
                    data-day={catalog.theme.day.page}
                    data-night={catalog.theme.night.page}
                />
                <meta name="color-scheme" content="light dark" />
                {l.code !== "ja" && l.code !== "ko" && (
                    <link
                        rel="preload"
                        href={
                            assets.hand[l.code === "ru" ? "cyrillic" : "latin"]
                        }
                        as="font"
                        type="font/woff2"
                        crossorigin="anonymous"
                    />
                )}
                <script src={assets.bootstrap}></script>
                {analytics}
                {assets.css.map((url) => (
                    <link rel="stylesheet" href={url} />
                ))}
                <script type="module" src={assets.js}></script>
                <title>{title + " · " + catalog.site}</title>
                {meta ? (
                    <Meta {...meta} />
                ) : (
                    <meta name="robots" content="noindex,nofollow" />
                )}
            </head>
            <body>
                <a class="skip-link" href="#main">
                    {l.skip}
                </a>
                <div class="app-shell">
                    <ReaderHeader
                        l={l}
                        base={base}
                        csrf={csrf}
                        editing={editing}
                        returnTo={returnTo}
                    />
                    <main class="page-content" id="main" tabindex={-1}>
                        {custom ?? (
                            <>
                                {!sort && <h1>{heading}</h1>}
                                {meta && sort ? (
                                    <Feed
                                        base={base}
                                        l={l}
                                        cat={meta.cat}
                                        sub={meta.sub}
                                        sort={sort}
                                        description={meta.description}
                                        populated={rows.length > 0}
                                        emptyNotice={notice}
                                        pagination={
                                            <Pagination
                                                l={l}
                                                page={page}
                                                last={lastPage}
                                                href={(n) =>
                                                    meta.url.split("?")[0] +
                                                    query(sort, n)
                                                }
                                            />
                                        }
                                        available={available}
                                        topicCounts={topicCounts}
                                        topicTotal={topicTotal}
                                        heading={heading}
                                    >
                                        {content}
                                    </Feed>
                                ) : (
                                    content
                                )}
                            </>
                        )}
                    </main>
                    {!inFeed && notice}
                    <footer class="site-footer">
                        <div class="site-footer-inner">
                            <a
                                class="site-footer-brand-link"
                                href={base}
                                aria-label={catalog.site}
                            >
                                <span
                                    class="brand-wordmark"
                                    aria-hidden="true"
                                ></span>
                            </a>
                            <nav
                                class="site-footer-navigation"
                                aria-label={l.nav.footer}
                            >
                                <ul>
                                    {Object.entries(l.publisher).map(
                                        ([slug, page]) => (
                                            <li>
                                                <a
                                                    href={base + "/" + slug}
                                                    aria-current={
                                                        returnTo ===
                                                        "/" +
                                                            l.segment +
                                                            "/" +
                                                            slug
                                                            ? "page"
                                                            : undefined
                                                    }
                                                >
                                                    {page.title}
                                                </a>
                                            </li>
                                        ),
                                    )}
                                    {(
                                        [
                                            "terms",
                                            "community",
                                            "privacy",
                                            "cookies",
                                            "illegal_content",
                                            "data_request",
                                        ] as const
                                    ).map((k) => (
                                        <li>
                                            <a
                                                href={base + "/legal/" + k}
                                                aria-current={
                                                    returnTo ===
                                                    "/" +
                                                        l.segment +
                                                        "/legal/" +
                                                        k
                                                        ? "page"
                                                        : undefined
                                                }
                                            >
                                                {l.legal[k].title}
                                            </a>
                                        </li>
                                    ))}
                                </ul>
                            </nav>
                        </div>
                    </footer>
                </div>
            </body>
        </html></>
    );
}
