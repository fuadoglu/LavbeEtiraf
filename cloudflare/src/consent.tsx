import {
    deliveryCookie,
    deliveryEnabled,
    deliveryPreference,
    localEnabled,
    privateSignal,
} from "./local-counts";
import { withdrawalScript } from "./public-analytics";
import { externalPermissions } from "./ads-check";
import { Hono, type Context } from "hono";
import { getContext } from "hono/context-storage";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import catalog from "../.generated/catalog.json";
import { lang, visible, type Language, type Bindings } from "./data";
import type { ReaderStory } from "./detail-data";
import type { SearchFields } from "./search";
import { Icon } from "./feed";
import { csrfToken, recoveryHash } from "./session";
import { query } from "./navigation";

type App = { Bindings: Bindings; Variables: { now: string } };
type C = Context<App>;
const preferences = catalog.languages[0]!.consent;
const names = {
    ...preferences.cookies,
    delivery: deliveryCookie,
    suggestions: "__Host-lavbe-suggestions",
};
const options = {
    secure: true,
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
} as const;
const day = 86400;
const external = [
    "analytics",
    "ads",
    "delivery",
    "traffic",
    "suggestions",
] as const;
const searchResults = new WeakMap<C, SearchFields>();
const answered = new WeakSet<C>();
function status(c: C, name: string) {
    const choice = getCookie(c, name);
    return choice === "accepted" || choice === "declined" ? choice : "unset";
}
function save(c: C, name: string, accept: boolean) {
    setCookie(c, name, accept ? "accepted" : "declined", {
        ...options,
        maxAge: preferences.days * day,
    });
}
function apply(c: C, choice: string) {
    const allow = choice === "accept" || choice === "accept_all";
    save(c, names.reads, allow);
    if (choice === "accept_all" || choice === "decline_all") {
        save(c, names.analytics, allow);
        save(c, names.ads, allow);
    }
    if (choice === "decline_all") {
        if (deliveryEnabled(c) || getCookie(c, names.delivery) !== undefined)
            save(c, names.delivery, false);
        for (const name of [names.traffic, names.suggestions])
            save(c, name, false);
        deleteCookie(c, "__Host-lavbe-recent", {
            ...options,
            sameSite: "Strict",
        });
    }
    if (!allow) deleteCookie(c, names.reader, options);
    answered.add(c);
}

// Restricted to the request that renders these results. Never put search text in a
// redirect, a preference cookie, session storage or the browser's address bar.
export function searchConsent(
    c: C,
    fields: SearchFields | null,
    choice: unknown,
) {
    if (fields) searchResults.set(c, fields);
    if (
        typeof choice === "string" &&
        catalog.languages[0]!.searchPage.choices.includes(choice)
    )
        apply(c, choice);
}

