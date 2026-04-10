const IMG_CACHE = 'ujianq-images-v2';
const SHELL_CACHE = 'ujianq-shell-v2';
const IMG_CACHE_MAX_ENTRIES = 500;

const getShellUrl = () => {
  try {
    const scope = self.registration && self.registration.scope ? self.registration.scope : '/';
    const scopeUrl = new URL(scope);
    return scopeUrl.pathname || '/';
  } catch (e) {
    return '/';
  }
};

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

    // Evict oldest entries when image cache exceeds size limit
    if (cache === await caches.open(IMG_CACHE)) {
      const keys = await cache.keys();
      if (keys.length > IMG_CACHE_MAX_ENTRIES) {
        const excess = keys.length - IMG_CACHE_MAX_ENTRIES;
        for (let i = 0; i < excess; i++) {
          await cache.delete(keys[i]);
        }
      }
    }
  } catch (e) {
  }
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(SHELL_CACHE);
        await cache.addAll([getShellUrl()]);
      } catch (e) {
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([IMG_CACHE, SHELL_CACHE]);
      const keys = await caches.keys();
      await Promise.all(
        keys.map((k) => {
          if (!k.startsWith('ujianq-')) return Promise.resolve();
          if (keep.has(k)) return Promise.resolve();
          return caches.delete(k);
        })
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event?.data;
  if (!data || data.type !== 'CACHE_URLS') return;
  const urls = Array.isArray(data.urls) ? data.urls : [];
  if (!urls.length) return;

  const requestId = data.requestId;
  const client = event?.source;

  const notify = (payload) => {
    try {
      if (!requestId) return;
      if (client && typeof client.postMessage === 'function') {
        client.postMessage(payload);
        return;
      }
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((clients) => {
          clients.forEach((c) => {
            try {
              c.postMessage(payload);
            } catch (e) {
            }
          });
        })
        .catch(() => {
        });
    } catch (e) {
    }
  };

  event.waitUntil(
    (async () => {
      const cache = await caches.open(IMG_CACHE);
      const total = urls.length;
      let done = 0;

      notify({ type: 'CACHE_URLS_STATUS', requestId, status: 'start', total, done });

      const CONCURRENCY = 6;
      const queue = [...urls];
      const workers = Array.from({ length: CONCURRENCY }, async () => {
        while (queue.length) {
          const u = queue.shift();
          try {
            if (!u) continue;
            const url = String(u);
            if (url.startsWith('data:') || url.startsWith('blob:')) continue;
            const req = new Request(url, { credentials: 'same-origin' });
            const res = await fetch(req).catch(() => null);
            if (!res) continue;
            await cachePutSafe(cache, req, res.clone());
          } catch (e) {
          } finally {
            done += 1;
            notify({ type: 'CACHE_URLS_STATUS', requestId, status: 'progress', total, done });
          }
        }
      });
      await Promise.all(workers);

      notify({ type: 'CACHE_URLS_STATUS', requestId, status: 'done', total, done });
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
        const shellUrl = getShellUrl();
        try {
          const res = await fetch(request);
          if (res && res.ok) {
            await cachePutSafe(cache, shellUrl, res.clone());
          }
          return res;
        } catch (e) {
          const cached = await cache.match(shellUrl);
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
