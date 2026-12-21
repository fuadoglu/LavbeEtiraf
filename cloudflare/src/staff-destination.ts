import { lang, languages, type Language } from "./data";

// Save only known GET paths and typed filters, never form values or arbitrary URLs.
export function destination(l: Language, raw: string | null) {
    const home = "/" + l.segment + "/moderation";
    // Changing language during an MFA prompt must not discard the pending task.
    const prior = raw?.match(/^\/([a-z-]+)\/moderation(?=\/|\?|$)/);
    if (!raw || !prior || !lang(prior[1]!)) return home;
    const [path, query] = raw.slice(prior[0].length).split("?");
    if (
        !/^(?:\/(?:profile|settings|calendar|audit|grants|growth|automation|write|bulk-write|participation|reports|appeals)|\/(?:reports|appeals|confessions)\/[1-9]\d{0,18})?$/.test(
            path!,
        )
    )
        return home;
    const params = new URLSearchParams(query),
        safe = new URLSearchParams();
    const filters: Record<string, RegExp> = {
        page: /^[1-9]\d{0,5}$/,
        state: /^(review|public|hidden|withdrawn|closed|ads|pending|resolved|draft|reserved|published|skipped|failed|expired|urgent|sample)$/,
        assignment:
            /^(all|mine|unassigned|staff-(?:[1-9]\d{0,18}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}))$/,
        section: /^(plan|drafts|review|settings)$/,
        priority: /^(urgent|legal|normal)$/,
        kind: /^(confession|comment)$/,
        month: /^\d{4}-(0[1-9]|1[012])$/,
        country: /^[A-Z]{3}$/,
        from: /^\d{4}-\d{2}-\d{2}$/,
        until: /^\d{4}-\d{2}-\d{2}$/,
    };
    // Only typed queue fields can survive reauthentication. A lookup is a
    // random handle, never search text, and is bound to this login in D1.
    const queueFields: Record<string, RegExp> = {
        lookup: /^[a-f0-9]{32}$/,
        queue_page: /^[1-9]\d{0,8}$/,
        position: /^[1-9]\d{0,5}$/,
        assignment: filters.assignment!,
        state: /^(review|public|hidden|withdrawn|closed|ads)$/,
    };
    const review = path?.startsWith("/confessions/");
    const report = /^\/reports\/[1-9]/.test(path!);
    const appeal = /^\/appeals\/[1-9]/.test(path!);
    const numeric = /^[1-9]\d{0,8}$/;
    const pages: Record<string, string[]> = {
        "/grants": ["grants_page", "users_page"],
        "/reports": ["reports_page"],
        "/appeals": ["appeals_page"],
        "/growth": ["countries_page"],
        "/participation": [
            "target",
            "pending_comments_page",
            "visible_comments_page",
            "pending_responses_page",
            "visible_responses_page",
            "pending_continuations_page",
            "visible_continuations_page",
        ],
    };
    for (const [key, value] of params) {
        if (params.getAll(key).length !== 1) continue;
        if (
            numeric.test(value) &&
            (pages[path!]?.includes(key) ||
                (report && key === "submissions_page"))
        )
            safe.set(key, value);
        if (
            path === "/growth" &&
            params.getAll("details").length === 1 &&
            params.get("details") === "1" &&
            (key === "details" ||
                (key === "observations_page" && filters.page!.test(value)))
        )
            safe.set(key, value);
        if (
            path === "/participation" &&
            key === "type" &&
            /^(comment|continuation|response)$/.test(value)
        )
            safe.set(key, value);
        if (
            path === "/audit" &&
            ((key === "type" &&
                /^(confession|comment|continuation|response|report_group|appeal|moderator_grant|site_setting|staff_bulk_import|staff_profile|production_rule|production_task|calendar)$/.test(
                    value,
                )) ||
                (key === "decision" && /^[a-z_]{1,32}$/.test(value)) ||
                (key === "actor" && /^[1-9]\d{0,18}$/.test(value)) ||
                (key === "target" &&
                    /^(?:[1-9]\d{0,18}|[0-9a-f-]{36}|integrations|automation|growth_ads|growth_search)$/i.test(
                        value,
                    )))
        )
            safe.set(key, value);
        if (report || appeal) {
            if (
                (key === "back[language]" &&
                    languages.some((item) => item.code === value)) ||
                (key === "back[assignment]" &&
                    filters.assignment!.test(value)) ||
                (key === "back[state]" && /^(pending|resolved)$/.test(value)) ||
                (report &&
                    key === "back[priority]" &&
                    filters.priority!.test(value)) ||
                (key ===
                    (report ? "back[reports_page]" : "back[appeals_page]") &&
                    numeric.test(value))
            )
                safe.set(key, value);
        }
        const back = review
            ? key.match(
                  /^back\[(lookup|queue_page|position|assignment|state|language|topic|subtopic)\]$/,
              )?.[1]
            : undefined;
        if (back || !path) {
            const name = back ?? key;
            if (
                (Object.hasOwn(queueFields, name) &&
                    queueFields[name]!.test(value)) ||
                (name === "language" &&
                    languages.some((item) => item.code === value)) ||
                (name === "topic" && Object.hasOwn(l.categories, value)) ||
                (name === "subtopic" &&
                    Object.values(l.categories).some((item) =>
                        Object.hasOwn(item.subtopics, value),
                    ))
            )
                safe.set(key, value);
            if (back) continue;
        }
        if (
            review &&
            ((key === "revision_id" && /^[1-9]\d{0,18}$/.test(value)) ||
                (key === "published" && value === "1"))
        )
            safe.set(key, value);

        if (
            (Object.hasOwn(filters, key) && filters[key]!.test(value)) ||
            (key === "language" &&
                languages.some((lang) => lang.code === value)) ||
            (key === "topic" && Object.hasOwn(l.categories, value)) ||
            (key === "subtopic" &&
                Object.values(l.categories).some((t) =>
                    Object.hasOwn(t.subtopics, value),
                ))
        )
            safe.set(key, value);
    }
    return home + path + (safe.size ? "?" + safe : "");
}
