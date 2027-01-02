import { Hono } from "hono";
import type { Child } from "hono/jsx";
import catalog from "../.generated/catalog.json";
import {
    isHosted,
    lang,
    type Bindings,
    type Language,
    type Story,
} from "./data";
import { Icon, Topics } from "./feed";
import { searchQuery, type SearchFields } from "./search";
import { searchSuggestion } from "./search-suggestions";
import { csrfToken } from "./session";
import { Cards, Page } from "./view";
import { searchConsent } from "./consent";

type Picker = {
    l: Language;
    category?: string;
    subtopic?: string;
    search?: boolean;
    focus?: string;
    categoryError?: string;
    subtopicError?: string;
    required?: boolean;
};

// Render every group for readers without JavaScript. The same app.js narrows
// the child options on both forms after the main category has been selected.
export function TopicPicker({
    l,
    category,
    subtopic,
    search = false,
    focus,
    categoryError,
    subtopicError,
    required = false,
}: Picker) {
    const parent = search ? "category" : "category_key";
    const child = search ? "subtopic" : "subtopic_key";
    const parentId = search ? "search-category" : parent;
    const childId = search ? "search-subtopic" : child;
    const topics = Object.entries(l.categories);
    const labels = l.searchPage;
    const field = (
        id: string,
        label: string,
        error: string | undefined,
        select: Child,
    ) => (
        <div class={error ? "form-field form-field--invalid" : "form-field"}>
            <label for={id}>{label}</label>
            <div class="write-select">
                {select}
                <Icon name="chevron-down" cls="icon-small" />
            </div>
            {error && (
                <p class="field-description" id={id + "-description"}>
                    {error}
                </p>
            )}
        </div>
    );
    return (
        <div
            class={search ? "topic-picker search-topic-filter" : "topic-picker"}
            data-topic-picker=""
        >
            {field(
                parentId,
                search ? labels.search_topic_filter : labels.write_topic,
                categoryError,
                <select
                    id={parentId}
                    name={parent}
                    data-topic-parent=""
                    autofocus={focus === parent}
                    aria-invalid={categoryError ? "true" : "false"}
                    aria-describedby={
                        categoryError ? parentId + "-description" : undefined
                    }
                    required={required}
                >
                    <option value="">
                        {search ? l.ui.all_categories : "—"}
                    </option>
                    {topics.map(([key, t]) => (
                        <option value={key} selected={category === key}>
                            {t.label}
                        </option>
                    ))}
                </select>,
            )}
            {field(
                childId,
                labels.label,
                subtopicError,
                <select
                    id={childId}
                    name={child}
                    data-topic-child=""
                    autofocus={focus === child}
                    data-choose-parent={labels.choose_parent}
                    aria-invalid={subtopicError ? "true" : "false"}
                    aria-describedby={
                        subtopicError ? childId + "-description" : undefined
                    }
                >
                    <option value="">
                        {search ? l.ui.all : labels.automatic}
                    </option>
                    {topics.map(([key, t]) => (
                        <optgroup label={t.label} data-parent={key}>
                            {Object.entries(t.subtopics).map(
                                ([value, item]) => (
                                    <option
                                        value={value}
                                        selected={
                                            category === key &&
                                            subtopic === value
                                        }
                                    >
                                        {item.label}
                                    </option>
                                ),
                            )}
                        </optgroup>
                    ))}
                </select>,
            )}
        </div>
    );
}

type Pager = { l: Language; page: number; last: number } & (
    | { href: (page: number) => string }
    | { action: string; fields: Record<string, string> }
);

export function Pagination(props: Pager) {
    const { l, page, last } = props;
    if (last <= 1) return null;
    const pages = [...new Set([1, page - 1, page, page + 1, last])].filter(
        (n) => n >= 1 && n <= last,
    );
    const link = (n: number, control?: string) => {
        const cls = control ? "pagination-control" : "pagination-number";
        const label = control ? undefined : l.ui.pagination + " " + n;
        if (n < 1 || n > last)
            return (
                <span
                    class="pagination-control is-disabled"
                    aria-disabled="true"
                >
                    {control}
                </span>
            );
        if (n === page)
            return (
                <span class="pagination-number is-current" aria-current="page">
                    {n}
                </span>
            );
        if ("href" in props)
            return (
                <a
                    class={cls}
                    href={props.href(n)}
                    aria-label={label}
                    rel={control ? (n < page ? "prev" : "next") : undefined}
                >
                    {control ?? n}
                </a>
            );
        return (
            <form method="post" action={props.action}>
                {Object.entries(props.fields).map(([name, value]) => (
                    <input
                        type="hidden"
                        name={name}
                        value={value}
                        autocomplete={name === "_token" ? "off" : undefined}
                    />
                ))}
                <input type="hidden" name="page" value={n} />
                <button type="submit" class={cls} aria-label={label}>
                    {control ?? n}
                </button>
            </form>
        );
    };
    return (
        <nav class="pagination" aria-label={l.ui.pagination}>
            <div class="pagination-pages">
                {link(page - 1, l.searchPage.previous)}
                {pages.map((n, i) => (
                    <>
                        {i > 0 && n > pages[i - 1]! + 1 && (
                            <span
                                class="pagination-ellipsis"
                                aria-hidden="true"
                            >
                                …
                            </span>
                        )}
                        {link(n)}
                    </>
                ))}
                {link(page + 1, l.searchPage.next)}
            </div>
        </nav>
    );
}

