import { isolatedFrame } from "./measurement-frame";
import { markVisit, privateSignal } from "./local-counts";
import {
    placementScript,
    publicAnalytics,
    measurementScript,
} from "./public-analytics";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import catalog from "../.generated/catalog.json";
import { byNewest, lang, visible, type Language, type Story } from "./data";
import {
    granted,
    grants,
    type ReaderApp,
    type ReaderContext as C,
} from "./grants";
import { digest, recoveryHash } from "./session";
import { monday } from "./navigation";
import { uuid, type ReaderStory } from "./detail-data";

// Shared by the queue, decision form and conditional SQL update. This permits
// feed-only review, never a slot directly above an open discussion form.
export const feedReviewSql =
    "EXISTS(SELECT 1 FROM staff_settings WHERE id=1 AND (home_slot_enabled=1 OR topic_slot_enabled=1))";
export const adChecks = new Hono<ReaderApp>();
export const surfaces = ["story", "home", "topic"] as const;
export type Surface = (typeof surfaces)[number];
export type Toggle =
    | "ads_enabled"
    | "ga4_enabled"
    | "ads_txt_enabled"
    | `${Surface}_slot_enabled`;
export type Identifier =
    | "ga4_measurement_id"
    | "adsense_client_id"
    | `${Surface}_slot_id`
    | `mobile_${Surface}_slot_id`;
export type Settings = Record<Toggle, number> &
    Record<Identifier, string | null> & { lock_version: number };
export const gaId = /^G-[A-Z0-9]{6,20}$/,
    clientId = /^ca-pub-[0-9]{16}$/,
    slotId = /^[0-9]{6,20}$/;
export const defaults: Settings = {
    lock_version: 1,
    ga4_measurement_id: null,
    ga4_enabled: 0,
    ads_enabled: 0,
    ads_txt_enabled: 0,
    adsense_client_id: null,
    story_slot_enabled: 0,
    story_slot_id: null,
    mobile_story_slot_id: null,
    home_slot_enabled: 0,
    home_slot_id: null,
    mobile_home_slot_id: null,
    topic_slot_enabled: 0,
    topic_slot_id: null,
    mobile_topic_slot_id: null,
};
export async function readSettings(c: C): Promise<Settings> {
    return (
        (await c.env.DB.prepare(
            "SELECT * FROM staff_settings WHERE id=1",
        ).first<Settings>()) ?? defaults
    );
}

// Miniflare can only simulate tags. Production requires a separate deployment approval.
const simulated = (c: C) =>
    c.env.LAB === "synthetic" &&
    (c.env.TEST_TAGS === "analytics" || c.env.TEST_TAGS === "both");
const liveAds = (c: C) => publicAnalytics(c) && c.env.SERVICES?.ads === true;
const cmp = (c: C) =>
    (simulated(c) && c.env.TEST_TAGS === "both") || liveAds(c);
const adConsent = (c: C) =>
    cmp(c) && consent(c, "ads") && (!liveAds(c) || !privateSignal(c));
const traffic = (c: C) =>
    c.env.LAB === "synthetic" && c.env.TEST_TRAFFIC === "aggregate";
const cookies = catalog.languages[0]!.consent.cookies;
const consent = (c: C, key: "ads" | "analytics" | "traffic") =>
    getCookie(c, cookies[key]) === "accepted";
const eligible = (c: C) =>
    c.req.method === "GET" &&
    !/prefetch|prerender/i.test(
        [c.req.header("Purpose"), c.req.header("Sec-Purpose")].join(" "),
    ) &&
    !/bot|crawler|spider|preview|headless|lighthouse|pagespeed/i.test(
        c.req.header("User-Agent") ?? "",
    );

