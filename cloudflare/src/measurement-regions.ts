import catalog from "../.generated/catalog.json";

export type ApprovalScope = "all" | readonly string[] | null;
const countries = new Set<string>(catalog.measurementRegions);

// Validate the whole list, including entries after a matching country.
// Only an exact, unscoped version retains the original global approval.
export function measurementApproval(
    value: unknown,
    version: "v1" | "certified-v1",
    country: unknown,
): { scope: ApprovalScope; enabled: boolean } {
    const disabled = { scope: null, enabled: false };
    if (value === version) return { scope: "all", enabled: true };
    const prefix = version + ":";
    if (
        typeof value !== "string" ||
        !value.startsWith(prefix) ||
        value.length > prefix.length + countries.size * 3 - 1
    )
        return disabled;
    const codes = value.slice(prefix.length).split(",");
    if (
        codes.some((code) => !countries.has(code)) ||
        new Set(codes).size !== codes.length
    )
        return disabled;
    return {
        scope: codes,
        enabled: typeof country === "string" && codes.includes(country),
    };
}
