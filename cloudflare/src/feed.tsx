import type { Child } from "hono/jsx";
import catalog from "../.generated/catalog.json";
import assets from "../.generated/assets.json";
import type { Language } from "./data";
import { query } from "./navigation";

const sortIcons: Record<string, string> = {
    new: "sparkles",
    weekly: "calendar-days",
    popular: "flame",
};
export function Icon({ name, cls = "" }: { name: string; cls?: string }) {
    return (
        <span class={"icon " + cls} data-icon={name} aria-hidden="true"></span>
    );
}

export function LanguageMenu({
    l,
    csrf,
    returnTo,
    story = false,
}: {
    l: Language;
    csrf?: string | undefined;
    returnTo: string;
    story?: boolean;
}) {
    const base = "/" + l.segment;
    return (
        <details class="language-menu">
            <summary class="icon-button language-button" aria-label={l.native}>
                <img
                    class="language-flag"
                    src={"/icons/flags/" + l.flag.toLowerCase() + ".svg"}
                    alt=""
                    width={24}
                    height={24}
                />
                <span class="language-current-name">{l.native}</span>
                <Icon name="chevron-down" cls="icon-small" />
            </summary>
            <form
                method="post"
                action={base + "/language"}
                class="language-picker"
                data-story-switch={story ? l.book.switch : undefined}
            >
                <input
                    type="hidden"
                    name="_token"
                    value={csrf}
                    autocomplete="off"
                />
                <input type="hidden" name="return_to" value={returnTo} />
                <label for="locale-search" hidden>
                    {l.nav.language_search}
                </label>
                <input
                    id="locale-search"
                    type="search"
                    data-language-search=""
                    hidden
                    disabled
                    autocomplete="off"
                />
                <div
                    class="language-options"
                    data-language-options=""
                    data-nosnippet=""
                >
                    {catalog.languages.map((x) => (
                        <button
                            type="submit"
                            name="locale"
                            value={x.segment}
                            lang={x.code}
                            dir={x.dir}
                            data-language-option=""
                            data-search={x.names}
                            aria-current={
                                l.code === x.code ? "true" : undefined
                            }
                        >
                            <img
                                class="language-flag"
                                src={
                                    "/icons/flags/" +
                                    x.flag.toLowerCase() +
                                    ".svg"
                                }
                                alt=""
                                loading="lazy"
                                decoding="async"
                                width={32}
                                height={32}
                            />
                            <span class="language-names">
                                <span>{x.native}</span>
                                <small lang="en" dir="ltr">
                                    {x.english}
                                </small>
                            </span>
                            {l.code === x.code && (
                                <Icon
                                    name="circle-check"
                                    cls="icon-small language-selected"
                                />
                            )}
                        </button>
                    ))}
                    <p
                        data-language-empty=""
                        data-empty-message={l.noLanguage}
                        hidden
                        role="status"
                        aria-live="polite"
                    ></p>
                </div>
            </form>
        </details>
    );
}

export function ThemeToggle({ l }: { l: Language }) {
    return (
        <button
            class="icon-button theme-button"
            type="button"
            data-theme-toggle=""
            aria-pressed="false"
            data-label-night={l.ui.theme_night}
            data-label-day={l.ui.theme_day}
            aria-label={l.ui.theme_night}
        >
            <Icon name="moon" cls="theme-icon-night" />
            <Icon name="sun" cls="theme-icon-day" />
        </button>
    );
}

