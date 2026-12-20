import { getContext } from "hono/context-storage";
import type { Child } from "hono/jsx";
import assets from "../.generated/assets.json";
import catalog from "../.generated/catalog.json";
import type { Language } from "./data";
import type { Staff } from "./staff-auth";

type Item = [string, string, string];
export function StaffPage({
    l,
    title,
    staff,
    csrf,
    children,
}: {
    l: Language;
    title: string;
    staff?: Staff | undefined;
    csrf: string;
    children: Child;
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
    const publish: Item[] = [
        ["/write", l.write.write_title, "pen-line"],
        ["/bulk-write", t.bulk_title, "book-open"],
    ];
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
    const current =
        c.req.path
            .slice(home.length)
            .replace(/^\/(reports|appeals)\/\d+$/, "/$1")
            .replace(/^\/confessions\/\d+$/, "") +
        (c.req.query("state") === "public" && c.req.path === home
            ? "?state=public"
            : "");
    const icon = (name: string) => (
        <img
            src={"/icons/lucide/" + name + ".svg"}
            class="icon-small"
            alt=""
            width="18"
            height="18"
        />
    );
    const active = groups
        .flatMap(([, items]) => items)
        .find(([uri]) => uri.split("?section=")[0] === current);
    return (
        <html lang={l.code}>
            <head>
                <meta charset="utf-8" />
                <meta
                    name="viewport"
                    content="width=device-width, initial-scale=1"
                />
                <meta name="robots" content="noindex, nofollow, noarchive" />
                <title>{title + " · " + catalog.site}</title>
                <link rel="icon" href="/icons/lavbe-feather.svg" />
                <link rel="stylesheet" href={assets.css[0]} />
                <link rel="stylesheet" href={assets.staff} />
                <script type="module" src={assets.js}></script>
            </head>
            <body class="moderation-body">
                <div class="app-shell">
                    <a class="skip-link" href="#main">
                        {l.skip}
                    </a>
                    <header class="site-header">
                        <a class="brand" href={"/" + l.segment}>
                            <img
                                src="/icons/lavbe-logo.svg"
                                width="112"
                                height="40"
                                alt={catalog.site}
                            />
                        </a>
                        {staff && (
                            <span class="moderation-account">
                                <bdi>{staff.name}</bdi>
                            </span>
                        )}
                        <details class="language-menu">
                            <summary
                                class="icon-button language-button"
                                aria-label={l.native}
                            >
                                <img
                                    class="language-flag"
                                    src={
                                        "/icons/flags/" +
                                        l.flag.toLowerCase() +
                                        ".svg"
                                    }
                                    alt=""
                                    width="24"
                                    height="24"
                                />
                            </summary>
                            <form
                                class="language-picker"
                                action={"/" + l.segment + "/language"}
                                method="post"
                            >
                                <input
                                    type="hidden"
                                    name="_token"
                                    value={csrf}
                                />
                                <input
                                    type="hidden"
                                    name="return_to"
                                    value={c.req.path}
                                />
                                <label for="locale-search">
                                    {l.nav.language_search}
                                </label>
                                <input
                                    id="locale-search"
                                    type="search"
                                    data-language-search=""
                                    autocomplete="off"
                                />
                                <div
                                    class="language-options"
                                    data-language-options=""
                                >
                                    {catalog.languages.map((locale) => (
                                        <button
                                            type="submit"
                                            name="locale"
                                            value={locale.segment}
                                            data-language-option=""
                                            data-search={locale.names}
                                            aria-current={
                                                l.code === locale.code
                                                    ? "true"
                                                    : undefined
                                            }
                                        >
                                            <img
                                                loading="lazy"
                                                src={
                                                    "/icons/flags/" +
                                                    locale.flag.toLowerCase() +
                                                    ".svg"
                                                }
                                                alt=""
                                                class="language-flag"
                                                height="32"
                                                width="32"
                                            />
                                            <span class="language-names">
                                                <span lang={locale.code}>
                                                    {locale.native}
                                                </span>
                                                <small lang="en">
                                                    {locale.english}
                                                </small>
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            </form>
                        </details>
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
                                        </summary>
                                        <nav
                                            class="moderation-navigation"
                                            aria-label={t.workspace_navigation}
                                        >
                                            {groups.map(([label, items]) => (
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
                                                                            uri.split(
                                                                                "?section=",
                                                                            )[0] ===
                                                                            current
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
                                            ))}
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
                                        <button type="submit">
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
                                    </header>
                                    <div class="workspace-body">{children}</div>
                                </section>
                            </div>
                        ) : (
                            children
                        )}
                    </main>
                </div>
            </body>
        </html>
    );
}
