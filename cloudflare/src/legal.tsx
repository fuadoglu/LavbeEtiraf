import { withdrawalScript } from "./public-analytics";
import { Hono } from "hono";
import catalog from "../.generated/catalog.json";
import { isProduction, lang, legalPages, type Bindings } from "./data";
import { csrfToken } from "./session";
import { Page } from "./view";
import { ConsentControls } from "./consent";

export const legal = new Hono<{
    Bindings: Bindings;
    Variables: { now: string };
}>();
const publicEmail = new RegExp(catalog.publicEmailPattern, "i");
const related = {
    about: ["operator", "community"],
    contact: ["operator", "data_request", "illegal_content"],
    "editorial-policy": ["terms", "community", "illegal_content"],
} as const;

const paths = [
    "/:locale/legal/:page",
    "/:locale/:publisher{about|contact|editorial-policy}",
];
legal.on("GET", paths, (c) => {
    c.header("Cache-Control", "private, no-store, max-age=0");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    const language = lang(c.req.param("locale") ?? "");
    const name = legalPages.find((k) => k === c.req.param("page"));
    if (!language) return c.notFound();
    const slug = c.req.param("publisher");
    const publisher =
        slug && Object.hasOwn(related, slug)
            ? (slug as keyof typeof related)
            : undefined;
    const t = language.legal;
    const page:
        | {
              title: string;
              body: string;
              sections?: { heading: string; text: string }[];
          }
        | undefined = publisher
        ? language.publisher[publisher]
        : name
          ? t[name]
          : undefined;
    if (!page) return c.notFound();
    const url = new URL(c.req.url);
    const body = page.body
        .replaceAll(":retention_days", String(catalog.retention))
        .replaceAll(":site_name", catalog.site)
        .replaceAll(":site_domain", url.hostname);
    const base = "/" + language.segment + "/legal/";
    const rights = name === "privacy" || name === "data_request";
    const operator = isProduction(c.env)
        ? c.env.OPERATOR_NAME?.trim()
        : undefined;
    const notice = isProduction(c.env)
        ? c.env.OPERATOR_NOTICES?.[language.code]?.trim()
        : undefined;
    // This public contact is independent from the private sign-in address.
    const contact = isProduction(c.env)
        ? c.env.PRIVACY_EMAIL?.trim()
        : undefined;
    return c.html(
        <Page
            language={language}
            title={page.title}
            heading={page.title}
            rows={[]}
            origin={url.origin}
            returnTo={url.pathname}
            csrf={csrfToken(c)}
            content={
                <article class="reading-page" aria-labelledby="legal-title">
                    <h1 id="legal-title">{page.title}</h1>
                    <p>{body}</p>
                    {page.sections?.map((s) => (
                        <section class="legal-section">
                            <h2>{s.heading}</h2>
                            <p>{s.text}</p>
                        </section>
                    ))}
                    {(name === "cookies" || name === "privacy") && (
                        <section class="legal-section">
                            <h2>{t.advertising.heading}</h2>
                            <p>{t.advertising.cookies}</p>
                            <p>{t.advertising.choice}</p>
                            <p>
                                <a
                                    href="https://myadcenter.google.com/"
                                    rel="external nofollow noreferrer"
                                    referrerpolicy="no-referrer"
                                >
                                    {t.advertising.settings}
                                </a>
                            </p>
                            <p>
                                <a
                                    href="https://policies.google.com/technologies/partner-sites"
                                    rel="external nofollow noreferrer"
                                    referrerpolicy="no-referrer"
                                >
                                    {t.advertising.data}
                                </a>
                            </p>
                        </section>
                    )}
                    {isProduction(c.env) &&
                        (name === "cookies" || name === "privacy") && (
                            <>
                                <p>{language.telemetry.history}</p>
                                {c.env.SERVICES?.delivery && (
                                    <p>{language.telemetry.delivery_note}</p>
                                )}
                                {c.env.SERVICES?.advanced && (
                                    <p>
                                        {language.telemetry.advanced}{" "}
                                        {language.telemetry.advanced_note}
                                    </p>
                                )}
                            </>
                        )}
                    {name === "cookies" && (
                        <>
                            <p>{language.legalPage.preference}</p>
                            <ConsentControls l={language} />
                            {withdrawalScript(c)}
                        </>
                    )}
                    {rights && <p>{t.rights}</p>}
                    {(rights ||
                        name === "operator" ||
                        publisher === "contact") && (
                        <>
                            {notice?.split(/(?:\r?\n){2,}/).map((text) => (
                                <p>{text}</p>
                            ))}
                            {operator && (
                                <p>
                                    {t.operator.title} · {operator}
                                </p>
                            )}
                            {contact && publicEmail.test(contact) ? (
                                <p>
                                    {t.contact_label} ·{" "}
                                    <a href={"mailto:" + contact}>{contact}</a>
                                </p>
                            ) : (
                                <p>{t.contact_unavailable}</p>
                            )}
                        </>
                    )}
                    {publisher && (
                        <ul class="publisher-links">
                            {related[publisher].map((target) => (
                                <li>
                                    <a href={base + target}>
                                        {t[target].title}
                                    </a>
                                </li>
                            ))}
                        </ul>
                    )}
                    {name === "privacy" && (
                        <>
                            <p>
                                <a href={base + "data_request"}>
                                    {t.data_request.title}
                                </a>
                            </p>
                            <p>
                                <a href={base + "cookies"}>{t.cookies.title}</a>
                            </p>
                        </>
                    )}
                </article>
            }
        />,
    );
});
