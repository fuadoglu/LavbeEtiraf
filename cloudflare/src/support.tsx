import { cardQuery, supportQuery } from "./data";
import { Hono, type Context } from "hono";
import {
    lang,
    type Language,
    type Bindings,
    type Story,
    visible,
    visibleAs,
} from "./data";
import { sessionHash, csrfToken } from "./session";
import { Page, Cards } from "./view";
import { Icon } from "./feed";
import { Pagination } from "./search-page";
import catalog from "../.generated/catalog.json";
type App = { Bindings: Bindings; Variables: { now: string } };
export const supportRoutes = new Hono<App>();
export const requestKey = () =>
    Array.from(
        crypto.getRandomValues(new Uint8Array(catalog.reader.keyLength / 2)),
        (n) => n.toString(16).padStart(2, "0"),
    ).join("");
export const validKey = (key: unknown): key is string =>
    typeof key === "string" &&
    key.length === catalog.reader.keyLength &&
    /^[a-f0-9]+$/.test(key);
export async function supportState(c: Context<App>, id: string) {
    const sid = await sessionHash(c, false);
    const row = await supportQuery(c.env.DB, id, sid).first<{
        active: number;
        count: number;
    }>();
    return { active: !!row?.active, count: Number(row?.count ?? 0) };
}
export function Support({
    l,
    base,
    id,
    csrf,
    active,
    count,
}: {
    l: Language;
    base: string;
    id: string;
    csrf: string;
    active: boolean;
    count: number;
}) {
    const copy = active ? l.participation.unsupport : l.participation.support;
    return (
        <form
            method="post"
            action={base + "/confession/" + id + "/support"}
            class="participation-action support-action"
            data-reader-reaction="support"
            data-failure={l.failure}
        >
            <input
                type="hidden"
                name="_token"
                value={csrf}
                autocomplete="off"
            />
            <input
                type="hidden"
                name="action"
                value={active ? "unsupport" : "support"}
            />
            <input type="hidden" name="idempotency_key" value={requestKey()} />
            <button
                class="button button-secondary"
                aria-label={copy}
                aria-describedby="story-support-count"
                aria-pressed={active ? "true" : "false"}
                type="submit"
            >
                <span class="support-indicator">
                    <Icon name="heart" />
                    <span
                        class="support-count"
                        aria-hidden="true"
                        data-count={count.toLocaleString(l.code)}
                    >
                        <span hidden id="story-support-count">
                            {count.toLocaleString(l.code)}
                        </span>
                    </span>
                </span>
                <span>{copy}</span>
            </button>
        </form>
    );
}
supportRoutes.post("/:locale/confession/:id/support", async (c) => {
    const l = lang(c.req.param("locale"));
    if (!l) return c.notFound();
    const form = await c.req.parseBody({ all: true });
    if (
        !validKey(form.idempotency_key) ||
        !(form.action === "support" || form.action === "unsupport")
    )
        return c.body(null, 422);
    // A form must use the session established on the detail GET. Generating a
    // session per retry would turn parallel submits into independent supporters.
    const sid = await sessionHash(c, false);
    if (!sid) return c.body(null, 403);
    const id = c.req.param("id"),
        want = Number(form.action === "support");
    const result = await c.env.DB.prepare(
        "INSERT INTO support_requests(device_hash,request_key,story,desired) SELECT ?,?,id,? FROM stories WHERE public_id=? AND locale=? AND " +
            visible +
            " ON CONFLICT(device_hash,request_key) DO UPDATE SET request_key=excluded.request_key WHERE story=excluded.story AND desired=excluded.desired RETURNING story",
    )
        .bind(sid, form.idempotency_key, want, id, l.code, c.get("now"))
        .first();
    if (!result) {
        // Return a conflict only for a still-public target in this language.
        const publicTarget = await c.env.DB.prepare(
            "SELECT 1 FROM stories WHERE public_id=? AND locale=? AND " +
                visible,
        )
            .bind(id, l.code, c.get("now"))
            .first();
        return publicTarget ? c.body(null, 409) : c.notFound();
    }
    return c.redirect(
        new URL(c.req.url).origin + "/" + l.segment + "/confession/" + id,
        302,
    );
});
supportRoutes.get("/:locale/supported", async (c) => {
    const l = lang(c.req.param("locale"));
    if (!l) return c.notFound();
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    const sid = await sessionHash(c, false),
        origin = new URL(c.req.url).origin,
        base = origin + "/" + l.segment;
    const page = Number(c.req.query("page") ?? 1),
        size = catalog.reader.pageSize;
    if (
        !Number.isSafeInteger(page) ||
        page < 1 ||
        page > Math.ceil(catalog.reader.maxSupported / size)
    )
        return c.notFound();
    const rows = sid
        ? (
              await c.env.DB.prepare(
                  cardQuery(
                      "SELECT s.*,count(*) OVER() total FROM (SELECT story,changed_at FROM support WHERE device_hash=? AND active=1 ORDER BY changed_at DESC,story DESC LIMIT ?) p JOIN stories s ON s.id=p.story WHERE " +
                          visibleAs("s") +
                          " ORDER BY p.changed_at DESC,s.id DESC LIMIT ? OFFSET ?",
                  ),
              )
                  .bind(
                      c.get("now"),
                      c.get("now"),
                      sid,
                      catalog.reader.maxSupported,
                      c.get("now"),
                      size,
                      (page - 1) * size,
                  )
                  .all<Story & { total: number }>()
          ).results
        : [];
    if (page > 1 && !rows.length) return c.notFound();
    const total = rows[0]?.total ?? 0,
        copy = l.participation;
    return c.html(
        <Page
            language={l}
            title={copy.supported_heading}
            heading={copy.supported_heading}
            rows={[]}
            origin={origin}
            iconName="heart"
            returnTo={c.req.path}
            csrf={csrfToken(c)}
            content={
                <section
                    class="supported-page"
                    aria-labelledby="supported-title"
                >
                    <header class="page-heading supported-heading">
                        <h1 id="supported-title">{copy.supported_heading}</h1>
                        {total > 0 && (
                            <span class="supported-count">{total}</span>
                        )}
                    </header>
                    {!rows.length ? (
                        <div class="supported-empty">
                            <span class="empty-mark" aria-hidden="true"></span>
                            <h2>{copy.supported_empty}</h2>
                            <p>{copy.supported_hint}</p>
                            <div class="supported-actions">
                                <a class="button button-primary" href={base}>
                                    <Icon name="book-open" cls="icon-small" />
                                    {l.write.back}
                                </a>
                                <a
                                    class="button button-secondary"
                                    href={base + "/search"}
                                >
                                    <Icon name="search" cls="icon-small" />
                                    {l.search}
                                </a>
                            </div>
                        </div>
                    ) : (
                        <>
                            <p class="muted">{copy.supported_hint}</p>
                            <div class="confession-feed feed-list">
                                <Cards
                                    language={l}
                                    origin={origin}
                                    rows={rows}
                                />
                            </div>
                            <Pagination
                                l={l}
                                page={page}
                                last={Math.ceil(total / size)}
                                href={(n) =>
                                    base +
                                    "/supported" +
                                    (n > 1 ? "?page=" + n : "")
                                }
                            />
                        </>
                    )}
                </section>
            }
        />,
    );
});