export function ReaderHeader({
    editing,
    l,
    base,
    csrf,
    returnTo,
}: {
    l: Language;
    base: string;
    csrf?: string;
    editing?: boolean;
    returnTo?: string;
}) {
    const path = returnTo?.split("?")[0] ?? "/" + l.segment;
    const resource = path.split("/")[2] ?? "";
    const activeMine = ["my", "comment"].includes(resource);
    const reading = ["", "topics", "confession"].includes(resource);
    const write = resource === "write";
    return (
        <header class="site-header">
            <a class="brand" href={base} aria-label={catalog.site}>
                <span class="brand-wordmark" aria-hidden="true"></span>
            </a>
            <nav class="primary-nav" aria-label={l.nav.label}>
                {[
                    ["", "book-open", l.nav.read, reading],
                    ["/write", "pen-line", l.nav.write, write],
                    ["/my", "user-round", l.nav.mine, activeMine],
                ].map(([route, icon, label, active]) => (
                    <a
                        class={
                            "nav-link" +
                            (route === "/write" ? " nav-write" : "") +
                            (active ? " is-active" : "")
                        }
                        href={
                            editing && route === "/write"
                                ? "#write-editor"
                                : base + route
                        }
                        aria-current={
                            active
                                ? route === "/my" &&
                                  ![
                                      "/" + l.segment + "/my",
                                      "/" + l.segment + "/my/device",
                                  ].includes(path)
                                    ? "location"
                                    : "page"
                                : undefined
                        }
                    >
                        <Icon name={String(icon)} />
                        <span>{label}</span>
                    </a>
                ))}
            </nav>
            <div class="header-actions" data-nosnippet="">
                <LanguageMenu
                    l={l}
                    csrf={csrf}
                    returnTo={returnTo ?? path}
                    story={resource === "confession"}
                />
                <a
                    class="icon-button header-search"
                    href={base + "/search"}
                    aria-label={l.search}
                    title={l.search}
                    aria-current={resource === "search" ? "page" : undefined}
                >
                    <Icon name="search" />
                </a>
                <a
                    class="icon-button header-supported"
                    href={base + "/supported"}
                    aria-label={l.participation.supported_heading}
                    title={l.participation.supported_heading}
                    aria-current={resource === "supported" ? "page" : undefined}
                >
                    <Icon name="heart" />
                </a>
                <ThemeToggle l={l} />
            </div>
            <a
                class="header-write"
                href={editing ? "#write-editor" : base + "/write"}
                aria-current={write ? "page" : undefined}
            >
                <Icon name="pen-line" />
                {l.guest.write_title}
            </a>
        </header>
    );
}

