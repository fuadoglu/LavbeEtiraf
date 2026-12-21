import catalog from "../.generated/catalog.json";
// Convert a UTC SQL timestamp to the Monday midnight in the configured feed zone.
// The second offset lookup handles daylight saving transitions later in the week.
export function monday(clock: string) {
    const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: catalog.weekZone,
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
        hourCycle: "h23",
    });
    const local = (timestamp: number) => {
        const parts = Object.fromEntries(
            fmt.formatToParts(timestamp).map((p) => [p.type, Number(p.value)]),
        );
        return Date.UTC(
            parts.year!,
            parts.month! - 1,
            parts.day!,
            parts.hour!,
            parts.minute!,
            parts.second!,
        );
    };
    const utc = Date.parse(clock.replace(" ", "T") + "Z");
    const wall = new Date(local(utc));
    wall.setUTCHours(0, 0, 0, 0);
    wall.setUTCDate(wall.getUTCDate() - ((wall.getUTCDay() + 6) % 7));
    let result = wall.getTime();
    for (let i = 0; i < 2; i++) result += wall.getTime() - local(result);
    return new Date(result).toISOString().slice(0, 19).replace("T", " ");
}
const nav = ["category", "sort", "page"];
export function valid(params: URLSearchParams) {
    for (const [k] of params) {
        if (nav.some((n) => k.startsWith(n + "["))) return false;
        if (nav.includes(k) && params.getAll(k).length > 1) return false;
    }
    return ["new", "weekly", "popular"].includes(params.get("sort") ?? "new");
}
export function query(sort: string, page: number, extra?: URLSearchParams) {
    const out = new URLSearchParams();
    if (sort !== "new") out.set("sort", sort);
    if (page > 1) out.set("page", String(page));
    if (extra)
        for (const [key, value] of extra)
            if (!nav.includes(key)) out.set(key, value);
    const encoded = out
        .toString()
        .replaceAll("+", "%20")
        .replaceAll("%7E", "~")
        .replaceAll("*", "%2A");
    return encoded ? "?" + encoded : "";
}
