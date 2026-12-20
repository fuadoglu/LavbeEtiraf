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

export function ReaderHeader({ l, base }: { l: Language; base: string }) {
    return (
        <header class="site-header">
            <a class="brand" href={base} aria-label={catalog.site}>
                <span class="brand-wordmark" aria-hidden="true"></span>
            </a>
            <div class="header-actions" data-nosnippet="">
                <a
                    class="icon-button header-search"
                    href={base + "/search"}
                    aria-label={l.search}
                >
                    <Icon name="search" />
                </a>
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
            </div>
        </header>
    );
}

type Scope = {
    l: Language;
    base: string;
    cat?: string;
    sub?: string;
    sort: string;
};
function Topics({ l, base, cat, sub, sort }: Scope) {
    const suffix = query(sort, 1);
    return (
        <nav class="topic-panel" aria-label={l.ui.categories}>
            <a
                class="topic-chip"
                href={base + suffix}
                aria-current={cat ? undefined : "page"}
            >
                <Icon name="layers" cls="icon-small topic-chip-icon" />
                <span class="topic-chip-all">{l.ui.all_categories}</span>
            </a>
            {Object.entries(l.categories).map(([key, topic]) => (
                <a
                    class="topic-chip"
                    data-topic={key}
                    href={base + "/topics/" + key + suffix}
                    aria-current={
                        key === cat ? (sub ? "location" : "page") : undefined
                    }
                >
                    <Icon name={topic.icon} cls="icon-small topic-chip-icon" />
                    <span class="topic-chip-label">{topic.label}</span>
                </a>
            ))}
        </nav>
    );
}
export function Feed(
    props: Scope & {
        heading: string;
        description: string;
        available: string[];
        populated: boolean;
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
                        <div
                            class="confession-feed feed-list"
                            aria-label={l.title}
                        >
                            {children}
                        </div>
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
                            {sort !== "weekly" && (
                                <p>{l.ui.feed_empty_description}</p>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
