import { runInNewContext } from "node:vm";
import { Event, parseHTML } from "linkedom";
import { afterEach, expect, test, vi } from "vitest";
import { placementScript } from "../src/public-analytics";
import {
    authorizeProduction,
    productionOrigin,
} from "../src/workspace-runtime";

// Exercise the actual reader script without a network, provider, or live keys.
vi.mock("../.generated/catalog.json", () => ({
    default: { staff: { feedAfter: 2 }, languages: [] },
}));
afterEach(() => vi.useRealTimers());

const tcf = {
    listenerId: 7,
    cmpId: 300,
    cmpStatus: "loaded",
    eventStatus: "useractioncomplete",
    gdprApplies: true,
    tcString: "fixture-only",
    purpose: {
        consents: { 1: true, 3: true, 4: true },
        legitimateInterests: { 2: true, 7: true, 9: true, 10: true },
    },
    vendor: {
        disclosedVendors: { 755: true },
        consents: { 755: true },
        legitimateInterests: { 755: true },
    },
};

function reader(hidden = false, onLine = true, hash = "") {
    vi.useFakeTimers();
    const env = {
        PRODUCTION: true,
        PUBLIC_ANALYTICS: true,
        SERVICES: { ads: true },
    };
    authorizeProduction(env as never, productionOrigin);
    const tag = placementScript(
        { env, req: { url: productionOrigin }, header() {} } as never,
        { telemetry: { ad: "Ad" } } as never,
        {
            ads_enabled: 1,
            adsense_client_id: "fixture",
            home_slot_id: "desktop",
            mobile_home_slot_id: "mobile",
        } as never,
        "home",
        "v1",
        "/az/feed/ad-check",
    );
    const { document, MutationObserver } = parseHTML(
        `<html><head>${tag}</head><body><article class="story-card"></article><article class="story-card"></article></body></html>`,
    );
    const script = document.querySelector("script")!;
    Object.defineProperty(document, "currentScript", { value: script });
    Object.defineProperty(document, "hidden", {
        value: hidden,
        writable: true,
    });
    const events = new Map<string, (event?: unknown) => void>();
    const fetch = vi.fn(async (_path: string, _config: RequestInit) => ({
        status: 204,
    }));
    const reload = vi.fn();
    const location = { hash, search: "", reload };
    const ads: unknown[] = [];
    let consent: (data: unknown, ok: unknown) => void;
    const api = vi.fn(
        (command: string, _version: number, callback: typeof consent) => {
            if (command === "addEventListener") consent = callback;
        },
    );
    class IntersectionObserver {
        constructor(private callback: (entries: unknown[]) => void) {}
        observe() {
            this.callback([{ isIntersecting: true }]);
        }
        disconnect() {}
    }
    const window = {
        IntersectionObserver,
        adsbygoogle: ads,
        __tcfapi: undefined as typeof api | undefined,
        addEventListener: (name: string, handler: () => void) =>
            events.set(name, handler),
    };
    const navigator = { onLine };
    runInNewContext(script.textContent!, {
        document,
        window,
        navigator,
        AbortController,
        setTimeout,
        clearTimeout,
        IntersectionObserver,
        MutationObserver,
        fetch,
        location,
        matchMedia: () => ({ matches: true }),
    });
    document.dispatchEvent(new Event("DOMContentLoaded"));
    const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
    const external = () => document.querySelectorAll("script[src]");
    const cmp = () => {
        window.__tcfapi = api;
    };
    const report = (data: unknown, ok: unknown = true) => consent(data, ok);
    const choice = (accepted: boolean) =>
        report({
            ...tcf,
            vendor: { ...tcf.vendor, consents: { 755: accepted } },
        });
    const listen = async () => {
        await tick();
        cmp();
        external()[0]!.dispatchEvent(new Event("load"));
    };
    return {
        tick,
        external,
        cmp,
        choice,
        report,
        ads,
        api,
        fetch,
        reload,
        location,
        fragment: () => {
            location.hash = "#synthetic";
            events.get("hashchange")?.();
        },
        slot: () => document.querySelector(".reader-ad"),
        show: () => {
            Object.assign(document, { hidden: false });
            document.dispatchEvent(new Event("visibilitychange"));
        },
        revoke: () =>
            events.get("storage")!({
                key: "lavbe-consent-revoked",
                newValue: "ads",
            }),
        leave: () => events.get("pagehide")!(),
        offline: () => {
            navigator.onLine = false;
            events.get("offline")!();
        },
        reconnect: () => {
            navigator.onLine = true;
            events.get("online")?.();
            document.dispatchEvent(new Event("visibilitychange"));
        },
        listen,
        async permit() {
            await listen();
            choice(true);
            await tick();
        },
    };
}

