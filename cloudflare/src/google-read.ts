import { realtimeQuota, type quotaDiagnostic } from "./realtime-quota";
import { epoch, sqlTime } from "./staff-calendar";

export const inspectURL =
    "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const authURL = "https://oauth2.googleapis.com/token";
const base64 = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "");
const json = (v: unknown) =>
    base64(new TextEncoder().encode(JSON.stringify(v)));
type Failure =
    | "denied"
    | "quota"
    | "secret"
    | "unauthorized"
    | "request"
    | "upstream"
    | "timeout"
    | "partial"
    | "delayed";

const reasons = [
    "SERVICE_DISABLED",
    "ACCESS_TOKEN_SCOPE_INSUFFICIENT",
] as const;
export function denialCode(value: unknown) {
    return value === "PERMISSION_DENIED"
        ? value
        : (reasons.find((reason) => reason === value) ?? null);
}
// Only structured, recognized constants can leave the response parser.
// A bare 403 does not identify a missing role, scope or disabled service.
function forbidden(body: string) {
    try {
        const error = JSON.parse(body)?.error;
        if (Array.isArray(error?.details)) {
            for (const detail of error.details) {
                if (
                    detail?.["@type"] !==
                    "type.googleapis.com/google.rpc.ErrorInfo"
                )
                    continue;
                const code = denialCode(detail.reason);
                if (code) return code;
            }
        }
        if (error?.status === "PERMISSION_DENIED") return "PERMISSION_DENIED";
    } catch {
        // Proxies can return HTML or an empty body. Preserve the HTTP status.
    }
    return null;
}
export class ProviderError extends Error {
    constructor(
        readonly state: Failure,
        readonly wait = 0,
        readonly http: number | null = null,
        readonly code:
            | ReturnType<typeof denialCode>
            | ReturnType<typeof quotaDiagnostic>["code"] = null,
        readonly retryAt = 0,
        readonly quotaLimit?: ReturnType<typeof quotaDiagnostic>["quotaLimit"],
        readonly receivedAt = 0,
    ) {
        super("Google report");
    }
}
type Send = typeof fetch;
export async function request<T>(
    send: Send,
    url: string,
    init: RequestInit,
    report?: "realtime",
) {
    // Only the scheduled single-URL inspection gets a longer wait.
    // No additional attempt or deadline extension for OAuth or reports.
    const signal = AbortSignal.timeout(
        url === inspectURL && init.method === "POST" ? 15_000 : 7_000,
    );
    try {
        // This Workers compatibility date rejects redirect: "error" before
        // sending. Never forward an assertion or bearer token across a hop.
        const r = await send(url, { ...init, redirect: "manual", signal });
        if (r.status >= 300 && r.status < 400)
            throw new ProviderError("request");
        if (!r.ok) {
            const raw = r.headers.get("Retry-After") || "";
            const received = Date.now();
            const retryAt = /^\d+$/.test(raw)
                ? received + Number(raw) * 1000
                : Date.parse(raw);
            const seconds = Math.ceil((retryAt - received) / 1000);
            const wait = Math.max(0, Math.min(86400, seconds || 0));
            const body = r.status === 403 ? await r.text() : "";
            const diagnostic =
                r.status === 429 && report === "realtime"
                    ? await realtimeQuota(r)
                    : undefined;
            const quota =
                r.status === 429 ||
                (r.status === 403 &&
                    /quotaExceeded|rateLimitExceeded|dailyLimitExceeded|RESOURCE_EXHAUSTED/i.test(
                        body,
                    ));
            throw new ProviderError(
                quota
                    ? "quota"
                    : r.status === 401
                      ? "unauthorized"
                      : r.status === 403
                        ? "denied"
                        : r.status === 400
                          ? "request"
                          : r.status >= 500
                            ? "upstream"
                            : "delayed",
                wait,
                r.status,
                r.status === 403 && !quota
                    ? forbidden(body)
                    : (diagnostic?.code ?? null),
                // Preserve the absolute deadline for Realtime and Discover.
                // Other callers keep their existing one-day wait cap.
                retryAt < Date.UTC(9999, 11, 31) ? retryAt : 0,
                diagnostic?.quotaLimit,
                received,
            );
        }
        return await r.json<T>();
    } catch (e) {
        if (e instanceof ProviderError) throw e;
        throw new ProviderError(
            signal.aborted ||
                (e instanceof Error &&
                    ["TimeoutError", "AbortError"].includes(e.name))
                ? "timeout"
                : e instanceof SyntaxError
                  ? "partial"
                  : "delayed",
        );
    }
}
// This secret stays in the scheduled entry. The supplied JSON can never choose a host or scope.
async function token(
    secret: string,
    send: Send,
    report: "search" | "analytics",
) {
    const scope =
        report === "search"
            ? "https://www.googleapis.com/auth/webmasters.readonly"
            : "https://www.googleapis.com/auth/analytics.readonly";
    const { client_email, private_key, type } = JSON.parse(secret);
    if (
        type !== "service_account" ||
        !/^[-.\w]+@[-.\w]+\.iam\.gserviceaccount\.com$/.test(client_email) ||
        typeof private_key !== "string"
    )
        throw new ProviderError("secret");
    const bytes = Uint8Array.from(
        atob(private_key.replace(/-----[^-]+-----|\s/g, "")),
        (c) => c.charCodeAt(0),
    );
    const key = await crypto.subtle.importKey(
        "pkcs8",
        bytes,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["sign"],
    );
    const iat = Math.floor(Date.now() / 1000);
    const claims =
        json({ alg: "RS256", typ: "JWT" }) +
        "." +
        json({ iss: client_email, scope, aud: authURL, iat, exp: iat + 600 });
    const sig = await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        key,
        new TextEncoder().encode(claims),
    );
    const response = await request<{ access_token?: string }>(send, authURL, {
        method: "POST",
        body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion: claims + "." + base64(new Uint8Array(sig)),
        }),
    });
    if (!response.access_token) throw new ProviderError("denied");
    return response.access_token;
}
export async function readToken(
    secret: string,
    send: Send,
    report: "search" | "analytics",
) {
    return token(secret, send, report).catch((e) => {
        throw e instanceof ProviderError ? e : new ProviderError("secret");
    });
}
export function failure(e: unknown) {
    return e instanceof ProviderError ? e : new ProviderError("delayed");
}
export function retry(now: string, err: ProviderError, n: number) {
    const base =
        err.state === "quota"
            ? 86400
            : ["denied", "secret", "unauthorized", "request"].includes(
                    err.state,
                )
              ? 21600
              : 900;
    return sqlTime(
        epoch(now) +
            1000 *
                Math.max(err.wait, Math.min(86400, base * 2 ** Math.min(6, n))),
    );
}