type SearchResult = Story & { search_total: number };
function Search({
    l,
    origin,
    csrf,
    fields,
    rows,
}: {
    l: Language;
    origin: string;
    csrf: string;
    fields: SearchFields;
    rows: SearchResult[] | null;
}) {
    const base = origin + "/" + l.segment;
    const action = base + "/search";
    const { q, category, subtopic, page } = fields;
    const labels = l.searchPage;
    const limitHint = labels.search_limit.replace(
        ":limit",
        String(catalog.queryLimit),
    );
    const total = rows?.[0]?.search_total ?? 0;
    const suggestion =
        q && rows?.length === 0 ? searchSuggestion(l, q) : undefined;
    return (
        <section
            class="search-page"
            aria-labelledby="search-title"
            data-search-page=""
        >
            <header class="page-heading">
                <h1 id="search-title">{l.search}</h1>
            </header>
            <p
                class="field-error"
                role="alert"
                tabindex={-1}
                data-search-error=""
                data-failure={l.ui.service_unavailable}
                data-limited={l.guest.write_too_many}
                data-expired={l.ui.session_expired}
                data-refresh={l.write.validation_refresh}
                hidden
            ></p>
            <form
                method="post"
                action={action}
                class="form-field search-form"
                role="search"
                aria-labelledby="search-title"
            >
                <input
                    type="hidden"
                    name="_token"
                    value={csrf}
                    autocomplete="off"
                />
                <label for="feed-search">{labels.search_label}</label>
                <input
                    id="feed-search"
                    type="search"
                    name="q"
                    value={q}
                    pattern={String.raw`\s*[\s\S]{0,${catalog.queryLimit}}\s*`}
                    autocomplete="off"
                    enterkeyhint="search"
                    data-search-limit={catalog.queryLimit}
                    data-over={l.write.excess}
                    title={limitHint}
                    aria-describedby="search-hint search-limit-error"
                />
                <button class="button button-primary" type="submit">
                    <Icon name="search" cls="icon-small" />
                    {labels.search_submit}
                </button>
                <p
                    class="field-error"
                    id="search-limit-error"
                    role="alert"
                    hidden
                ></p>
                <p class="field-description" id="search-hint">
                    {limitHint} {labels.search_hint}
                </p>
                <TopicPicker
                    l={l}
                    search
                    category={category}
                    subtopic={subtopic}
                />
            </form>
            {rows !== null &&
                (rows.length === 0 ? (
                    <section
                        class="search-empty"
                        data-nosnippet=""
                        aria-labelledby="search-empty-title"
                    >
                        <h2 id="search-empty-title" tabindex={-1}>
                            {labels.search_empty}
                        </h2>
                        <p>{labels.search_retry_hint}</p>
                        {suggestion && (
                            <div class="search-suggestions">
                                <a
                                    class="search-suggestion-topic"
                                    href={base + "/topics/" + suggestion.key}
                                >
                                    <span>{labels.suggested_topic}</span>{" "}
                                    <strong>{suggestion.label}</strong>
                                </a>
                                {suggestion.retry && (
                                    <form method="post" action={action}>
                                        <input
                                            type="hidden"
                                            name="_token"
                                            value={csrf}
                                            autocomplete="off"
                                        />
                                        <input
                                            type="hidden"
                                            name="q"
                                            value={suggestion.retry}
                                        />
                                        <input
                                            type="hidden"
                                            name="category"
                                            value={category}
                                        />
                                        <input
                                            type="hidden"
                                            name="subtopic"
                                            value={subtopic}
                                        />
                                        <button
                                            class="search-suggestion-retry"
                                            type="submit"
                                        >
                                            <span>{labels.try_search}</span>{" "}
                                            <strong>{suggestion.retry}</strong>
                                        </button>
                                    </form>
                                )}
                            </div>
                        )}
                    </section>
                ) : (
                    <>
                        <p
                            class="search-results-summary"
                            id="search-results-summary"
                            tabindex={-1}
                        >
                            {labels.search_results} <strong>{total}</strong>
                        </p>
                        <div
                            class="confession-feed feed-list"
                            role="region"
                            aria-labelledby="search-results-summary"
                        >
                            <Cards
                                language={l}
                                origin={origin}
                                rows={rows}
                                search={q}
                            />
                        </div>
                        <Pagination
                            l={l}
                            page={page}
                            last={Math.ceil(total / catalog.size)}
                            action={action}
                            fields={{ _token: csrf, q, category, subtopic }}
                        />
                    </>
                ))}
            {!total && (
                <section
                    class="search-topics"
                    aria-labelledby="search-topics-title"
                >
                    <h2 id="search-topics-title">{labels.browse_topics}</h2>
                    <Topics l={l} base={base} sort="new" showAll={false} />
                </section>
            )}
        </section>
    );
}

