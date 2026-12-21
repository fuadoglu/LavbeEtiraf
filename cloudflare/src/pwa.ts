import catalog from "../.generated/catalog.json";
import { type Language } from "./data";

export function manifest(l: Language, origin: string) {
    const start = "/" + l.segment;
    return {
        id: start,
        name: l.title + " · " + catalog.site,
        short_name: catalog.site,
        description: l.title,
        lang: l.code,
        start_url: start,
        scope: "/",
        display: "standalone",
        background_color: catalog.theme.day.page,
        theme_color: catalog.theme.day.page,
        icons: [
            ...[192, 512].map((n) => ({
                src: origin + "/icons/lavbe-feather-" + n + ".png",
                sizes: n + "x" + n,
                type: "image/png",
                purpose: "any",
            })),
            {
                src: origin + "/icons/lavbe-feather.svg",
                sizes: "any",
                type: "image/svg+xml",
                purpose: "any",
            },
        ],
    };
}

const staticFile =
    /^\/(?:sw\.js|offline\.html|offline-copy\.json|favicon\.ico|icons\/(?:[\w-]+\/)*[\w.-]+\.(?:svg|png)|build\/assets\/[\w.-]+-[\w-]{8,}\.(?:css|js|woff2?|png|svg|webp))$/;
export function isStatic(path: string) {
    return staticFile.test(path);
}
