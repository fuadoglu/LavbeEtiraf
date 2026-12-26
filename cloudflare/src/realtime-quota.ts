// Reuse the report's public counter names. A provider identifier must match
// exactly: never infer a limit from a description, a subject or past balances.
export const quotaKeys = [
    "tokensPerHour",
    "tokensPerDay",
    "tokensPerProjectPerHour",
    "concurrentRequests",
    "serverErrorsPerProjectPerHour",
] as const;
const reasons = [
    "RATE_LIMIT_EXCEEDED",
    "QUOTA_EXCEEDED",
    "RESOURCE_EXHAUSTED",
] as const;

// Also applied to stored diagnostics before rendering the staff panel.
export function quotaDiagnostic(reason: unknown, limit: unknown) {
    const code = reasons.find((value) => reason === value) ?? null;
    const quotaLimit = quotaKeys.find((key) => limit === key);
    return { code, quotaLimit };
}

function structured(body: string) {
    const error = JSON.parse(body)?.error;
    if (
        !error ||
        (error.code !== undefined && error.code !== 429) ||
        (error.status !== undefined && error.status !== "RESOURCE_EXHAUSTED")
    )
        return;
    const codes = new Set<unknown>();
    const limits = new Set<unknown>();
    if (Array.isArray(error.details)) {
        for (const detail of error.details) {
            if (
                detail?.["@type"] === "type.googleapis.com/google.rpc.ErrorInfo"
            ) {
                if (detail.reason !== undefined) codes.add(detail.reason);
                if (detail.metadata?.quota_limit !== undefined)
                    limits.add(detail.metadata.quota_limit);
            }
            if (
                detail?.["@type"] ===
                    "type.googleapis.com/google.rpc.QuotaFailure" &&
                Array.isArray(detail.violations)
            ) {
                for (const violation of detail.violations)
                    if (violation?.quotaId !== undefined)
                        limits.add(violation.quotaId);
            }
        }
    }
    return quotaDiagnostic(
        codes.size === 1 ? [...codes][0] : error.status,
        limits.size === 1 ? [...limits][0] : undefined,
    );
}

// The HTTP failure and Retry-After are already known. A missing, oversized,
// stalled or broken optional body must never turn a 429 into a transport error.
export async function realtimeQuota(response: Response) {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        reader = response.body?.getReader();
        if (!reader) return;
        const timeout = new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), 250);
        });
        const bytes = new Uint8Array(16 * 1024);
        let length = 0;
        // Bound the number of reads too, even for an endless empty stream.
        for (let i = 0; i < 64; i++) {
            const chunk = await Promise.race([reader.read(), timeout]);
            if (!chunk) return;
            if (chunk.done)
                return structured(
                    new TextDecoder("utf-8", { fatal: true }).decode(
                        bytes.subarray(0, length),
                    ),
                );
            if (length + chunk.value.byteLength > bytes.length) return;
            bytes.set(chunk.value, length);
            length += chunk.value.byteLength;
        }
    } catch {
        return;
    } finally {
        clearTimeout(timer);
        void reader?.cancel().catch(() => {});
    }
}
