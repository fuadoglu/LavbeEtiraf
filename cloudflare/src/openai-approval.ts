import { languages, type Bindings } from "./data";
import catalog from "../.generated/catalog.json";

type Approval = NonNullable<NonNullable<Bindings["SERVICES"]>["ai"]>;
const keys = [
    "mode",
    "model",
    "dailyCents",
    "monthlyCents",
    "dailyDrafts",
    "languages",
    "privacy",
    "noticeSince",
];
const amount = (value: unknown, ceiling: number) =>
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= ceiling;

// Only this non-secret subset can cross from the deployment to the request runtime.
// The text model, prices and structured schema must be reviewed together.
export function openAIApproval(
    value: unknown,
    apiKey: unknown,
    now: string,
): Approval | undefined {
    if (
        typeof value !== "string" ||
        value.length > 2048 ||
        typeof apiKey !== "string" ||
        !/^sk-[A-Za-z0-9_-]{32,512}$/.test(apiKey)
    )
        return;
    try {
        const p = JSON.parse(value);
        if (
            !p ||
            typeof p !== "object" ||
            Object.keys(p).some((k) => !keys.includes(k)) ||
            p.mode !== "draft-shadow-v1" ||
            !Object.hasOwn(catalog.automation.profiles, p.model) ||
            typeof p.model !== "string" ||
            !amount(p.dailyCents, catalog.automation.max_daily_cents) ||
            !amount(p.monthlyCents, 31 * catalog.automation.max_daily_cents) ||
            !Number.isInteger(p.dailyDrafts) ||
            p.dailyDrafts < 0 ||
            p.dailyDrafts > catalog.automation.production.daily_limit ||
            !Array.isArray(p.languages) ||
            !p.languages.length ||
            new Set(p.languages).size !== p.languages.length ||
            p.languages.some(
                (code: unknown) => !languages.some((l) => l.code === code),
            )
        )
            return;
        const { model, dailyCents, monthlyCents, dailyDrafts, noticeSince } = p;
        if (noticeSince !== undefined || p.privacy !== undefined) {
            if (
                p.privacy !== "approved-v1" ||
                typeof noticeSince !== "string" ||
                !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(noticeSince) ||
                new Date(noticeSince.replace(" ", "T") + "Z")
                    .toISOString()
                    .slice(0, 19)
                    .replace("T", " ") !== noticeSince
            )
                return;
        }
        const active = noticeSince && noticeSince <= now;
        if (!dailyDrafts && !active) return;
        return Object.freeze({
            model,
            dailyCents,
            monthlyCents,
            dailyDrafts,
            generate: dailyDrafts > 0,
            languages: Object.freeze(p.languages as string[]),
            ...(active ? { noticeSince } : {}),
        });
    } catch {
        return;
    }
}
