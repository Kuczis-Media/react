// NextMed Media & Asset Service Worker (Offline & Instant Streaming Engine)
'use strict';

const CACHE_NAME = 'nextmed-media-v2';
const MEDIA_URL_PATTERN = /\/\.netlify\/functions\/content-media/;

// Thumbnail URLs may temporarily serve an original. Leave these to the
// authenticated HTTP cache, which understands expiration and no-store.
function cacheableMedia(url) {
  return url.origin === self.location.origin && MEDIA_URL_PATTERN.test(url.pathname)
    && !url.searchParams.has('variant') && !url.searchParams.has('revision');
}
function canStore(response) {
  return response.status === 200 && !/no-store/i.test(response.headers.get('Cache-Control') || '');
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key === 'nextmed-media-v1').map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Intercept content-media binary requests
  if (cacheableMedia(url) && event.request.method === 'GET' && event.request.cache !== 'no-store') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        if (!['reload', 'no-cache'].includes(event.request.cache)) {
          const cachedResponse = await cache.match(event.request);
          if (cachedResponse) return cachedResponse;
        }
        const networkResponse = await fetch(event.request);
        if (canStore(networkResponse)) cache.put(event.request, networkResponse.clone()).catch(() => {});
        return networkResponse;
      })
    );
  }
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'PREFETCH_MEDIA' && Array.isArray(event.data.urls)) {
    event.waitUntil(caches.open(CACHE_NAME).then(cache => Promise.allSettled(event.data.urls.map(async input => {
      const url = new URL(input, self.location.origin);
      if (!cacheableMedia(url) || await cache.match(url.href)) return;
      const res = await fetch(url.href, { credentials: 'same-origin' });
      if (canStore(res)) await cache.put(url.href, res);
    }))));
  }
});

