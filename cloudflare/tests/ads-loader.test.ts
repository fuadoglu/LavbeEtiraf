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

function reader(hidden = false) {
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
    const ads: unknown[] = [];
    let consent: (data: unknown, ok: boolean) => void;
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
    runInNewContext(script.textContent!, {
        document,
        window,
        navigator: {},
        AbortController,
        setTimeout,
        clearTimeout,
        IntersectionObserver,
        MutationObserver,
        fetch,
        location: { reload },
        matchMedia: () => ({ matches: true }),
    });
    document.dispatchEvent(new Event("DOMContentLoaded"));
    const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
    const external = () => document.querySelectorAll("script[src]");
    const cmp = () => {
        window.__tcfapi = api;
    };
    const choice = (accepted: boolean) =>
        consent(
            {
                listenerId: 7,
                gdprApplies: true,
                eventStatus: "useractioncomplete",
                purpose: { consents: { 1: true } },
                vendor: { consents: { 755: accepted } },
            },
            true,
        );
    return {
        tick,
        external,
        cmp,
        choice,
        ads,
        api,
        fetch,
        reload,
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
        async permit() {
            await tick();
            cmp();
            external()[0]!.dispatchEvent(new Event("load"));
            choice(true);
            await tick();
        },
    };
}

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

test.each(["revoke", "leave", "cmp"] as const)(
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
        else page[action]();
        expect(page.fetch.mock.lastCall![1].signal?.aborted).toBe(true);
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
