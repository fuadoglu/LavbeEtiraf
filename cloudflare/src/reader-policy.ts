import { locales } from "../../spec/catalog.json";
import subtopics from "../../spec/subtopics.json";

// Keep the loopback bundle independent of the full translated page catalog.
// scripts/fixtures.py numbers public fixtures consecutively in catalog order.
export const storiesPerLocale = 13;
const segments = locales.map(({ segment }) => segment);
const topics = new Set(
    Object.entries(subtopics).flatMap(([category, children]) => [
        category,
        ...children.map((child) => category + "/" + child),
    ]),
);

export function readerOrigin(origin: string) {
    if (
        typeof origin !== "string" ||
        !/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?$/.test(origin)
    )
        return false;
    try {
        return new URL(origin).origin === origin;
    } catch {
        return false;
    }
}

// Validate locally before crossing the RPC boundary, and independently at
// the service. Only a single canonical feed option may leave the machine.
export function readerPath(path: string) {
    if (typeof path !== "string" || path.length > 170) return false;
    const route =
        /^\/([a-z-]+)(?:\/confession\/00000000-0000-4000-8000-(\d{12})|(?:\/topics\/([a-z-]+(?:\/[a-z-]+)?))?(?:\?(?:page=2|sort=(?:weekly|popular)))?)$/.exec(
            path,
        );
    if (!route || route[0] !== path) return false;
    const [, segment, id, topic] = route;
    const index = segments.indexOf(segment!);
    if (index < 0 || (topic && !topics.has(topic))) return false;
    return !id || Math.floor((Number(id) - 1) / storiesPerLocale) === index;
}
