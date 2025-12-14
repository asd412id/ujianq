const IMG_CACHE = 'ujianq-images-v1';
const SHELL_CACHE = 'ujianq-shell-v1';

const shouldHandleRequest = (request) => {
  try {
    if (!request || request.method !== 'GET') return false;
    const url = new URL(request.url);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (request.destination === 'image') return true;
    if (url.pathname.startsWith('/assets/')) return true;
    return false;
  } catch (e) {
    return false;
  }
};

const cachePutSafe = async (cache, request, response) => {
  try {
    if (!response) return;
    if (!(response.ok || response.type === 'opaque')) return;
    await cache.put(request, response);
  } catch (e) {
  }
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(SHELL_CACHE);
        await cache.addAll(['/']);
      } catch (e) {
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  const data = event?.data;
  if (!data || data.type !== 'CACHE_URLS') return;
  const urls = Array.isArray(data.urls) ? data.urls : [];
  if (!urls.length) return;

  event.waitUntil(
    (async () => {
      const cache = await caches.open(IMG_CACHE);
      await Promise.all(
        urls.map(async (u) => {
          try {
            if (!u) return;
            const url = String(u);
            if (url.startsWith('data:') || url.startsWith('blob:')) return;
            const req = new Request(url, { mode: 'no-cors' });
            const res = await fetch(req).catch(() => null);
            if (!res) return;
            await cachePutSafe(cache, req, res.clone());
          } catch (e) {
          }
        })
      );
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = (() => {
    try {
      return new URL(request.url);
    } catch (e) {
      return null;
    }
  })();

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        try {
          const res = await fetch(request);
          if (res && res.ok) {
            await cachePutSafe(cache, '/', res.clone());
          }
          return res;
        } catch (e) {
          const cached = await cache.match('/');
          return cached || Response.error();
        }
      })()
    );
    return;
  }

  if (request.method === 'GET' && url && (request.destination === 'script' || request.destination === 'style')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(request);

        const revalidate = fetch(request)
          .then(async (res) => {
            if (res) {
              await cachePutSafe(cache, request, res.clone());
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(revalidate);
          return cached;
        }
        const network = await revalidate;
        if (network) return network;
        return cached || Response.error();
      })()
    );
    return;
  }

  if (!shouldHandleRequest(request)) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(IMG_CACHE);
      const cached = await cache.match(request);

      const revalidate = fetch(request)
        .then(async (res) => {
          if (res) {
            await cachePutSafe(cache, request, res.clone());
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(revalidate);
        return cached;
      }

      const network = await revalidate;
      if (network) return network;
      return cached || Response.error();
    })()
  );
});