type Scope = {
    l: Language;
    base: string;
    cat?: string;
    sub?: string;
    sort: string;
    topicCounts?: ReadonlyMap<string, number>;
};
export function Topics({
    l,
    base,
    cat,
    sub,
    sort,
    topicCounts,
    showAll = true,
}: Scope & { showAll?: boolean }) {
    const suffix = query(sort, 1);
    return (
        <nav class="topic-panel" aria-label={l.ui.categories}>
            {showAll && (
                <a
                    class="topic-chip"
                    href={base + suffix}
                    aria-current={cat ? undefined : "page"}
                >
                    <Icon name="layers" cls="icon-small topic-chip-icon" />
                    <span class="topic-chip-all">{l.ui.all_categories}</span>
                </a>
            )}
            {Object.entries(l.categories).map(([key, topic]) => {
                const count = topicCounts
                    ? (topicCounts.get(key) ?? 0)
                    : undefined;
                return (
                    <a
                        class="topic-chip"
                        data-topic={key}
                        href={base + "/topics/" + key + suffix}
                        aria-current={
                            key === cat
                                ? sub
                                    ? "location"
                                    : "page"
                                : undefined
                        }
                        aria-label={
                            count === undefined
                                ? undefined
                                : `${topic.label}, ${l.ui.topic_count} ${count}`
                        }
                    >
                        <Icon
                            name={topic.icon}
                            cls="icon-small topic-chip-icon"
                        />
                        <span class="topic-chip-label">{topic.label}</span>
                        {count !== undefined && (
                            <span class="topic-chip-count">{count}</span>
                        )}
                    </a>
                );
            })}
        </nav>
    );
}
export function Feed(
    props: Scope & {
        heading: string;
        description: string;
        topicTotal?: number;
        available: string[];
        populated: boolean;
        pagination?: Child;
        emptyNotice?: Child;
        children: Child;
    },
) {
    const {
        l,
        base,
        cat,
        sub,
        sort,
        heading,
        description,
        topicTotal,
        available,
        populated,
        children,
    } = props;
    const topic = cat ? l.categories[cat] : undefined;
    const parent = base + "/topics/" + cat;
    const collection = topic ? parent + (sub ? "/" + sub : "") : base;
    const labels = topic
        ? Object.entries(topic.subtopics).filter(([key]) =>
              available.includes(key),
          )
        : [];
    return (
        <section class="feed-page" aria-labelledby="feed-title">
            <header
                class={
                    "feed-heading" +
                    (topic
                        ? ""
                        : " feed-heading--illustrated" +
                          (populated ? " feed-heading--populated" : ""))
                }
            >
                <div class="feed-introduction" data-category-art={cat}>
                    {topic &&
                        ["left", "right"].map((side) => (
                            <img
                                class={
                                    "category-sketch category-sketch--" + side
                                }
                                src={
                                    (assets.art as Record<string, string>)[
                                        cat + "-" + side
                                    ]
                                }
                                width={272}
                                height={272}
                                alt=""
                                decoding="async"
                            />
                        ))}
                    {sub && topic && (
                        <nav
                            class="subtopic-trail"
                            aria-label={l.ui.breadcrumb}
                        >
                            <a href={base}>{l.title}</a>
                            <span aria-hidden="true">/</span>
                            <a href={parent}>{topic.label}</a>
                        </nav>
                    )}
                    <h1
                        id="feed-title"
                        class={topic ? "category-title" : undefined}
                        data-topic={cat}
                    >
                        {topic && <Icon name={topic.icon} />}
                        {heading}
                    </h1>
                    <p>{topic ? description : l.ui.feed_subtitle}</p>
                    {topicTotal !== undefined && (
                        <div class="topic-volume">
                            <span>
                                {l.ui.topic_count} <strong>{topicTotal}</strong>
                            </span>
                            {topicTotal > 0 && topicTotal < 5 && (
                                <a href={base}>{l.ui.all_confessions}</a>
                            )}
                        </div>
                    )}
                </div>
                {labels.length > 0 && (
                    <nav class="subtopic-links" aria-label={l.ui.browse}>
                        {sub && (
                            <a href={parent + query(sort, 1)}>{l.ui.all}</a>
                        )}
                        {labels.map(([key, item]) => (
                            <a
                                href={parent + "/" + key + query(sort, 1)}
                                aria-current={key === sub ? "page" : undefined}
                            >
                                {item.label}
                            </a>
                        ))}
                    </nav>
                )}
                {topic &&
                    Object.keys(topic.subtopics).some(
                        (key) => !available.includes(key),
                    ) && (
                        <div class="subtopic-ideas">
                            <strong>
                                <Icon name="pen-line" cls="icon-small" />
                                {l.ideas}
                            </strong>
                            <span>
                                {Object.entries(topic.subtopics)
                                    .filter(([key]) => !available.includes(key))
                                    .map(([key, item], index) => (
                                        <>
                                            {index > 0 && " · "}
                                            <a
                                                href={
                                                    base +
                                                    "/write?category=" +
                                                    cat +
                                                    "&subtopic=" +
                                                    key
                                                }
                                            >
                                                {item.label}
                                            </a>
                                        </>
                                    ))}
                            </span>
                        </div>
                    )}
            </header>
            <div class="feed-layout">
                <aside
                    class="feed-topic-sidebar"
                    aria-labelledby="feed-topics-heading"
                >
                    <h2 id="feed-topics-heading">{l.ui.topics_button}</h2>
                    <Topics {...props} />
                </aside>
                <div class="feed-main">
                    <div class="feed-controls">
                        <details
                            class="feed-topic-picker feed-topic-picker-mobile"
                            data-feed-topic-picker=""
                        >
                            <summary class="feed-topic-trigger">
                                <Icon
                                    name={topic?.icon ?? "list-filter"}
                                    cls="icon-small feed-topic-trigger-icon"
                                />
                                <span class="feed-topic-trigger-label">
                                    {l.ui.topics_button}
                                </span>
                                <Icon
                                    name="chevron-down"
                                    cls="icon-small feed-topic-chevron"
                                />
                            </summary>
                            <Topics {...props} />
                        </details>
                        <nav class="sort-panel" aria-label={l.ui.sort_label}>
                            {Object.entries(l.orders).map(([key, label]) => (
                                <a
                                    class="sort-link"
                                    href={collection + query(key, 1)}
                                    aria-current={
                                        key === sort ? "page" : undefined
                                    }
                                >
                                    <Icon
                                        name={sortIcons[key]!}
                                        cls="icon-small"
                                    />
                                    <span class="sort-label-full">{label}</span>
                                    <span class="sort-label-short">
                                        {key === "popular"
                                            ? l.ui.sort_popular_short
                                            : label}
                                    </span>
                                </a>
                            ))}
                        </nav>
                    </div>
                    {populated ? (
                        <>
                            <div
                                class="confession-feed feed-list"
                                aria-label={l.title}
                            >
                                {children}
                            </div>
                            {props.pagination}
                        </>
                    ) : (
                        <div class="empty-state">
                            <span class="empty-mark" aria-hidden="true"></span>
                            <h2>
                                {sort === "weekly"
                                    ? l.ui.feed_weekly_empty
                                    : topic
                                      ? l.ui.category_empty
                                      : l.ui.feed_empty}
                            </h2>
                            {sort === "weekly" && (
                                <p>
                                    <a class="text-link" href={collection}>
                                        {l.telemetry.latest}
                                    </a>
                                </p>
                            )}
                            {sort !== "weekly" && (
                                <p>{l.ui.feed_empty_description}</p>
                            )}
                            <a
                                class="button"
                                href={
                                    base +
                                    "/write" +
                                    (cat
                                        ? "?category=" +
                                          cat +
                                          (sub ? "&subtopic=" + sub : "")
                                        : "")
                                }
                            >
                                <Icon name="pen-line" />
                                {l.guest.write_title}
                            </a>
                        </div>
                    )}
                    {!populated && props.emptyNotice}
                </div>
            </div>
        </section>
    );
}