export function publisher(s: Settings) {
    return s.ads_txt_enabled &&
        s.adsense_client_id &&
        clientId.test(s.adsense_client_id)
        ? "google.com, " +
              s.adsense_client_id.slice(3) +
              ", DIRECT, f08c47fec0942fa0\n"
        : null;
}
export async function publisherRecord(c: C) {
    if (!simulated(c)) return null;
    return publisher(await readSettings(c));
}
export function analyticsBlock(c: C, s: Settings) {
    if (!simulated(c) && !publicAnalytics(c)) return "environment";
    if (!s.ga4_enabled) return "workspace_disabled";
    if (!gaId.test(s.ga4_measurement_id ?? "")) return "invalid";
    return null;
}
export function adBlock(c: C, s: Settings, surface: Surface = "story") {
    if (!cmp(c) || (liveAds(c) && surface === "story")) return "environment";
    return adConfigurationBlock(s, surface);
}
// The operator may be outside the approved region. This helper is for
// settings labels only. Public delivery always goes through adBlock.
export function adSettingsBlock(c: C, s: Settings, surface: Surface) {
    if (!publicAnalytics(c) || !c.env.SERVICES?.scopes?.ads)
        return adBlock(c, s, surface);
    if (surface === "story") return "environment";
    return adConfigurationBlock(s, surface);
}
function adConfigurationBlock(s: Settings, surface: Surface) {
    if (!s.ads_enabled) return "ads";
    if (!s[`${surface}_slot_enabled`]) return "slot";
    const mobile = s[`mobile_${surface}_slot_id`];
    if (
        !publisher(s) ||
        !slotId.test(s[`${surface}_slot_id`] ?? "") ||
        (mobile !== null && !slotId.test(mobile))
    )
        return "invalid";
    return null;
}
// An absent choice and an explicit refusal must never be interchangeable.
// Unknown cookie values, non-public deployments and privacy signals fail closed.
export function analyticsMode(c: C) {
    const choice = getCookie(c, cookies.analytics);
    if (simulated(c)) return choice === "accepted" ? "full" : null;
    if (!publicAnalytics(c) || privateSignal(c)) return null;
    if (choice === "accepted") return "full";
    return choice === undefined && c.env.SERVICES?.advanced ? "limited" : null;
}
function analyticsRequest(c: C) {
    return analyticsMode(c) !== null;
}
export async function externalPermissions(c: C) {
    const active = eligible(c) && analyticsRequest(c);
    const settings = active ? await readSettings(c) : defaults;
    const version = c.req.query("version");
    const valid =
        active &&
        !analyticsBlock(c, settings) &&
        (!version || version === String(settings.lock_version));
    const limited = valid && analyticsMode(c) === "limited";
    return {
        // Legacy clients must never interpret a limited signal as consent.
        analytics: valid && !limited,
        ...(limited ? { cookieless: true } : {}),
        ads: adConsent(c),
    };
}

