import { raw } from "hono/html";
import { destination } from "./staff-destination";
import { getContext } from "hono/context-storage";
import type { Child } from "hono/jsx";
import assets from "../.generated/assets.json";
import catalog from "../.generated/catalog.json";
import type { Language } from "./data";
import { Icon, LanguageMenu, ThemeToggle } from "./feed";
import type { Staff } from "./staff-auth";

type Item = [string, string, string];
export function StaffPage({
    l,
    title,
    staff,
    csrf,
    children,
    current: selected,
}: {
    l: Language;
    title: string;
    staff?: Staff | undefined;
    csrf: string;
    children: Child;
    current?: string;
}) {
    const t = l.moderation,
        home = "/" + l.segment + "/moderation",
        c = getContext();
    const groups: [string, Item[]][] = [
        [
            t.workspace_review,
            [
                ["", t.queue_title, "book-open"],
                ["?state=public", t.published_title, "shield-check"],
                ["/participation", t.participation_queue, "message-circle"],
                ["/reports", t.reports_queue, "triangle-alert"],
                ["/appeals", t.appeals_queue, "route"],
            ],
        ],
    ];
    const writing: Item[] = [
        ["/write", l.write.write_title, "pen-line"],
        ["/bulk-write", t.bulk_title, "layers"],
    ];
    const publish = [...writing];
    if (staff?.admin)
        publish.push(["/calendar", l.calendar.title, "calendar-days"]);
    publish.push([
        staff?.admin ? "/automation" : "/automation?section=review",
        staff?.admin ? l.automation.title : l.automation.review,
        "sparkles",
    ]);
    groups.push([t.workspace_publish, publish]);
    if (staff?.admin)
        groups.push([
            t.workspace_admin,
            [
                ["/grants", t.grant_title, "users-round"],
                ["/settings", t.settings_title, "settings-2"],
                ["/growth", l.growth.title, "search"],
                ["/audit", t.audit_title, "calendar-days"],
                ["/profile", t.profile_title, "user-round"],
            ],
        ]);
    const section = c.req.path.slice(home.length).split("/")[1];
    // Search is a POST and detail pages carry the list state in their return URL.
    const current =
        selected ??
        (section === "confessions" || !section
            ? c.req.query(section ? "back[state]" : "state") === "public"
                ? "?state=public"
                : ""
            : "/" + section);
    const icon = (name: string) => <Icon name={name} cls="icon-small" />;
    const active = groups
        .flatMap(([, items]) => items)
        .find(([uri]) => uri.split("?section=")[0] === current);
    const pageIcon = active?.[2] ?? "shield-check";
    return (
        <>
            {raw("<!doctype html>")}
            <html lang={l.code} dir={l.dir} data-theme="day">
                <head>
                    <meta charset="utf-8" />
                    <meta
                        name="viewport"
                        content="width=device-width, initial-scale=1"
                    />
                    <meta
                        name="robots"
                        content="noindex, nofollow, noarchive"
                    />
                    <title>{title + " · " + catalog.site}</title>
                    <link
                        rel="manifest"
                        href={"/" + l.segment + "/manifest.webmanifest"}
                    />
                    <link
                        rel="apple-touch-icon"
                        href="/icons/lavbe-feather-192.png"
                    />
                    <link
                        rel="icon"
                        type="image/png"
                        sizes="32x32"
                        href={"/icons/page-favicons/" + pageIcon + ".png"}
                    />
                    <link
                        rel="icon"
                        type="image/svg+xml"
                        sizes="any"
                        href={"/icons/lucide/" + pageIcon + ".svg"}
                    />
                    <meta name="color-scheme" content="light dark" />
                    <meta
                        name="theme-color"
                        content={catalog.staffTheme.day.page}
                        data-day={catalog.staffTheme.day.page}
                        data-night={catalog.staffTheme.night.page}
                    />
                    <script src={assets.bootstrap}></script>
                    {assets.staffCss.map((url) => (
                        <link rel="stylesheet" href={url} />
                    ))}
                    <script type="module" src={assets.js}></script>
                </head>
                <body class="moderation-body">
                    <a class="skip-link" href="#main">
                        {l.skip}
                    </a>
                    <div class="app-shell">
                        <header class="site-header">
                            <a
                                class="brand"
                                href={"/" + l.segment}
                                aria-label={catalog.site}
                            >
                                <span
                                    class="brand-wordmark"
                                    aria-hidden="true"
                                ></span>
                            </a>
                            {staff && (
                                <div class="workspace-account">
                                    <span class="workspace-account-icon">
                                        <Icon
                                            name={
                                                staff.admin
                                                    ? "shield-check"
                                                    : "users-round"
                                            }
                                        />
                                    </span>
                                    <div>
                                        <strong>
                                            <bdi>{staff.name}</bdi>
                                        </strong>
                                        <span>
                                            {staff.admin
                                                ? t.grant_admin
                                                : t.grant_moderator}
                                        </span>
                                    </div>
                                </div>
                            )}
                            <div class="header-actions" data-nosnippet="">
                                <LanguageMenu
                                    l={l}
                                    csrf={csrf}
                                    returnTo={
                                        staff
                                            ? destination(
                                                  l,
                                                  c.req.path +
                                                      new URL(c.req.url).search,
                                              )
                                            : c.req.path
                                    }
                                />
                                <ThemeToggle l={l} />
                            </div>
                        </header>
                        <main
                            id="main"
                            tabindex={-1}
                            class="page-content page-content--moderation"
                        >
                            {staff ? (
                                <div class="moderation-workspace">
                                    <aside class="moderation-sidebar">
                                        <details
                                            class="moderation-menu"
                                            data-moderation-menu="(max-width: 900px)"
                                            open
                                        >
                                            <summary>
                                                <span class="workspace-nav-icon">
                                                    {icon("menu")}
                                                </span>
                                                <span class="workspace-nav-label">
                                                    {t.workspace_navigation}
                                                </span>
                                                <Icon
                                                    name="chevron-down"
                                                    cls="icon-small moderation-menu-chevron"
                                                />
                                            </summary>
                                            <nav
                                                class="moderation-navigation"
                                                aria-label={
                                                    t.workspace_navigation
                                                }
                                            >
                                                <div
                                                    class="workspace-finder"
                                                    data-staff-finder=""
                                                    hidden
                                                >
                                                    <label>
                                                        {icon("search")}
                                                        <input
                                                            type="search"
                                                            aria-label={
                                                                t.workspace_find
                                                            }
                                                            placeholder={
                                                                t.workspace_find
                                                            }
                                                            autocomplete="off"
                                                            spellcheck={false}
                                                        />
                                                    </label>
                                                    <p
                                                        role="status"
                                                        data-results={
                                                            l.searchPage
                                                                .search_results
                                                        }
                                                    ></p>
                                                </div>
                                                {groups.map(
                                                    ([label, items]) => (
                                                        <div class="workspace-navigation-group">
                                                            <p>{label}</p>
                                                            <ul>
                                                                {items.map(
                                                                    ([
                                                                        uri,
                                                                        name,
                                                                        mark,
                                                                    ]) => (
                                                                        <li>
                                                                            <a
                                                                                href={
                                                                                    home +
                                                                                    uri
                                                                                }
                                                                                aria-current={
                                                                                    uri ===
                                                                                    active?.[0]
                                                                                        ? "page"
                                                                                        : undefined
                                                                                }
                                                                            >
                                                                                <span class="workspace-nav-icon">
                                                                                    {icon(
                                                                                        mark,
                                                                                    )}
                                                                                </span>
                                                                                <span class="workspace-nav-label">
                                                                                    {
                                                                                        name
                                                                                    }
                                                                                </span>
                                                                            </a>
                                                                        </li>
                                                                    ),
                                                                )}
                                                            </ul>
                                                        </div>
                                                    ),
                                                )}
                                            </nav>
                                        </details>
                                        <form
                                            method="post"
                                            action={home + "/logout"}
                                            class="moderation-logout"
                                        >
                                            <input
                                                type="hidden"
                                                name="_token"
                                                value={csrf}
                                            />
                                            <button
                                                type="submit"
                                                aria-label={t.logout}
                                            >
                                                {icon("arrow-left")}
                                                <span>{t.logout}</span>
                                            </button>
                                        </form>
                                    </aside>
                                    <section
                                        class="moderation-main"
                                        aria-labelledby="moderation-page-title"
                                    >
                                        <header class="moderation-heading">
                                            <div class="moderation-heading-title">
                                                {active && (
                                                    <span class="moderation-heading-icon">
                                                        {icon(active[2])}
                                                    </span>
                                                )}
                                                <h1 id="moderation-page-title">
                                                    {title}
                                                </h1>
                                            </div>
                                            {selected !== undefined && (
                                                <div class="moderation-actions workspace-heading-actions">
                                                    {writing.map(
                                                        (
                                                            [uri, name, mark],
                                                            index,
                                                        ) => (
                                                            <a
                                                                class={
                                                                    "button " +
                                                                    (index
                                                                        ? "button-secondary"
                                                                        : "button-primary")
                                                                }
                                                                href={
                                                                    home + uri
                                                                }
                                                            >
                                                                {icon(mark)}
                                                                <span>
                                                                    {name}
                                                                </span>
                                                            </a>
                                                        ),
                                                    )}
                                                </div>
                                            )}
                                        </header>
                                        <div class="workspace-body">
                                            {children}
                                        </div>
                                    </section>
                                </div>
                            ) : (
                                children
                            )}
                        </main>
                    </div>
                </body>
            </html>
        </>
    );
}
