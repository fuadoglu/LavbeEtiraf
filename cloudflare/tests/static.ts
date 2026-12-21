import { existsSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";

const root = resolve(".generated/static");
const mime: Record<string, string> = {
    ".css": "text/css",
    ".js": "text/javascript",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".png": "image/png",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".webp": "image/webp",
    ".html": "text/html",
    ".json": "application/json",
};
export function assets(request: Request) {
    const file = resolve(root, "." + new URL(request.url).pathname);
    const type = mime[extname(file)];
    if (!type || !file.startsWith(root + "/") || !existsSync(file))
        return new Response(null, { status: 404 });
    return new Response(request.method === "HEAD" ? null : readFileSync(file), {
        headers: { "Content-Type": type },
    });
}
