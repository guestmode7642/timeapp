const CACHE_NAME = 'time-ledger-pwa-v23';
const APP_SHELL = [
    '/',
    '/index.html',
    '/styles.css?v=16.1',
    '/state.js?v=16.2',
    '/render.js?v=16.1',
    '/handlers.js?v=16.2',
    '/manifest.json?v=4'
];
const OPTIONAL_ASSETS = [
    '/icon-192.png',
    '/icon-512.png'
];

self.addEventListener('install', event => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then(async cache => {
            await cache.addAll(APP_SHELL);
            await Promise.allSettled(OPTIONAL_ASSETS.map(url => cache.add(url)));
        })
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(keys =>
            Promise.all(keys.map(k => (k !== CACHE_NAME ? caches.delete(k) : null)))
        ).then(() => self.clients.claim())
    );
});

// Network-First for HTML navigations (instant updates on reload #1);
// Stale-While-Revalidate for versioned static assets; Network-Only for /api/
self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET' || event.request.url.includes('/api/')) {
        return;
    }

    const url = new URL(event.request.url);
    const isNavigation = event.request.mode === 'navigate'
        || url.pathname === '/'
        || url.pathname.endsWith('/index.html');

    if (isNavigation) {
        event.respondWith(
            fetch(event.request)
                .then(networkResponse => {
                    if (networkResponse && networkResponse.status === 200) {
                        const clone = networkResponse.clone();
                        caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
                    }
                    return networkResponse;
                })
                .catch(() => caches.match(event.request).then(res => res || caches.match('/index.html')))
        );
        return;
    }

    event.respondWith(
        caches.match(event.request).then(cachedResponse => {
            const networkFetch = fetch(event.request)
                .then(networkResponse => {
                    if (networkResponse && networkResponse.status === 200) {
                        const clone = networkResponse.clone();
                        caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
                    }
                    return networkResponse;
                })
                .catch(() => cachedResponse);

            return cachedResponse || networkFetch;
        })
    );
});
