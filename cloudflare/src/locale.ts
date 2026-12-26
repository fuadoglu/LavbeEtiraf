import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import {
    lang,
    languages,
    legalPages,
    subtopicQuery,
    visible,
    type Language,
    type Bindings,
} from "./data";
import { query } from "./navigation";
import catalog from "../.generated/catalog.json";
import { destination } from "./staff-destination";
import { legacy } from "./ownership";

const aliases: Record<string, string> = catalog.routing.language_aliases;
const countries: Record<string, string> = catalog.routing.country_defaults;
export function resolve(input = "") {
    const tag = input.trim().replaceAll("_", "-").toLowerCase();
    if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/.test(tag)) return;
    const canonical = (name: string) =>
        lang(
            (Object.hasOwn(aliases, name)
                ? aliases[name]!
                : name
            ).toLowerCase(),
        );
    return canonical(tag) ?? canonical(tag.split("-")[0]!);
}
export function negotiate(value: string) {
    const choices: { language: Language; weight: number }[] = [];
    for (const item of value.split(",")) {
        const [tag, ...params] = item.trim().split(";");
        if (!tag || !/^[a-z]{1,8}(?:-[a-z0-9]{1,8})*$/i.test(tag.trim()))
            continue;
        const language = resolve(tag);
        if (!language) continue;
        let weight = 1;
        for (const param of params) {
            if (!param.trim()) continue;
            const match = param.match(
                /^\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)\s*$/i,
            );
            if (!match) {
                weight = 0;
                break;
            }
            weight = Number(match[1]);
        }
        if (weight > 0) choices.push({ language, weight });
    }
    return choices.sort((a, b) => b.weight - a.weight)[0]?.language;
}
export const localeRoutes = new Hono<{
    Bindings: Bindings;
    Variables: { now: string };
}>();
localeRoutes.get("/", async (c) => {
    const cookie = getCookie(c, "lavbe_locale");
    const old =
        cookie && c.env.TEST_KEY && !resolve(cookie)
            ? await legacy("lavbe_locale", cookie, c.env.TEST_KEY)
            : undefined;
    const country = (c.req.header("CF-IPCountry") ?? "").trim().toUpperCase();
    const choice =
        resolve(old ?? cookie) ??
        negotiate(c.req.header("Accept-Language") ?? "") ??
        resolve(countries[country]) ??
        resolve(catalog.fallback)!;
    c.header("Vary", "Cookie, Accept-Language, CF-IPCountry");
    return c.redirect(new URL(c.req.url).origin + "/" + choice.segment, 302);
});
localeRoutes.on("GET", ["/:locale/fiction", "/:locale/fiction/:cat"], (c) => {
    const l = lang(c.req.param("locale")!);
    const cat = c.req.param("cat");
    if (!l || (cat && !Object.hasOwn(l.categories, cat))) return c.notFound();
    return c.redirect(
        new URL(c.req.url).origin +
            "/" +
            l.segment +
            (cat ? "/topics/" + cat : ""),
        301,
    );
});
localeRoutes.post("/:locale/language", async (c) => {
    const current = lang(c.req.param("locale"));
    if (!current) return c.notFound();
    const form = await c.req.parseBody({ all: true });
    if (
        typeof form.locale !== "string" ||
        (form.return_to !== undefined && typeof form.return_to !== "string")
    )
        return c.body(null, 422);
    const selected = lang(form.locale.toLowerCase());
    const raw = (form.return_to as string | undefined) ?? "";
    if (!selected || raw.length > 2048) return c.body(null, 422);
    const home = "/" + selected.segment;
    const to = async () => {
        const path = raw.split(/[?#]/, 1)[0]!;
        if (!/^\/[a-z0-9_/-]+$/.test(path) || path.includes("//")) return home;
        const [segment, resource, key, sub, extra] = path.slice(1).split("/");
        if (segment !== current.segment || extra !== undefined) return home;
        const data = new URL(raw, "https://example.invalid").searchParams;
        const cat = data.get("category") ?? "",
            child = data.get("subtopic") ?? "";
        if (
            resource === "moderation" &&
            key === "mfa" &&
            (sub === "enroll" || sub === "challenge")
        )
            return home + "/moderation/mfa/" + sub;
        if (resource === "moderation") {
            if (!sub && (key === "login" || key === "setup"))
                return home + "/moderation/" + key;
            if (
                ((!key ||
                    /^(profile|grants|audit|calendar|write|bulk-write|growth|settings|automation|participation|reports|appeals)$/.test(
                        key,
                    )) &&
                    !sub) ||
                (key &&
                    /^(reports|appeals|confessions)$/.test(key) &&
                    sub &&
                    /^[1-9]\d{0,18}$/.test(sub))
            )
                return destination(selected, path + "?" + data);
            return home;
        }
        if (resource === "write" && key === undefined) {
            if (!Object.hasOwn(selected.categories, cat))
                return home + "/write";
            return (
                home +
                "/write?category=" +
                cat +
                (Object.hasOwn(selected.categories[cat]!.subtopics, child)
                    ? "&subtopic=" + child
                    : "")
            );
        }
        if (resource === "my" && (!key || key === "device") && !sub) {
            const section = data.get("section") ?? "";
            return (
                home +
                "/my" +
                (key ? "/device" : "") +
                (["comments", "confessions", "drafts"].includes(section)
                    ? "?section=" + section
                    : "")
            );
        }
        if (
            resource === "legal" &&
            key &&
            !sub &&
            legalPages.some((name) => name === key)
        )
            return home + "/legal/" + key;
        if (
            resource &&
            key === undefined &&
            Object.hasOwn(selected.publisher, resource)
        )
            return home + "/" + resource;
        if ((resource === "search" || resource === "supported") && !key)
            return home + "/" + resource;
        if (resource === "fiction" && !sub)
            return key && Object.hasOwn(selected.categories, key)
                ? home + "/topics/" + key
                : home;
        if (resource && resource !== "topics") return home;
        let target = home;
        if (resource) {
            if (!key || !Object.hasOwn(selected.categories, key)) return home;
            target += "/topics/" + key;
            if (sub) {
                const found = await subtopicQuery(
                    c.env.DB,
                    c.get("now"),
                    selected,
                    key,
                )?.all<{ key: string }>();
                if (!found?.results.some((row) => row.key === sub)) {
                    const any = await c.env.DB.prepare(
                        "SELECT 1 FROM stories WHERE locale=? AND category_key=? AND " +
                            visible +
                            " LIMIT 1",
                    )
                        .bind(selected.code, key, c.get("now"))
                        .first();
                    return any ? target : home;
                }
                target += "/" + sub;
            }
        }
        const sort = data.get("sort") ?? "new";
        const p = data.get("page") ?? "";
        const keepPage =
            current === selected &&
            /^[1-9]\d*$/.test(p) &&
            Number.isSafeInteger(+p);
        return (
            target +
            query(
                Object.hasOwn(selected.orders, sort) ? sort : "new",
                keepPage ? +p : 1,
            )
        );
    };
    setCookie(c, "lavbe_locale", selected.segment, {
        secure: true,
        httpOnly: true,
        path: "/",
        sameSite: "Lax",
        maxAge: catalog.cookies.locale_minutes * 60,
    });
    return c.redirect(await to(), 303);
});
