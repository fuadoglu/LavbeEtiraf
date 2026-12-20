import { WorkerEntrypoint } from "cloudflare:workers";
import app from "./index";
import { lang, languages } from "./data";

// This entrypoint has no public HTTP reader. Only a service binding can
// invoke read(). Never forward request headers, identity or arbitrary URLs.
type Preview = { REHEARSAL_DB: D1Database; PURPOSE: string };
const purpose = "private-reader-v1";
const headers = {
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
    "Referrer-Policy": "no-referrer",
};
const denied = () => new Response(null, { status: 403, headers });

function allowed(path: string) {
    if (typeof path !== "string" || path.length > 170) return false;
    const route =
        /^\/([a-z-]+)(?:\/(?:topics\/[a-z-]+(?:\/[a-z-]+)?|confession\/00000000-0000-4000-8000-\d{12}))?(?:\?(?:page=[1-9]\d?|sort=(?:weekly|popular)))?$/.exec(
            path,
        );
    return !!route && route[0] === path && !!lang(route[1]!);
}

export default class PrivateReader extends WorkerEntrypoint<Preview> {
    fetch() {
        return denied();
    }

    async read(origin: string, path: string): Promise<Response> {
        if (
            typeof origin !== "string" ||
            !/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?$/.test(
                origin,
            ) ||
            !allowed(path) ||
            this.env.PURPOSE !== purpose
        )
            return denied();
        try {
            const db = this.env.REHEARSAL_DB;
            const ok = await db
                .prepare(
                    "SELECT 1 AS ok FROM lavbe_rehearsal WHERE purpose=? AND " +
                        "(SELECT COUNT(*) FROM stories)=? AND " +
                        "NOT EXISTS (SELECT 1 FROM stories WHERE public_id NOT LIKE '00000000-0000-4000-8000-%')",
                )
                .bind(purpose, languages.length * 13)
                .first("ok");
            if (ok !== 1 || new URL(origin).origin !== origin) return denied();
            const response = await app.fetch(new Request(origin + path), {
                DB: db,
                LAB: "synthetic",
                CLOCK: "2026-12-16 12:00:00",
                INDEX_HEADER_MODE: "private",
                SCHEDULER_OWNER: "legacy",
            });
            if (
                response.status !== 200 ||
                response.headers.has("Location") ||
                !response.headers.get("Content-Type")?.startsWith("text/html")
            )
                return denied();
            const safe = new Headers(headers);
            safe.set("Content-Type", "text/html; charset=UTF-8");
            safe.set(
                "Content-Security-Policy",
                "default-src 'none'; style-src 'self'; img-src 'self' data:; font-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
            );
            return new Response(response.body, { headers: safe });
        } catch {
            return denied();
        }
    }
}