test.each([
    ["different CMP", { cmpId: 134 }],
    ["missing CMP", { cmpId: undefined }],
    ["CMP still loading", { cmpStatus: "loading" }],
    ["different CMP outside GDPR", { cmpId: 134, gdprApplies: false }],
    ["unknown region", { gdprApplies: undefined }],
    ["missing string", { tcString: undefined }],
    ["empty string", { tcString: " " }],
    ["unknown vendor", { vendor: undefined }],
    ["no disclosure", { vendor: { ...tcf.vendor, disclosedVendors: {} } }],
    ["invalid consent", { vendor: { ...tcf.vendor, consents: { 755: 1 } } }],
    ["missing purposes", { purpose: undefined }],
    [
        "vendor basis missing",
        { vendor: { ...tcf.vendor, legitimateInterests: {} } },
    ],
    ...[1, 3, 4].map(
        (id) =>
            [
                "purpose " + id + " cannot use legitimate interest",
                {
                    purpose: {
                        consents: { ...tcf.purpose.consents, [id]: false },
                        legitimateInterests: {
                            ...tcf.purpose.legitimateInterests,
                            [id]: true,
                        },
                    },
                },
            ] as const,
    ),
    ...[2, 7, 9, 10].map(
        (id) =>
            [
                "purpose " + id + " lacks both bases",
                {
                    purpose: {
                        ...tcf.purpose,
                        legitimateInterests: {
                            ...tcf.purpose.legitimateInterests,
                            [id]: false,
                        },
                    },
                },
            ] as const,
    ),
] as const)(
    "Google CMP rejects %s and ignores later callbacks",
    async (_, changes) => {
        const page = reader();
        await page.listen();
        page.report({ ...tcf, ...changes });
        page.choice(true);
        await page.tick();
        expect(page.fetch).toHaveBeenCalledOnce();
        expect(page.external()).toHaveLength(0);
        expect(page.slot()).toBeNull();
        expect(page.ads).toHaveLength(0);
        expect(vi.getTimerCount()).toBe(0);
    },
);

test.each([
    {
        gdprApplies: false,
        purpose: undefined,
        vendor: undefined,
        tcString: undefined,
    },
    {
        gdprApplies: true,
        purpose: {
            consents: {
                ...tcf.purpose.consents,
                2: true,
                7: true,
                9: true,
                10: true,
            },
        },
        vendor: { ...tcf.vendor, legitimateInterests: undefined },
    },
])(
    "Google CMP waits for a final signal (gdprApplies=$gdprApplies)",
    async (changes) => {
        const page = reader();
        await page.listen();
        page.report({ ...tcf, ...changes, eventStatus: "cmpuishown" });
        await page.tick();
        expect(page.external()).toHaveLength(1);
        expect(page.fetch).toHaveBeenCalledOnce();
        page.report({ ...tcf, ...changes, eventStatus: "tcloaded" });
        await page.tick();
        page.external()[1]!.dispatchEvent(new Event("load"));
        await page.tick();
        expect(page.ads).toHaveLength(1);
        page.choice(false);
        expect(page.slot()).toBeNull();
    },
);

