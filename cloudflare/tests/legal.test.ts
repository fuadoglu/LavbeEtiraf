import { parseHTML } from "linkedom";
import { expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { lab, origin } from "./lab";

const pages = [
    "terms",
    "community",
    "privacy",
    "cookies",
    "illegal_content",
    "data_request",
    "operator",
] as const;
test("seven informational pages in every language have local sections and no invented operator data", async () => {
    const { mf } = await lab();
    try {
        for (const l of catalog.languages) {
            const base = "/" + l.segment + "/legal/";
            for (const name of pages) {
                const copy = l.legal[name];
                const r = await mf.dispatchFetch(origin + base + name);
                expect(r.status).toBe(200);
                expect(r.headers.get("Cache-Control")).toContain("no-store");
                expect(r.headers.get("X-Robots-Tag")).toBe(
                    "noindex, nofollow, noarchive",
                );
                const { document: d } = parseHTML(await r.text());
                expect(d.documentElement.lang).toBe(l.code);
                expect(
                    d
                        .querySelector("meta[name=robots]")
                        ?.getAttribute("content"),
                ).toBe("noindex,nofollow");
                const page = d.querySelector("main article.reading-page")!;
                expect(page.querySelector("h1")?.textContent).toBe(copy.title);
                const expected = copy.body
                    .replaceAll(":site_name", catalog.site)
                    .replaceAll(":site_domain", "localhost")
                    .replaceAll(":retention_days", String(catalog.retention));
                expect(page.querySelector("p")?.textContent).toBe(expected);
                expect(page.textContent).not.toMatch(
                    /:(site_name|site_domain|retention_days|consent_days)/,
                );
                const sections = Array.from(
                    page.querySelectorAll(".legal-section"),
                    (s) => ({
                        heading: s.querySelector("h2")?.textContent,
                        text: s.querySelector("p")?.textContent,
                    }),
                );
                const expectedSections =
                    "sections" in copy ? [...copy.sections] : [];
                const disclosure = name === "privacy" || name === "cookies";
                const ads = l.legal.advertising;
                if (disclosure) {
                    expectedSections.push({
                        heading: ads.heading,
                        text: ads.cookies,
                    });
                    expect(page.textContent).toContain(ads.choice);
                }
                expect(sections).toEqual(expectedSections);
                for (const [url, label] of [
                    ["https://myadcenter.google.com/", ads.settings],
                    [
                        "https://policies.google.com/technologies/partner-sites",
                        ads.data,
                    ],
                ]) {
                    const links = d.querySelectorAll(
                        `[href="${url}"], [src="${url}"]`,
                    );
                    expect(links).toHaveLength(disclosure ? 1 : 0);
                    if (!disclosure) continue;
                    const link = links[0];
                    expect(link.localName).toBe("a");
                    expect(link.textContent).toBe(label);
                    expect(link.getAttribute("referrerpolicy")).toBe(
                        "no-referrer",
                    );
                    expect(link.getAttribute("rel")).toContain("noreferrer");
                }
                expect(page.querySelector('a[href^="mailto:"]')).toBeNull();
                if (name === "privacy" || name === "data_request")
                    expect(page.textContent).toContain(l.legal.rights);
                if (["privacy", "data_request", "operator"].includes(name))
                    expect(page.textContent).toContain(
                        l.legal.contact_unavailable,
                    );
                if (name === "privacy")
                    expect(
                        Array.from(page.querySelectorAll("a"), (a) =>
                            a.getAttribute("href"),
                        ),
                    ).toEqual([
                        "https://myadcenter.google.com/",
                        "https://policies.google.com/technologies/partner-sites",
                        base + "data_request",
                        base + "cookies",
                    ]);
                if (name === "cookies") {
                    expect(page.textContent).toContain(l.legalPage.preference);
                    const explanation = sections[1]!.text;
                    expect(explanation).toContain(l.consent.allow_all);
                    expect(explanation).toContain(l.consent.decline_all);
                    expect(explanation).toContain("Google Analytics");
                }
                const footer = d.querySelector(".site-footer-navigation")!;
                expect(footer.querySelectorAll("a")).toHaveLength(9);
                expect(footer.querySelector('a[href$="/operator"]')).toBeNull();
                expect(
                    footer
                        .querySelector('a[aria-current="page"]')
                        ?.getAttribute("href"),
                ).toBe(name === "operator" ? undefined : origin + base + name);
            }
        }
        for (const path of [
            "/az/legal/unknown",
            "/az/legal/contact_label",
            "/az/legal/constructor",
            "/zz/legal/privacy",
        ]) {
            expect((await mf.dispatchFetch(origin + path)).status).toBe(404);
        }
    } finally {
        await mf.dispose();
    }
});

test("publisher pages and footer are localized without tracking in every language", async () => {
    const { mf } = await lab([], true, undefined, "compare", "both");
    const slugs = ["about", "contact", "editorial-policy"] as const;
    try {
        for (const l of catalog.languages) {
            const base = origin + "/" + l.segment + "/";
            for (const slug of slugs) {
                const r = await mf.dispatchFetch(base + slug);
                expect(r.status).toBe(200);
                expect(r.headers.get("Cache-Control")).toContain("no-store");
                expect(r.headers.get("X-Robots-Tag")).toContain("noindex");
                const html = await r.text();
                const d = parseHTML(html).document;
                expect(d.documentElement.lang).toBe(l.code);
                const article = d.querySelector("main article.reading-page")!;
                const copy = l.publisher[slug];
                expect(article.querySelector("h1")?.textContent).toBe(
                    copy.title,
                );
                expect(article.querySelector("p")?.textContent).toBe(copy.body);
                expect(
                    Array.from(article.querySelectorAll("section"), (s) => ({
                        heading: s.querySelector("h2")?.textContent,
                        text: s.querySelector("p")?.textContent,
                    })),
                ).toEqual(copy.sections);
                expect(article.querySelector('a[href^="mailto:"]')).toBeNull();
                if (slug === "contact")
                    expect(article.textContent).toContain(
                        l.legal.contact_unavailable,
                    );
                if (slug !== "editorial-policy")
                    expect(
                        article.querySelector(
                            'a[href="' +
                                new URL(base).pathname +
                                'legal/operator"]',
                        ),
                    ).not.toBeNull();
                const footer = d.querySelector(".site-footer-navigation")!;
                const links = Array.from(footer.querySelectorAll("a"));
                expect(links.map((a) => a.getAttribute("href"))).toEqual([
                    ...slugs.map((k) => base + k),
                    ...pages.slice(0, 6).map((k) => base + "legal/" + k),
                ]);
                expect(
                    links
                        .filter(
                            (a) => a.getAttribute("aria-current") === "page",
                        )
                        .map((a) => a.getAttribute("href")),
                ).toEqual([base + slug]);
                expect(html).not.toContain("myadcenter.google.com");
                expect(html).not.toContain(
                    "policies.google.com/technologies/partner-sites",
                );
                expect(html).not.toMatch(
                    /adsbygoogle\.js|googletagmanager\.com|data-ad-slot|data-lab-ad/,
                );
            }
        }
        for (const path of [
            "/xx/contact",
            "/az/editorial",
            "/az/about/extra",
            "/az/legal/contact",
            "/az/constructor",
        ]) {
            expect((await mf.dispatchFetch(origin + path)).status).toBe(404);
        }
    } finally {
        await mf.dispose();
    }
});