function destination(l: Language, input: string) {
    const home = "/" + l.segment;
    const path = input.split(/[?#]/, 1)[0]!;
    if (
        !/^\/[a-z0-9_/-]+$/.test(path) ||
        path.includes("//") ||
        !(path + "/").startsWith(home + "/")
    )
        return home;
    const rest = path.slice(home.length);
    if (Object.hasOwn(l.publisher, rest.slice(1))) return path;
    if (rest && !/^\/topics\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(rest)) {
        return /^\/(?:search|write|supported|my(?:\/[a-z0-9-]+)?|confession\/[a-z0-9-]+|legal\/[a-z_]+|(?:legal\/)?report\/(?:confession|comment)\/[a-z0-9-]+)$/.test(
            rest,
        )
            ? path
            : home;
    }
    const params = new URL(input, "https://example.invalid").searchParams;
    const sort = params.get("sort") ?? "new",
        page = params.get("page") ?? "";
    return (
        path +
        query(
            Object.hasOwn(l.orders, sort) ? sort : "new",
            /^[1-9][0-9]*$/.test(page) && Number.isSafeInteger(+page)
                ? +page
                : 1,
        )
    );
}
function privateHeaders(c: C) {
    c.header("Cache-Control", "private, no-store, max-age=0");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    c.header("Referrer-Policy", "no-referrer");
}
export const consent = new Hono<App>();
consent.post("/:locale/reader-consent", async (c) => {
    privateHeaders(c);
    const l = lang(c.req.param("locale"));
    if (!l) return c.notFound();
    const form = await c.req.parseBody({ all: true });
    const value = form.return_to ?? "";
    if (
        typeof form.choice !== "string" ||
        !l.searchPage.choices.includes(form.choice) ||
        typeof value !== "string" ||
        Array.from(value).length > 2048 ||
        Object.keys(form).some((k) => /^(choice|return_to)\[/.test(k))
    )
        return c.body(null, 422);
    const to = destination(l, value);
    apply(c, form.choice);
    return c.redirect(
        to +
            (to === "/" + l.segment + "/legal/cookies"
                ? "#cookie-choices"
                : ""),
        303,
    );
});
consent.post("/:locale/external-consent", async (c) => {
    privateHeaders(c);
    const l = lang(c.req.param("locale"));
    if (!l) return c.notFound();
    const form = await c.req.parseBody({ all: true });
    const purpose = external.find((k) => k === form.purpose);
    if (
        !purpose ||
        !(form.choice === "accept" || form.choice === "decline") ||
        Object.keys(form).some((k) => /^(choice|purpose)\[/.test(k))
    )
        return c.body(null, 422);
    if (
        purpose === "traffic" &&
        form.choice === "accept" &&
        c.env.TEST_TRAFFIC !== "aggregate" &&
        !localEnabled(c)
    )
        return c.body(null, 404);
    if (
        purpose === "delivery" &&
        !deliveryEnabled(c) &&
        (form.choice === "accept" || getCookie(c, names.delivery) === undefined)
    )
        return c.body(null, 404);
    // Enabling the voluntary series must not undo an earlier combined refusal.
    if (
        purpose === "traffic" &&
        form.choice === "accept" &&
        getCookie(c, names.delivery) === undefined &&
        deliveryPreference(c) === "declined"
    )
        save(c, names.delivery, false);
    if (purpose === "suggestions" && form.choice === "decline")
        deleteCookie(c, "__Host-lavbe-recent", {
            ...options,
            sameSite: "Strict",
        });
    save(c, names[purpose], form.choice === "accept");
    return c.redirect("/" + l.segment + "/legal/cookies#cookie-choices", 303);
});
// The preference, enabled environment and current admin settings must agree.
consent.get("/:locale/external-consent/check", async (c) => {
    privateHeaders(c);
    if (!lang(c.req.param("locale"))) return c.notFound();
    return c.json(await externalPermissions(c));
});

function Choices({ l }: { l: Language }) {
    const c = getContext<App>();
    const t = l.consent,
        url = new URL(c.req.url);
    const fields = searchResults.get(c);
    const base = url.origin + "/" + l.segment;
    return (
        <form
            class="reader-consent-actions"
            method="post"
            action={base + (fields ? "/search" : "/reader-consent")}
        >
            <input
                type="hidden"
                name="_token"
                value={csrfToken(c)}
                autocomplete="off"
            />
            {fields ? (
                Object.entries(fields).map(([name, value]) => (
                    <input type="hidden" name={name} value={value} />
                ))
            ) : (
                <input
                    type="hidden"
                    name="return_to"
                    value={destination(l, url.pathname + url.search)}
                />
            )}
            <button
                class="button button-secondary"
                type="submit"
                name="choice"
                value="accept_all"
            >
                {t.allow_all}
            </button>
            <button
                class="button button-secondary"
                type="submit"
                name="choice"
                value="decline_all"
            >
                {t.decline_all}
            </button>
        </form>
    );
}

export function Banner({ l }: { l: Language }) {
    const c = getContext<App>();
    const t = l.consent;
    const advanced =
        !!c.env.SERVICES?.advanced &&
        getCookie(c, names.analytics) === undefined;
    const delivery = deliveryEnabled(c) && deliveryPreference(c) === "unset";
    const current = [names.reads, names.analytics, names.ads].some(
        (name) => status(c, name) !== "unset",
    );
    if (
        !t.enabled ||
        answered.has(c) ||
        c.req.path === "/" + l.segment + "/legal/cookies" ||
        (c.req.method !== "GET" && !searchResults.has(c)) ||
        (current && !advanced && !delivery)
    )
        return null;
    return (
        <section
            data-nosnippet=""
            class="reader-consent-banner"
            data-cookie-notice={t.days}
            data-notice-scope={
                [advanced && "ga4", delivery && "delivery"]
                    .filter(Boolean)
                    .join("-") || undefined
            }
            data-notice-detail={
                c.req.method === "GET" &&
                /^\/[a-z0-9-]+\/confession\/[a-z0-9-]+$/.test(c.req.path) &&
                !new URL(c.req.url).search
                    ? ""
                    : undefined
            }
            role="region"
            aria-labelledby="reader-consent-banner-title"
        >
            <button
                class="reader-notice-close"
                type="button"
                aria-label={l.detail.close}
                data-dismiss-notice=""
            >
                <Icon name="x" />
            </button>
            <div class="reader-consent-copy" data-nosnippet="">
                <h2 id="reader-consent-banner-title">{t.all_title}</h2>
                <p>
                    {delivery && <>{l.telemetry.delivery_short} </>}
                    {advanced ? l.telemetry.advanced : t.all_short}{" "}
                    <a href={"/" + l.segment + "/legal/cookies#cookie-choices"}>
                        {t.manage}
                    </a>
                </p>
            </div>
            {!current && (
                <details class="reader-notice-options">
                    <summary>{t.choices}</summary>
                    <p>{t.all_body}</p>
                    {advanced && <p>{l.telemetry.advanced_note}</p>}
                    <Choices l={l} />
                </details>
            )}
            {!current && withdrawalScript(c)}
            <p data-consent-failed="" role="alert" hidden>
                {l.write.write_unavailable}
            </p>
        </section>
    );
}

export function ConsentControls({ l }: { l: Language }) {
    const c = getContext<App>(),
        t = l.consent,
        token = csrfToken(c);
    const selected = status(c, names.reads);
    const enabled = deliveryEnabled(c);
    const preference = deliveryPreference(c);
    const deliveryLabel =
        !enabled || preference === "declined"
            ? l.telemetry.delivery_off
            : preference === "accepted"
              ? l.telemetry.delivery_on
              : l.telemetry.delivery_default;
    const base = "/" + l.segment;
    const button = (
        accept: boolean,
        name: string,
        label: string,
        purpose?: string,
    ) => (
        <button
            class="button button-secondary"
            type="submit"
            name="choice"
            value={accept ? "accept" : "decline"}
            aria-describedby={purpose ? "choice-" + purpose : undefined}
            aria-pressed={
                (
                    name === deliveryCookie
                        ? enabled &&
                          preference === (accept ? "accepted" : "declined")
                        : status(c, name) === (accept ? "accepted" : "declined")
                )
                    ? "true"
                    : "false"
            }
        >
            {label}
        </button>
    );
    return (
        <>
            <section
                id="cookie-choices"
                class="reader-consent-settings"
                aria-labelledby="cookie-choices-title"
            >
                <h2 id="cookie-choices-title">{t.all_title}</h2>
                <p>{t.all_body}</p>
                {c.env.SERVICES?.advanced && <p>{l.telemetry.advanced_note}</p>}
                <Choices l={l} />
            </section>
            <section
                class="reader-consent-settings"
                aria-labelledby="reader-consent-settings-title"
            >
                <h2 id="reader-consent-settings-title">{t.settings_title}</h2>
                <p>{t.settings_body}</p>
                {(!t.enabled || selected !== "unset") && (
                    <p role="status">
                        {!t.enabled
                            ? t.tracking_disabled
                            : selected === "accepted"
                              ? t.status_accepted
                              : t.status_declined}
                    </p>
                )}
                <form
                    method="post"
                    action={base + "/reader-consent"}
                    class="reader-consent-actions"
                >
                    <input
                        type="hidden"
                        name="_token"
                        value={token}
                        autocomplete="off"
                    />
                    <input
                        type="hidden"
                        name="return_to"
                        value={base + "/legal/cookies"}
                    />
                    {t.enabled && button(true, names.reads, t.change_allow)}
                    {button(false, names.reads, t.change_decline)}
                </form>
            </section>
            <section
                class="reader-consent-settings"
                aria-labelledby="external-consent-title"
            >
                <h2 id="external-consent-title">{t.choices}</h2>
                <p>{t.external_body}</p>
                {external.map((purpose) => {
                    if (purpose === "suggestions" && !c.env.PRODUCTION)
                        return null;
                    const delivery = purpose === "delivery";
                    const name = names[purpose];
                    if (
                        delivery &&
                        !enabled &&
                        getCookie(c, name) === undefined
                    )
                        return null;
                    const choice = delivery ? preference : status(c, name);
                    const traffic = purpose === "traffic";
                    if (
                        traffic &&
                        choice === "unset" &&
                        c.env.TEST_TRAFFIC !== "aggregate" &&
                        !localEnabled(c)
                    )
                        return null;
                    return (
                        <>
                            {traffic && !enabled && <p>{t.notice}</p>}
                            <form
                                method="post"
                                action={base + "/external-consent"}
                                class="reader-consent-actions"
                                data-external-consent={purpose}
                                data-declined={
                                    choice === "declined" ? "1" : "0"
                                }
                            >
                                <input
                                    type="hidden"
                                    name="_token"
                                    value={token}
                                    autocomplete="off"
                                />
                                <input
                                    type="hidden"
                                    name="purpose"
                                    value={purpose}
                                />
                                <p id={"choice-" + purpose}>
                                    {delivery
                                        ? l.telemetry.delivery
                                        : purpose === "suggestions"
                                          ? l.telemetry.history
                                          : traffic
                                            ? enabled
                                                ? l.telemetry.voluntary
                                                : t.traffic
                                            : purpose === "analytics"
                                              ? t.external_analytics
                                              : t.external_ads}{" "}
                                    · {delivery ? deliveryLabel : t[choice]}
                                </p>
                                {purpose === "analytics" && (
                                    <p class="field-description">
                                        {c.env.SERVICES?.advanced &&
                                            choice === "unset" && (
                                                <>{l.telemetry.advanced} </>
                                            )}
                                        {l.telemetry.coverage}
                                    </p>
                                )}
                                {(!delivery || enabled) &&
                                    (!traffic ||
                                        c.env.TEST_TRAFFIC === "aggregate" ||
                                        localEnabled(c)) &&
                                    button(
                                        true,
                                        name,
                                        delivery
                                            ? l.telemetry.delivery_enable
                                            : t.allow,
                                        purpose,
                                    )}
                                {button(
                                    false,
                                    name,
                                    delivery && enabled
                                        ? l.telemetry.delivery_disable
                                        : t.decline,
                                    purpose,
                                )}
                            </form>
                        </>
                    );
                })}
            </section>
        </>
    );
}

export async function countRead(c: C, story: ReaderStory) {
    const old = getCookie(c, names.reader);
    if (
        (c.env.PRODUCTION && privateSignal(c)) ||
        !preferences.enabled ||
        status(c, names.reads) !== "accepted"
    ) {
        if (old !== undefined) deleteCookie(c, names.reader, options);
        return story.unique_read_count;
    }
    const purpose = [c.req.header("Purpose"), c.req.header("Sec-Purpose")].join(
        " ",
    );
    if (
        c.req.method !== "GET" ||
        /prefetch|prerender/i.test(purpose) ||
        /bot|crawler|spider|preview|headless|lighthouse|pagespeed/i.test(
            c.req.header("User-Agent") ?? "",
        )
    )
        return story.unique_read_count;
    const id =
        old && /^[a-f0-9]{64}$/i.test(old)
            ? old
            : Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
                  v.toString(16).padStart(2, "0"),
              ).join("");
    const reader = await recoveryHash(c, "read:" + story.id + ":" + id);
    const now = c.get("now");
    // Only the first INSERT increments the aggregate. An UPSERT refreshes the
    // retention clock without writing the story again, even during parallel GETs.
    const [_, state] = await c.env.DB.batch([
        c.env.DB.prepare(
            "INSERT INTO reader_uniques(story,reader_hash,last_seen_at) SELECT id,?,? FROM stories WHERE id=? AND " +
                visible +
                " ON CONFLICT(story,reader_hash) DO UPDATE SET last_seen_at=excluded.last_seen_at WHERE last_seen_at<excluded.last_seen_at",
        ).bind(reader, now, story.id, now),
        c.env.DB.prepare(
            "SELECT unique_read_count FROM stories WHERE id=? AND " + visible,
        ).bind(story.id, now),
    ]);
    const row = state!.results[0] as { unique_read_count: number } | undefined;
    if (!row) return story.unique_read_count;
    setCookie(c, names.reader, id, {
        ...options,
        maxAge: catalog.retention * day,
    });
    return row.unique_read_count;
}

// Bounded maintenance can run without a request or any visitor identifiers.
export async function cleanupReads(db: D1Database, now: string) {
    let removed = 0;
    const prune = db
        .prepare(
            "DELETE FROM reader_uniques WHERE rowid IN (SELECT rowid FROM reader_uniques WHERE last_seen_at<datetime(?,?) ORDER BY last_seen_at LIMIT ?)",
        )
        .bind(now, "-" + catalog.retention + " days", preferences.batch);
    for (let i = 0; i < preferences.batches; i++) {
        const n = (await prune.run()).meta.changes;
        removed += n;
        if (n < preferences.batch) break;
    }
    return removed;
}
