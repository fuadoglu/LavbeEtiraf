import { assets } from "./static";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFileSync, readdirSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { fold } from "../src/search";

export const now = "2026-12-16 12:00:00";
export const origin = "http://localhost";
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const insert =
    "INSERT INTO stories (public_id,locale,category_key,subtopic,status,ever_public,approved,published_at,title,body,folded_title,folded_body,content_hash,author_alias) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)";
export function values(r: Record<string, any>) {
    const title = fold(r.title, r.locale),
        body = fold(r.body, r.locale);
    return [
        r.public_id,
        r.locale,
        r.category_key,
        r.subtopic,
        r.status,
        Number(r.ever_public || r.status === "public"),
        Number(r.status === "public"),
        r.published_at,
        r.title,
        r.body,
        title,
        body,
        hash(
            fold(r.body.normalize("NFKC"), r.locale)
                .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
                .trim(),
        ),
        r.author_alias ?? null,
    ];
}
export async function lab(
    rows: Record<string, any>[] = [],
    enabled = true,
    key?: string,
    mode: "compare" | "private" = "compare",
) {
    const mf = new Miniflare(
        convertV4MiniflareOptions({
            modules: true,
            scriptPath: ".generated/dist/index.js",
            compatibilityDate: "2026-05-01",
            compatibilityFlags: ["nodejs_als"],
            d1Databases: ["DB"],
            serviceBindings: { ASSETS: assets },
            bindings: enabled
                ? {
                      LAB: "synthetic",
                      INDEX_HEADER_MODE: mode,
                      CLOCK: now,
                      TEST_MFA_KEY:
                          "base64:" + randomBytes(32).toString("base64"),
                      TEST_KEY:
                          key ?? "base64:" + randomBytes(32).toString("base64"),
                  }
                : {},
            outboundService: () => new Response(null, { status: 403 }),
        }),
    );
    try {
        const db = await mf.getD1Database("DB");
        for (const file of readdirSync("migrations")
            .filter((f) => f.endsWith(".sql"))
            .sort()) {
            const sql = readFileSync("migrations/" + file, "utf8").trim();
            for (const s of sql
                .split(/;\s*(?=CREATE |ALTER |INSERT INTO staff_report_keys|$)/)
                .filter(Boolean))
                await db.prepare(s + ";").run();
        }
        for (let i = 0; i < rows.length; i += 40)
            await db.batch(
                rows
                    .slice(i, i + 40)
                    .map((r) => db.prepare(insert).bind(...values(r))),
            );
        return { mf, db };
    } catch (error) {
        await mf.dispose();
        throw error;
    }
}
