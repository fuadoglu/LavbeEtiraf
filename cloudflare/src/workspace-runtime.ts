import { isWorkspace, isProduction, type Bindings } from "./data";

// Never infer admission from an inbound header, a domain suffix, or a
// Wrangler variable on the original lab entrypoint. A grant is scoped to
// one fresh env object in the authenticated wrapper and its exact origin.
const grants = new WeakMap<Bindings, string>();
export function authorizeWorkspace(env: Bindings, origin: string) {
    if (!isWorkspace(env)) throw new Error("Workspace binding required");
    grants.set(env, origin);
}
// Only the production entry can grant public access. Allowlist internal
// properties so a comparison, fake delivery or provider fixture cannot
// accidentally be passed through with a raw deployment environment.
const productionBindings = new Set<keyof Bindings>([
    "DB",
    "ASSETS",
    "PRODUCTION",
    "PUBLIC_ANALYTICS",
    "SERVICES",
    "CLOCK",
    "TEST_KEY",
    "TEST_MFA_KEY",
    "OPERATOR_EMAIL",
    "OPERATOR_NAME",
    "PRIVACY_EMAIL",
    "OPERATOR_NOTICES",
]);
export const productionOrigin = "https://lavbe.com";
export function authorizeProduction(env: Bindings, origin: string) {
    if (
        !isProduction(env) ||
        origin !== productionOrigin ||
        Object.keys(env).some(
            (key) => !productionBindings.has(key as keyof Bindings),
        )
    )
        throw new Error("Invalid production binding");
    Object.freeze(env);
    grants.set(env, origin);
}
export function publicRequest(env: Bindings, origin: string) {
    return (
        isProduction(env) &&
        origin === productionOrigin &&
        grants.get(env) === origin
    );
}
export function admitted(env: Bindings, origin: string) {
    return (
        publicRequest(env, origin) ||
        (isWorkspace(env) && grants.get(env) === origin)
    );
}
