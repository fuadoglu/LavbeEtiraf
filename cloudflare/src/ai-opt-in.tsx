import type { Bindings, Language } from "./data";
import { epoch, sqlTime } from "./staff-calendar";
import { publicRequest } from "./workspace-runtime";

function validTime(time: string | undefined): time is string {
    return (
        !!time && Number.isFinite(epoch(time)) && sqlTime(epoch(time)) === time
    );
}

// Only the sealed request can expose a current, locale-specific notice.
// The checkbox carries its exact version, never a device-wide preference.
export function reviewNotice(env: Bindings, origin: string, locale: string) {
    const ai = env.SERVICES?.ai;
    if (
        !publicRequest(env, origin) ||
        !ai?.languages.includes(locale) ||
        !validTime(ai.noticeSince) ||
        !validTime(env.CLOCK) ||
        env.CLOCK < ai.noticeSince
    )
        return null;
    return ai.noticeSince;
}

export function reviewOptIn(
    env: Bindings,
    origin: string,
    locale: string,
    submitted: unknown,
) {
    const cutoff = reviewNotice(env, origin, locale);
    return submitted === cutoff ? cutoff : null;
}

export function ReviewChoice({
    l,
    since,
}: {
    l: Language;
    since?: string | null;
}) {
    if (!since) return null;
    return (
        <>
            <p class="field-description" id="ai-review-notice">
                {l.automation.review_transfer}
            </p>
            <label class="age-confirmation">
                <input
                    type="checkbox"
                    name="ai_opt_in_since"
                    value={since}
                    autocomplete="off"
                    aria-describedby="ai-review-notice"
                />
                <span>{l.automation.review_opt_in}</span>
            </label>
        </>
    );
}
