import type { Language } from "./data";
import { fold } from "./search";

export const normalizeStory = (text: string, code: string) =>
    fold(text.normalize("NFKC"), code)
        .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
        .trim();
const letters = (v: string) => Array.from(v);
const size = (v: string) => letters(v).length;
function features(value: string) {
    const chars = letters(" " + value + " ");
    const grams = new Set<string>();
    for (let i = 2; i < chars.length; ++i)
        grams.add(chars.slice(i - 2, i + 1).join(""));
    return grams;
}

function similarity(text: string, term: string, weights: Map<string, number>) {
    const tokens = term.split(" ").map((word) =>
        size(word) < 4
            ? word
            : letters(word)
                  .slice(0, Math.max(3, Math.floor(size(word) / 2)))
                  .join("") + "[^ ]{0,24}",
    );
    // Terms are the normalized editorial catalogue, never a user-supplied pattern.
    const candidates = new Set(
        text.match(
            new RegExp("(?<!\\S)" + tokens.join(" ") + "(?!\\S)", "gu"),
        ) ?? [],
    );
    let best = 0;
    const sum = (values: Iterable<number>) =>
        Array.from(values).reduce((a, b) => a + b, 0);
    const total = sum(weights.values());
    for (const candidate of candidates) {
        const grams = features(candidate);
        const overlap = Array.from(grams).filter((gram) => weights.has(gram));
        best = Math.max(best, sum(overlap.map((g) => weights.get(g)!)) / total);
        if (
            tokens.length === 1 &&
            size(candidate) >= 6 &&
            term.startsWith(candidate) &&
            size(term) - size(candidate) <= 2
        )
            best = Math.max(best, overlap.length / grams.size);
    }
    return Math.min(0.9, best);
}

// Laravel's SubtopicClassifier uses sibling document frequency, contiguous
// phrase matches and agreement across title and body, never reader history.
export function classify(
    language: Language,
    category: string,
    title: string,
    body: string,
): string | null {
    const code = language.code;
    const normalize = (input: string) => {
        const text = normalizeStory(input, code);
        return code === "az" || code === "tr"
            ? text.replaceAll("ə", "e").replaceAll("ı", "i")
            : text;
    };
    const terms: Record<string, Record<string, string[]>> = language.terms;
    const documents = new Map<string, Map<string, Set<string>>>();
    const frequency = new Map<string, number>();
    for (const [key, phrases] of Object.entries(terms[category] ?? {})) {
        const examples = new Map<string, Set<string>>();
        const seen = new Set<string>();
        const extra =
            code === "ja" && phrases[0]?.includes("・")
                ? phrases[0].split("・")
                : [];
        for (const term of [...phrases, ...extra]) {
            const phrase = normalize(term);
            if (!/\p{L}/u.test(phrase)) continue;
            const grams = features(phrase);
            examples.set(phrase, grams);
            for (const gram of grams) seen.add(gram);
        }
        if (examples.size) documents.set(key, examples);
        for (const gram of seen)
            frequency.set(gram, (frequency.get(gram) ?? 0) + 1);
    }
    const ranks = new Map<string, number>();
    const compound = code === "ja" || code === "ko";
    for (const field of [title, body]) {
        const text = normalize(field);
        if (!text) continue;
        const exact: Array<[string, string]> = [];
        const fieldScores = new Map<string, number>();
        for (const [key, examples] of documents) {
            for (const [term, grams] of examples) {
                if (
                    (" " + text + " ").includes(" " + term + " ") ||
                    (compound && size(term) >= 2 && text.includes(term))
                ) {
                    exact.push([key, term]);
                } else if (!compound && !exact.length && size(term) >= 5) {
                    const weights = new Map(
                        Array.from(
                            grams,
                            (gram) =>
                                [
                                    gram,
                                    1 +
                                        Math.log(
                                            (documents.size + 1) /
                                                (frequency.get(gram)! + 1),
                                        ),
                                ] as const,
                        ),
                    );
                    const score = similarity(text, term, weights);
                    if (score >= 0.78)
                        fieldScores.set(
                            key,
                            Math.max(score, fieldScores.get(key) ?? 0),
                        );
                }
            }
        }
        if (exact.length) fieldScores.clear();
        for (const [key, term] of exact) {
            let remaining = text;
            for (const [, other] of exact)
                if (other !== term && other.includes(term))
                    remaining = remaining.replaceAll(other, " ");
            if (remaining.includes(term)) fieldScores.set(key, 1);
        }
        for (const [key, score] of fieldScores)
            ranks.set(
                key,
                ranks.has(key)
                    ? Math.max(score, ranks.get(key)!) + 0.12
                    : score,
            );
    }
    const [winning, next] = Array.from(ranks).sort((a, b) => b[1] - a[1]);
    return winning && winning[1] - (next?.[1] ?? 0) >= 0.08 ? winning[0] : null;
}