test("only a literal successful callback can authorize loading", async () => {
    const page = reader();
    await page.listen();
    page.report(tcf, "true");
    await page.tick();
    expect(page.fetch).toHaveBeenCalledOnce();
    expect(page.external()).toHaveLength(0);
});

test("hidden reader waits, late CMP resolves once and withdrawal cannot rebootstrap before denial", async () => {
    const page = reader(true);
    await page.tick();
    expect(page.fetch).not.toHaveBeenCalled();
    page.show();
    await page.tick();
    page.external()[0]!.dispatchEvent(new Event("load"));
    await page.tick(500);
    expect(page.external()).toHaveLength(1);
    page.cmp();
    await page.tick(250);
    page.choice(true);
    page.choice(true);
    await page.tick();
    expect(page.external()).toHaveLength(2);
    expect(
        page.slot()?.querySelector("ins")?.getAttribute("data-ad-slot"),
    ).toBe("mobile");
    page.external()[1]!.dispatchEvent(new Event("load"));
    await page.tick();
    expect(page.ads).toHaveLength(1);
    page.revoke();
    await page.tick();
    expect(page.slot()).toBeNull();
    expect(page.reload).not.toHaveBeenCalled();
    page.fetch.mockResolvedValueOnce({ status: 404 });
    await page.tick(500);
    expect(page.reload).toHaveBeenCalledOnce();
    expect(page.api).toHaveBeenLastCalledWith(
        "removeEventListener",
        2,
        expect.any(Function),
        7,
    );
});

test("missing CMP has a bounded wait without repeat provider loads", async () => {
    const page = reader();
    await page.tick();
    page.external()[0]!.dispatchEvent(new Event("load"));
    await page.tick(5000);
    expect(page.external()).toHaveLength(0);
    expect(page.slot()).toBeNull();
    expect(page.fetch).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
});

test("a denied CMP choice is never retried or superseded by a stale callback", async () => {
    const page = reader();
    await page.tick();
    page.cmp();
    page.external()[0]!.dispatchEvent(new Event("load"));
    page.choice(false);
    page.choice(true);
    await page.tick(60000);
    expect(page.fetch).toHaveBeenCalledOnce();
    expect(page.external()).toHaveLength(0);
    expect(page.slot()).toBeNull();
    expect(page.ads).toHaveLength(0);
});

test("a rejected initial slot check never requests a provider script", async () => {
    const page = reader(true);
    page.fetch.mockResolvedValueOnce({ status: 403 });
    page.show();
    await page.tick();
    expect(page.fetch).toHaveBeenCalledWith(
        "/az/feed/ad-check",
        expect.objectContaining({
            mode: "same-origin",
            headers: { "X-Ad-Version": "v1" },
            cache: "no-store",
        }),
    );
    expect(page.external()).toHaveLength(0);
    expect(page.slot()).toBeNull();
});

