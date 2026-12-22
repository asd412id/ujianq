import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/**
 * Manages service-worker-based image prefetching for exam assets.
 */
export default function useAssetPrefetch() {
  const [assetPrefetch, setAssetPrefetch] = useState({ visible: false, requestId: null, status: null, total: 0, done: 0 });
  const [assetPrefetchBlocking, setAssetPrefetchBlocking] = useState(false);
  const assetPrefetchTimeoutRef = useRef(null);
  const assetPrefetchHideRef = useRef(null);

  const backendOrigin = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const backendBase = String(process.env.REACT_APP_BACKEND_URL || '');
    try {
      return new URL(backendBase, window.location.origin).origin;
    } catch (e) {
      return window.location.origin;
    }
  }, []);

  const extractImageUrlsFromHtml = useCallback((html) => {
    const value = String(html || '');
    const urls = [];
    const re = /<img\b[^>]*\bsrc\s*=\s*['"]([^'"]+)['"]/gi;
    let match;
    while ((match = re.exec(value))) {
      const src = String(match[1] || '').trim();
      if (!src) continue;
      if (src.startsWith('data:') || src.startsWith('blob:')) continue;
      if (src.startsWith('/assets/')) {
        urls.push(`${backendOrigin}${src}`);
      } else {
        urls.push(src);
      }
    }
    return urls;
  }, [backendOrigin]);

  useEffect(() => {
    try {
      if (typeof navigator === 'undefined') return;
      if (!('serviceWorker' in navigator)) return;

      const onMessage = (event) => {
        const data = event?.data;
        if (!data || data.type !== 'CACHE_URLS_STATUS') return;

        setAssetPrefetch((prev) => {
          if (!prev?.requestId) return prev;
          if (String(data.requestId || '') !== String(prev.requestId || '')) return prev;

          const total = Number.isFinite(data.total) ? data.total : prev.total;
          const done = Number.isFinite(data.done) ? data.done : prev.done;
          const status = data.status || prev.status;
          return { ...prev, visible: true, total, done, status };
        });

        if (data.status === 'done') {
          if (assetPrefetchTimeoutRef.current) {
            clearTimeout(assetPrefetchTimeoutRef.current);
            assetPrefetchTimeoutRef.current = null;
          }
          if (assetPrefetchHideRef.current) {
            clearTimeout(assetPrefetchHideRef.current);
            assetPrefetchHideRef.current = null;
          }
          setAssetPrefetch((prev) => {
            if (String(prev?.requestId || '') !== String(data.requestId || '')) return prev;
            return { ...prev, visible: false };
          });
          setAssetPrefetchBlocking(false);
        }
      };

      navigator.serviceWorker.addEventListener('message', onMessage);
      return () => {
        navigator.serviceWorker.removeEventListener('message', onMessage);
      };
    } catch (e) {
    }
  }, []);

  const prefetchExamImages = useCallback((ujian) => {
    try {
      if (typeof navigator === 'undefined') return;
      if (!('serviceWorker' in navigator)) return;
      const tests = Array.isArray(ujian?.peserta_tests) ? ujian.peserta_tests : [];
      const urls = new Set<string>();

      tests.forEach((t) => {
        extractImageUrlsFromHtml(t?.text).forEach((u) => urls.add(u));
        (Array.isArray(t?.options) ? t.options : []).forEach((o) => {
          extractImageUrlsFromHtml(o?.text).forEach((u) => urls.add(u));
        });
        (Array.isArray(t?.relations) ? t.relations : []).forEach((r) => {
          extractImageUrlsFromHtml(r?.text).forEach((u) => urls.add(u));
        });
      });

      const list = Array.from(urls);
      if (!list.length) return;

      const warmBrowserCache = () => {
        // Tanpa service worker aktif, cukup hangatkan cache HTTP browser tanpa memblokir ujian.
        setAssetPrefetchBlocking(false);
        list.forEach((u) => {
          try {
            const img = new Image();
            img.decoding = 'async';
            img.src = u;
          } catch (e) {
          }
        });
      };

      const requestId = `${ujian?.id || 'ujian'}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const startPrefetch = async () => {
        let registration: ServiceWorkerRegistration | null = null;
        try {
          registration = typeof navigator.serviceWorker.getRegistration === 'function'
            ? await navigator.serviceWorker.getRegistration()
            : null;
        } catch (e) {
          registration = null;
        }
        if (!registration || !registration.active) {
          warmBrowserCache();
          return;
        }

        setAssetPrefetch({ visible: true, requestId, status: 'start', total: list.length, done: 0 });
        setAssetPrefetchBlocking(true);

        if (assetPrefetchTimeoutRef.current) {
          clearTimeout(assetPrefetchTimeoutRef.current);
          assetPrefetchTimeoutRef.current = null;
        }
        if (assetPrefetchHideRef.current) {
          clearTimeout(assetPrefetchHideRef.current);
          assetPrefetchHideRef.current = null;
        }
        assetPrefetchTimeoutRef.current = setTimeout(() => {
          assetPrefetchTimeoutRef.current = null;
          setAssetPrefetch((prev) => {
            if (String(prev?.requestId || '') !== String(requestId)) return prev;
            return { ...prev, visible: false };
          });
          setAssetPrefetchBlocking(false);
        }, 45000);

        registration.active.postMessage({ type: 'CACHE_URLS', urls: list, requestId });
      };
      startPrefetch().catch(() => {
      });
    } catch (e) {
    }
  }, [extractImageUrlsFromHtml]);

  const assetPrefetchProgress = useMemo(() => {
    const total = Number(assetPrefetch?.total) || 0;
    const doneRaw = Number(assetPrefetch?.done) || 0;
    const done = Math.min(Math.max(0, doneRaw), total);
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    return { total, done, pct };
  }, [assetPrefetch?.done, assetPrefetch?.total]);

  useEffect(() => {
    return () => {
      if (assetPrefetchTimeoutRef.current) {
        clearTimeout(assetPrefetchTimeoutRef.current);
        assetPrefetchTimeoutRef.current = null;
      }
      if (assetPrefetchHideRef.current) {
        clearTimeout(assetPrefetchHideRef.current);
        assetPrefetchHideRef.current = null;
      }
    };
  }, []);

  return {
    assetPrefetch,
    assetPrefetchBlocking,
    assetPrefetchProgress,
    prefetchExamImages,
    extractImageUrlsFromHtml
  };
}
