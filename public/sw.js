const CACHE_PREFIX = 'lavbe-static-';
const version = new URL(self.location.href).searchParams.get('v');
const revision = /^[a-f0-9]{16}$/.test(version) ? version : null;
const CACHE_NAME = CACHE_PREFIX + (revision || 'unversioned');
const shellAsset = (path) => revision ? `${path}?v=${revision}` : path;
const OFFLINE_URL = '/offline.html';
const OFFLINE_ASSETS = ['/offline-copy.json', '/icons/lavbe-feather.svg', '/favicon.ico'];
const HASHED_ASSET = /^\/build\/assets\/[A-Za-z0-9._-]+-[A-Za-z0-9_-]{8,}\.(?:css|js|woff2?|png|svg|webp)$/;

self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(CACHE_NAME).then(async (cache) => {
        await cache.add(shellAsset(OFFLINE_URL));
        await Promise.all(OFFLINE_ASSETS.map((path) => cache.add(shellAsset(path))));
    }));
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(Promise.all([
        caches.keys().then((keys) => Promise.all(
            keys.filter((key) => key === 'pwa-cache-v1' || (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME))
                .map((key) => caches.delete(key)),
        )),
        self.clients.claim(),
    ]));
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin) return;

    if (request.mode === 'navigate') {
        event.respondWith(fetch(request).catch(() => caches.match(shellAsset(OFFLINE_URL), { cacheName: CACHE_NAME })));
        return;
    }

    if (OFFLINE_ASSETS.includes(url.pathname)) {
        event.respondWith(caches.match(shellAsset(url.pathname), { cacheName: CACHE_NAME }).then((cached) => cached || fetch(request)));
        return;
    }

    if (!HASHED_ASSET.test(url.pathname)) return;
    event.respondWith(caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
        return response;
    }));
});
