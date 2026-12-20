import { randomBytes, randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { TOTP } from "otpauth";
import { parseHTML } from "linkedom";
import catalog from "../.generated/catalog.json";
import { type lab, origin } from "./lab";

type Lab = Awaited<ReturnType<typeof lab>>;
export type StaffJar = Record<string, string>;
type Options = {
    id?: string;
    name?: string;
    email?: string;
    admin?: boolean;
    locales?: string[];
};
export const staffPath = "/en/moderation";
export const codeFor = (secret: string, offset = 0) =>
    new TOTP({ secret, period: catalog.mfa.period }).generate({
        timestamp: Date.now() + offset * catalog.mfa.period * 1000,
    });
export function staffBrowser({ mf }: Lab, jar: StaffJar = {}) {
    async function request(path: string, data?: Record<string, string>) {
        const response = await mf.dispatchFetch(origin + path, {
            method: data ? "POST" : "GET",
            redirect: "manual",
            headers: {
                Origin: origin,
                Cookie: Object.entries(jar)
                    .map(([k, v]) => k + "=" + v)
                    .join("; "),
                ...(data
                    ? { "Content-Type": "application/x-www-form-urlencoded" }
                    : {}),
            },
            body: data
                ? new URLSearchParams({
                      _token: jar["__Host-lavbe-csrf"] ?? "",
                      ...data,
                  }).toString()
                : undefined,
        });
        for (const line of response.headers.getSetCookie()) {
            const [key, value] = line.split(";")[0]!.split("=");
            if (value) jar[key!] = value;
            else delete jar[key!];
        }
        return response;
    }
    return { jar, request };
}
export async function seedStaff({ db }: Lab, options: Options = {}) {
    const id = options.id ?? randomUUID(),
        email = options.email ?? randomUUID() + "@example.invalid";
    const name = options.name ?? "Synthetic staff";
    const password = randomBytes(32).toString("base64url");
    const admin = options.admin ?? true;
    const roles = options.locales ?? (admin ? [] : ["en"]);
    await db.batch([
        db
            .prepare(
                "INSERT INTO staff_users(id,name,email,password_hash,verified_at,activated_at) VALUES(?,?,?,?,unixepoch(),unixepoch())",
            )
            .bind(id, name, email, await hash(password, 4)),
        ...[...(admin ? ["*"] : []), ...roles].map((locale) =>
            db
                .prepare(
                    "INSERT INTO staff_grants(user_id,role,locale,reason) VALUES(?,?,?,'Synthetic fixture')",
                )
                .bind(id, locale === "*" ? "admin" : "moderator", locale),
        ),
    ]);
    return { id, name, email, password };
}
// Seed only the directory. Authentication and MFA always use protected HTTP flows.
export async function staffFixture(env: Lab, options: Options = {}) {
    const actor = await seedStaff(env, options);
    const browser = staffBrowser(env);
    const { request } = browser;
    const login = staffPath + "/login",
        mfa = staffPath + "/mfa/";
    await request(login);
    const initial = await request(login, {
        email: actor.email,
        password: actor.password,
    });
    if (initial.headers.get("location") !== mfa + "enroll")
        throw Error("Fixture password step failed");
    const setup = parseHTML(
        await (await request(mfa + "enroll")).text(),
    ).document;
    const secret = setup.querySelector(
        ".moderation-setup-manual code",
    )?.textContent;
    if (!secret) throw Error("Fixture enrollment failed");
    const result = await request(mfa + "confirm", { code: codeFor(secret) });
    const recovery = [
        ...parseHTML(await result.text()).document.querySelectorAll(
            ".moderation-auth li code",
        ),
    ].map((n) => n.textContent!);
    const session = await env.db
        .prepare(
            "SELECT hash FROM staff_sessions WHERE user_id=? AND mfa_at IS NOT NULL",
        )
        .bind(actor.id)
        .first<string>("hash");
    if (!session || recovery.length !== 10)
        throw Error("Fixture confirmation failed");
    return { ...actor, ...browser, session, secret, recovery };
}