// This always-empty frame is gated separately from other private endpoints.
adChecks.get("/:locale/external-consent/frame", (c) => {
    const l = lang(c.req.param("locale"));
    if (
        !l ||
        !publicAnalytics(c) ||
        !eligible(c) ||
        privateSignal(c) ||
        new URL(c.req.url).search ||
        c.req.header("Sec-Fetch-Dest") !== "iframe" ||
        c.req.header("Sec-Fetch-Site") !== "same-origin"
    )
        return c.notFound();
    c.header("Cache-Control", "private, no-store");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    return isolatedFrame(c, l.segment, l.code, catalog.site);
});
export type ReadingSurface = "home" | "topic" | "subtopic" | "confession";
export function measurementDecision(
    c: C,
    surface: ReadingSurface,
    author = false,
    s?: Settings,
) {
    const u = new URL(c.req.url);
    const dest = c.req.header("Sec-Fetch-Dest");
    const deny = (
        reason:
            | "private_surface"
            | "privacy_signal"
            | "unsafe_parameters"
            | "disabled"
            | "no_consent"
            | "check_failed"
            | "invalid_config",
    ) => ({ surface, allowed: false, reason });
    if (author || !eligible(c) || (dest && dest !== "document"))
        return deny("private_surface");
    if (privateSignal(c)) return deny("privacy_signal");
    for (const [key, value] of u.searchParams) {
        if (surface === "confession" || u.searchParams.getAll(key).length !== 1)
            return deny("unsafe_parameters");
        if (key === "page" && /^[1-9]\d*$/.test(value)) continue;
        if (key === "sort" && ["new", "weekly", "popular"].includes(value))
            continue;
        return deny("unsafe_parameters");
    }
    if (!publicAnalytics(c)) return deny("disabled");
    if (!analyticsRequest(c)) return deny("no_consent");
    if (!s) return deny("check_failed");
    if (!s.ga4_enabled) return deny("disabled");
    if (!gaId.test(s.ga4_measurement_id ?? "")) return deny("invalid_config");
    return { surface, allowed: true, reason: "eligible" };
}
type Feed = { sort: string; page: number; cat?: string; sub?: string };
type Card = Pick<Story, "id" | "public_id" | "locale"> & {
    ad_decision?: string;
    public_revision?: number | null;
    visibility_version?: number;
    origin?: string;
};
const allowed = (l: Language) => !catalog.staff.excludedAds.includes(l.code);
const unix = () => Math.floor(Date.now() / 1000);
const feedPath = (l: Language, { sort, page, cat }: Feed, expires: number) => {
    const q = new URLSearchParams();
    if (cat) q.set("category", cat);
    q.set("sort", sort);
    q.set("page", String(page));
    q.set("expires", String(expires));
    return "/" + l.segment + "/feed/ad-check?" + q.toString();
};
const signature = (c: C, path: string) =>
    recoveryHash(c, "ad-check:v1|" + path);