const pageNumber = (s: string) =>
    /^[1-9][0-9]*$/.test(s) && Number.isSafeInteger(Number(s) * catalog.size);

function criteria(
    fields: Record<string, unknown>,
    l: Language,
): SearchFields | 404 | 422 {
    // A bracketed name denotes an array in PHP. Reject it and repeated values
    // rather than interpreting ambiguously encoded filters as no filter at all.
    for (const key of Object.keys(fields)) {
        if (key.startsWith("page[")) return 404;
        if (/^(q|category|subtopic|choice)\[/.test(key)) return 422;
    }
    const { q = "", category = "", subtopic = "", page = "1", choice } = fields;
    if (
        typeof q !== "string" ||
        typeof category !== "string" ||
        typeof subtopic !== "string"
    )
        return 422;
    if (
        choice !== undefined &&
        (typeof choice !== "string" || !l.searchPage.choices.includes(choice))
    )
        return 422;
    const query = q.trim();
    if (query.includes("\0") || Array.from(query).length > catalog.queryLimit)
        return 422;
    const child = subtopic.trim();
    const parent =
        category.trim() ||
        (child
            ? Object.keys(l.categories).find((key) =>
                  Object.hasOwn(l.categories[key]!.subtopics, child),
              )
            : "");
    if (
        parent === undefined ||
        (parent && !Object.hasOwn(l.categories, parent))
    )
        return 422;
    if (child && !Object.hasOwn(l.categories[parent]!.subtopics, child))
        return 422;
    if (typeof page !== "string" || !pageNumber(page)) return 404;
    return { q: query, category: parent, subtopic: child, page: Number(page) };
}

export const searchPage = new Hono<{
    Bindings: Bindings;
    Variables: { now: string };
}>();
searchPage.on(["GET", "POST"], "/:locale/search", async (c) => {
    const l = lang(c.req.param("locale"));
    if (!l) return c.notFound();
    c.header("X-Robots-Tag", "noindex");
    c.header("Cache-Control", "no-store, private");
    c.header("Referrer-Policy", "no-referrer");
    const { origin, pathname, searchParams } = new URL(c.req.url);
    for (const [key, value] of searchParams) {
        if (
            /(?:^|_)page(?:\[|$)/.test(key) &&
            (key.includes("[") || !pageNumber(value))
        )
            return c.body(null, 404);
    }
    // Only a form body can supply criteria. Never echo search strings in URLs.
    const body =
        c.req.method === "POST" ? await c.req.parseBody({ all: true }) : {};
    const fields = criteria(body, l);
    if (typeof fields === "number") return c.body(null, fields);
    const rows =
        fields.q || fields.category
            ? (
                  await searchQuery(
                      c.env.DB,
                      l.code,
                      c.get("now"),
                      fields,
                      // The synthetic transfer also runs against read-only
                      // import views with text IDs and no FTS table.
                      isHosted(c.env),
                  ).all<SearchResult>()
              ).results
            : null;
    if (rows?.length === 0 && fields.page > 1) return c.body(null, 404);
    searchConsent(c, rows === null ? null : fields, body.choice);
    const csrf = csrfToken(c);
    return c.html(
        <Page
            language={l}
            title={l.search}
            heading={l.search}
            origin={origin}
            rows={[]}
            search={fields.q}
            returnTo={pathname}
            csrf={csrf}
            content={
                <Search
                    l={l}
                    origin={origin}
                    csrf={csrf}
                    fields={fields}
                    rows={rows}
                />
            }
        />,
    );
});
