import type { Language } from "./data";
import { fold } from "./search";

// Match SearchSuggestions.php against the public catalog only. No query
// fragments or other readers' text become retry terms.
export function searchSuggestion(l: Language, query: string) {
    const term = fold(query, l.code);
    const byLocale: Record<string, Record<string, string>> = l.searchPage
        .retryTerms;
    const choices = byLocale[l.code];
    const retry =
        choices && Object.hasOwn(choices, term) ? choices[term] : undefined;
    const needles = retry ? [term, fold(retry, l.code)] : [term];
    const compound = l.code === "ja" || l.code === "ko";
    const exact = new Set<string>();
    const partial = new Set<string>();
    for (const [key, topic] of Object.entries(l.categories)) {
        const labels = [
            topic.label,
            ...Object.values(topic.subtopics).map((s) => s.label),
        ];
        for (const [index, name] of labels.entries()) {
            const label = fold(name, l.code);
            if (needles.includes(label)) {
                exact.add(key);
                break;
            }
            const words = index === 0 ? label.split(/[^\p{L}\p{M}]+/u) : [];
            if (
                needles.some((word) => {
                    const size = Array.from(word).length;
                    return (
                        (size >= 3 && words.includes(word)) ||
                        (compound && size >= 2 && label.includes(word))
                    );
                })
            )
                partial.add(key);
        }
    }
    // A whole label wins over parts of another label. Never guess between tied parents.
    const matches = exact.size ? exact : partial;
    if (matches.size !== 1) return;
    const [key] = matches;
    if (key) return { key, label: l.categories[key]!.label, retry };
}