async function selection(c: C, l: Language): Promise<Feed | undefined> {
    const u = new URL(c.req.url),
        q = u.searchParams,
        sort = q.get("sort") ?? "",
        cat = q.get("category") ?? undefined,
        page = Number(q.get("page")),
        expires = Number(q.get("expires")),
        received = q.get("signature") ?? "";
    if (
        !c.env.TEST_KEY?.startsWith("base64:") ||
        !/^[a-f0-9]{64}$/.test(received) ||
        !Number.isSafeInteger(expires) ||
        expires < unix() ||
        !Object.hasOwn(l.orders, sort) ||
        (cat !== undefined && !Object.hasOwn(l.categories, cat)) ||
        !Number.isSafeInteger(page * catalog.size) ||
        page < 1 ||
        !Number.isInteger(page)
    )
        return;
    const fields = { sort, page, cat },
        path = feedPath(l, fields, expires);
    if (u.pathname + u.search !== path + "&signature=" + received) return;
    const bytes = new TextEncoder();
    if (
        !crypto.subtle.timingSafeEqual(
            bytes.encode(received),
            bytes.encode(await signature(c, path)),
        )
    )
        return;
    return fields;
}
async function feedVersion(
    c: C,
    l: Language,
    s: Settings,
    surface: Surface,
    rows: Card[],
) {
    if (
        !allowed(l) ||
        rows.length <= catalog.staff.feedAfter ||
        adBlock(c, s, surface) ||
        rows.some(
            (r) =>
                r.locale !== l.code ||
                r.ad_decision !== "approved" ||
                !["guest", "staff"].includes(r.origin ?? "") ||
                !r.visibility_version,
        )
    )
        return;
    const access = await grants(c);
    const matches = await c.env.DB.prepare(
        "SELECT count(*) AS n FROM stories WHERE id IN (SELECT value FROM json_each(?)) AND " +
            visible +
            " AND locale=? AND origin!='ai' AND ad_decision='approved' AND id NOT IN (" +
            granted +
            ")",
    )
        .bind(
            JSON.stringify(rows.map((r) => r.id)),
            c.get("now"),
            l.code,
            ...access.stories,
        )
        .first<number>("n");
    if (matches !== rows.length) return;
    return digest(
        JSON.stringify([
            surface,
            s.lock_version,
            ...rows.map((r) => [
                r.public_id,
                r.public_revision,
                r.visibility_version,
            ]),
        ]),
    );
}
async function storyCandidate(c: C, l: Language, id: string) {
    const access = await grants(c);
    return c.env.DB.prepare(
        "SELECT visibility_version,ad_decision,reviews_open FROM stories WHERE locale=? AND public_id=? AND " +
            visible +
            " AND id NOT IN (" +
            granted +
            ")",
    )
        .bind(l.code, id, c.get("now"), ...access.stories)
        .first<{
            visibility_version: number;
            ad_decision: string;
            reviews_open: number;
        }>();
}
function storyVersion(
    c: C,
    l: Language,
    s: Settings,
    row: Awaited<ReturnType<typeof storyCandidate>>,
) {
    return row &&
        !row.reviews_open &&
        allowed(l) &&
        row.ad_decision === "approved" &&
        !adBlock(c, s)
        ? s.lock_version + "-" + row.visibility_version
        : undefined;
}
async function aggregate(
    c: C,
    l: Language,
    table: "staff_tag_months" | "public_traffic_months",
    surface: Surface,
    slot: boolean,
) {
    await c.env.DB.prepare(
        "INSERT INTO " +
            table +
            " (month,locale,surface,responses,slot_responses) VALUES(?,?,?,1,?) ON CONFLICT(month,locale,surface) DO UPDATE SET responses=responses+1,slot_responses=slot_responses+excluded.slot_responses",
    )
        .bind(c.get("now").slice(0, 7), l.code, surface, Number(slot))
        .run();
}
function sink(c: C, analytics: boolean, version?: string, check?: string) {
    if (!analytics && !version) return;
    c.header("Cache-Control", "private, no-store");
    if (analytics) c.header("X-Lab-Analytics", "eligible");
    if (version && check) {
        c.header("X-Lab-Ad-Version", version);
        c.header("X-Lab-Ad-Check", check);
    }
}
async function requested(c: C) {
    const analytics = analyticsRequest(c),
        ads = adConsent(c);
    return {
        analytics,
        ads,
        totals: traffic(c) && consent(c, "traffic"),
        s:
            analytics || ads
                ? await readSettings(c).catch(() => defaults)
                : defaults,
    };
}
export async function recordFeed(c: C, l: Language, feed: Feed, rows: Story[]) {
    markVisit(c, l, feed.sub ? "subtopic" : feed.cat ? "topic" : "home");
    if (!eligible(c)) return;
    if (feed.sub) {
        if (!publicAnalytics(c) || !analyticsRequest(c)) return;
        const s = await readSettings(c).catch(() => defaults);
        if (measurementDecision(c, "subtopic", false, s).allowed)
            return measurementScript(
                c,
                l,
                s,
                "subtopic",
                analyticsMode(c) === "limited",
            );
        return;
    }
    const { analytics, ads, totals, s } = await requested(c);
    const surface = feed.cat ? "topic" : "home";
    const version =
        ads && (!liveAds(c) || !new URL(c.req.url).search)
            ? await feedVersion(c, l, s, surface, rows)
            : undefined;
    let check: string | undefined;
    if (version) {
        const path = feedPath(
            l,
            feed,
            unix() + 60 * catalog.staff.feedCheckMinutes,
        );
        check = path + "&signature=" + (await signature(c, path));
        if (!liveAds(c))
            c.header("X-Lab-Ad-After", String(catalog.staff.feedAfter));
    }
    if (totals)
        await aggregate(c, l, "public_traffic_months", surface, !!version);
    const measured = analytics && !analyticsBlock(c, s);
    if (publicAnalytics(c)) {
        const tracking = measurementDecision(c, surface, false, s).allowed
            ? measurementScript(
                  c,
                  l,
                  s,
                  surface,
                  analyticsMode(c) === "limited",
              )
            : undefined;
        if (version && check && liveAds(c))
            return (
                <>
                    {tracking}
                    {placementScript(c, l, s, surface, version, check)}
                </>
            );
        return tracking;
    }
    sink(c, measured, version, check);
}
export async function recordStory(
    c: C,
    l: Language,
    story: ReaderStory,
    discussion = false,
    author = false,
) {
    if (!author) markVisit(c, l, "story");
    if (publicAnalytics(c)) {
        // The detail handler has already resolved the public, approved version.
        // Never share the reader document with the analytics provider or a story ad.
        if (author || !analyticsRequest(c)) return;
        const s = await readSettings(c).catch(() => undefined);
        if (s && measurementDecision(c, "confession", author, s).allowed)
            return measurementScript(
                c,
                l,
                s,
                "confession",
                analyticsMode(c) === "limited",
            );
        return;
    }
    if (!eligible(c)) return;
    const { analytics, ads, totals, s } = await requested(c);
    if (!analytics && !ads && !totals) return;
    const row = await storyCandidate(c, l, story.public_id);
    if (
        !row ||
        row.visibility_version !== (story as Card).visibility_version ||
        row.reviews_open !== story.reviews_open
    )
        return;
    const version = ads ? storyVersion(c, l, s, row) : undefined;
    const measured = !row.reviews_open && analytics && !analyticsBlock(c, s);
    if (measured && ads && !adBlock(c, s))
        await aggregate(c, l, "staff_tag_months", "story", !!version);
    if (totals)
        await aggregate(c, l, "public_traffic_months", "story", !!version);
    sink(
        c,
        measured,
        version,
        "/" + l.segment + "/confession/" + story.public_id + "/ad-check",
    );
}
const checkable = (c: C) =>
    eligible(c) && adConsent(c) && !!c.req.header("X-Ad-Version");