test("an offline first load never starts an ad check or a provider", async () => {
    const page = reader(false, false);
    await page.tick();
    page.reconnect();
    await page.tick();
    expect(page.fetch).not.toHaveBeenCalled();
    expect(page.external()).toHaveLength(0);
    expect(page.slot()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
});

test("going offline removes a shown ad and ignores stale CMP approval after reconnect", async () => {
    const page = reader();
    await page.permit();
    page.external()[1]!.dispatchEvent(new Event("load"));
    await page.tick();
    expect(page.ads).toHaveLength(1);
    const checks = page.fetch.mock.calls.length;
    page.offline();
    expect(page.slot()).toBeNull();
    expect(page.external()).toHaveLength(0);
    page.reconnect();
    page.choice(true);
    await page.tick(60000);
    expect(page.fetch).toHaveBeenCalledTimes(checks);
    expect(page.ads).toHaveLength(1);
    expect(page.reload).not.toHaveBeenCalled();
});

test.each([
    "revoke",
    "leave",
    "offline",
    "cmp",
    "pending",
    "fragment",
] as const)(
    "%s during the final server check invalidates even a late 204",
    async (action) => {
        const page = reader();
        await page.permit();
        let resolve!: (response: { status: number }) => void;
        page.fetch.mockImplementationOnce(
            () =>
                new Promise((done) => {
                    resolve = done;
                }),
        );
        page.external()[1]!.dispatchEvent(new Event("load"));
        if (action === "cmp") page.choice(false);
        else if (action === "pending")
            page.report({ ...tcf, eventStatus: "cmpuishown" });
        else page[action]();
        expect(page.fetch.mock.lastCall![1].signal?.aborted).toBe(true);
        if (action === "offline") page.reconnect();
        resolve({ status: 204 });
        await page.tick();
        expect(page.ads).toHaveLength(0);
        expect(page.external()).toHaveLength(0);
        expect(page.slot()).toBeNull();
    },
);

test.each(["blocked", "denied", "unfilled", "timeout"])(
    "%s delivery leaves no empty ad placeholder",
    async (failure) => {
        const page = reader();
        await page.permit();
        const script = page.external()[1]!;
        if (failure === "blocked") script.dispatchEvent(new Event("error"));
        if (failure === "timeout") await page.tick(60000);
        if (failure === "denied") {
            page.fetch.mockResolvedValueOnce({ status: 404 });
            script.dispatchEvent(new Event("load"));
        }
        if (failure === "unfilled") {
            script.dispatchEvent(new Event("load"));
            await page.tick();
            page.slot()!
                .querySelector("ins")!
                .setAttribute("data-ad-status", "unfilled");
        }
        await page.tick();
        expect(page.slot()).toBeNull();
        expect(page.ads).toHaveLength(failure === "unfilled" ? 1 : 0);
    },
);

test("a fragment on the initial feed prevents even the local slot check", async () => {
    const page = reader(false, true, "#synthetic");
    await page.tick();
    expect(page.fetch).not.toHaveBeenCalled();
    expect(page.external()).toHaveLength(0);
    expect(page.slot()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
});

test("a changed fragment between checks blocks provider loading before hashchange fires", async () => {
    const page = reader();
    await page.listen();
    page.location.hash = "#synthetic";
    page.choice(true);
    await page.tick();
    expect(page.fetch).toHaveBeenCalledOnce();
    expect(page.external()).toHaveLength(0);
    expect(page.slot()).toBeNull();
    expect(page.ads).toHaveLength(0);
});

test("a no-op provider leaves no empty slot after the independent render deadline", async () => {
    const page = reader();
    await page.permit();
    await page.tick(59000);
    page.external()[1]!.dispatchEvent(new Event("load"));
    await page.tick(59999);
    expect(page.slot()).not.toBeNull();
    expect(page.ads).toHaveLength(1);
    await page.tick(1);
    expect(page.slot()).toBeNull();
    expect(page.external()).toHaveLength(0);
    page.choice(true);
    await page.tick(125000);
    expect(page.ads).toHaveLength(1);
    expect(page.slot()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
});

test.each(["filled", "unfill-optimized", "content", "sibling"])(
    "%s is left alone after the render deadline, withdrawal still works",
    async (result) => {
        const page = reader();
        await page.permit();
        page.external()[1]!.dispatchEvent(new Event("load"));
        await page.tick();
        const unit = page.slot()!.querySelector("ins")!;
        if (result === "content")
            unit.append(unit.ownerDocument.createElement("iframe"));
        else if (result === "sibling")
            unit.after(unit.ownerDocument.createElement("iframe"));
        else unit.setAttribute("data-ad-status", result);
        await page.tick();
        page.fragment();
        await page.tick(125000);
        expect(page.slot()?.querySelector("ins")).toBe(unit);
        expect(page.ads).toHaveLength(1);
        expect(vi.getTimerCount()).toBe(0);
        page.revoke();
        expect(page.slot()).toBeNull();
    },
);
