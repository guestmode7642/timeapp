const CACHE_NAME = 'time-ledger-pwa-v15';
const APP_SHELL = [
    '/',
    '/index.html',
    '/styles.css?v=10',
    '/state.js?v=10',
    '/render.js?v=10',
    '/handlers.js?v=10',
    '/manifest.json?v=4'
];

self.addEventListener('install', event => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL))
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
