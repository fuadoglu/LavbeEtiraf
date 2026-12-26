import type { Bindings } from "./data";
import { recoveryHash } from "./session";

// Use the same immutable row fields when marking a submission and when
// reading it. The original payload fingerprint still deduplicates reports.
export const reportIdentity =
    "json_array(h.id,h.story,h.target_type,h.target_id,h.channel,h.reason_code,h.created_at,h.payload_fingerprint)";

// D1 stores encrypted envelopes as BLOBs and optional blank details as NULL.
// A versioned TEXT marker is distinct from both, even for a truncated BLOB.
export async function reportRemoval(env: Bindings, identity: string) {
    return (
        "expired:v1:" +
        (await recoveryHash({ env }, "reader-report-expiry:v1:" + identity))
    );
}
