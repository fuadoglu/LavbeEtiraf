import type PrivateReader from "./private-reader";
import { isStatic } from "./pwa";

type Bindings = { READER: Service<PrivateReader>; ASSETS: Fetcher };
const deny = () =>
    new Response(null, {
        status: 403,
        headers: {
            "Cache-Control": "private, no-store",
            "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
    });

// Local viewing window. The cloud service receives only the loopback origin and a permitted path.
// Disable both writes and background registration, even for a local browser.
export default {
    async fetch(request: Request, env: Bindings) {
        const url = new URL(request.url);
        if (
            request.method !== "GET" ||
            !["localhost", "127.0.0.1"].includes(url.hostname) ||
            (request.headers.has("Host") &&
                !/^(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?$/.test(
                    request.headers.get("Host")!,
                )) ||
            (request.headers.has("Origin") &&
                request.headers.get("Origin") !== url.origin) ||
            request.headers.get("Sec-Fetch-Site") === "cross-site"
        )
            return deny();
        if (
            isStatic(url.pathname) &&
            /\.(css|woff2?|png|svg|ico|webp)$/.test(url.pathname)
        ) {
            const asset = await env.ASSETS.fetch(
                new Request(url.origin + url.pathname, { redirect: "manual" }),
            );
            if (asset.status !== 200) return deny();
            const headers = new Headers(asset.headers);
            headers.set("Cache-Control", "private, no-store");
            headers.set("X-Robots-Tag", "noindex");
            return new Response(asset.body, { headers });
        }
        return env.READER.read(url.origin, url.pathname + url.search);
    },
} satisfies ExportedHandler<Bindings>;
