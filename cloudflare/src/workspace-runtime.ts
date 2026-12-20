import { isWorkspace, type Bindings } from "./data";

// Never infer admission from an inbound header, a domain suffix, or a
// Wrangler variable on the original lab entrypoint. A grant is scoped to
// one fresh env object in the authenticated wrapper and its exact origin.
const grants = new WeakMap<Bindings, string>();
export function authorizeWorkspace(env: Bindings, origin: string) {
    if (!isWorkspace(env)) throw new Error("Workspace binding required");
    grants.set(env, origin);
}
export function admitted(env: Bindings, origin: string) {
    return isWorkspace(env) && grants.get(env) === origin;
}