function complete(c: C, status: 204 | 403 | 404) {
    return c.body(null, status, {
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
        "Referrer-Policy": "no-referrer",
    });
}
adChecks.get("/:locale/confession/:id/ad-check", async (c) => {
    const l = lang(c.req.param("locale")),
        id = c.req.param("id");
    if (!l || !uuid.test(id) || !checkable(c) || !allowed(l))
        return complete(c, 404);
    const row = await storyCandidate(c, l, id);
    const version = storyVersion(c, l, await readSettings(c), row);
    return complete(
        c,
        version && version === c.req.header("X-Ad-Version") ? 204 : 404,
    );
});
adChecks.get("/:locale/feed/ad-check", async (c) => {
    const l = lang(c.req.param("locale"));
    if (!l) return complete(c, 404);
    // Laravel runs signed:relative before entering the consent-aware controller.
    // An unsigned URL must not disclose whether this visitor accepted ads.
    const feed = await selection(c, l);
    if (!feed) return complete(c, 403);
    if (!checkable(c) || !allowed(l)) return complete(c, 404);
    const { cat, sort, page } = feed,
        now = c.get("now"),
        s = await readSettings(c),
        surface = cat ? "topic" : "home";
    if (adBlock(c, s, surface)) return complete(c, 404);
    const rows = (
        await c.env.DB.prepare(
            "SELECT id,locale,public_id,public_revision,visibility_version,origin,ad_decision FROM stories WHERE locale=? AND " +
                visible +
                (cat ? " AND category_key=?" : "") +
                (sort === "weekly" ? " AND published_at>=?" : "") +
                (sort === "popular"
                    ? " ORDER BY active_supports*?+commenters*? DESC,published_at DESC,id DESC LIMIT ? OFFSET ?"
                    : byNewest),
        )
            .bind(
                l.code,
                now,
                ...(cat ? [cat] : []),
                ...(sort === "weekly" ? [monday(now)] : []),
                ...(sort === "popular"
                    ? [catalog.weights.support, catalog.weights.commenter]
                    : []),
                catalog.size,
                (page - 1) * catalog.size,
            )
            .all<Card>()
    ).results;
    const version = await feedVersion(c, l, s, surface, rows);
    return complete(
        c,
        version && version === c.req.header("X-Ad-Version") ? 204 : 404,
    );
});
