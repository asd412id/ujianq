import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Manages online/offline detection with debounced UI state.
 * Tracks both browser connectivity and backend reachability.
 */
export default function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [isBackendReachable, setIsBackendReachable] = useState(true);
  const [uiOnline, setUiOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [uiBackendReachable, setUiBackendReachable] = useState(true);
  const uiOnlineTimerRef = useRef(null);
  const uiBackendTimerRef = useRef(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const thresholdMs = 1200;

    if (!isOnline) {
      if (uiOnlineTimerRef.current) {
        clearTimeout(uiOnlineTimerRef.current);
        uiOnlineTimerRef.current = null;
      }
      setUiOnline(false);
      return;
    }

    if (!uiOnline) {
      if (!uiOnlineTimerRef.current) {
        uiOnlineTimerRef.current = setTimeout(() => {
          uiOnlineTimerRef.current = null;
          setUiOnline(true);
        }, thresholdMs);
      }
    }

    return () => {
      if (uiOnlineTimerRef.current) {
        clearTimeout(uiOnlineTimerRef.current);
        uiOnlineTimerRef.current = null;
      }
    };
  }, [isOnline, uiOnline]);

  useEffect(() => {
    const thresholdMs = 1200;

    if (!isOnline) {
      if (uiBackendTimerRef.current) {
        clearTimeout(uiBackendTimerRef.current);
        uiBackendTimerRef.current = null;
      }
      setUiBackendReachable(true);
      return;
    }

    if (isBackendReachable) {
      if (uiBackendTimerRef.current) {
        clearTimeout(uiBackendTimerRef.current);
        uiBackendTimerRef.current = null;
      }
      setUiBackendReachable(true);
      return;
    }

    if (uiBackendReachable && !uiBackendTimerRef.current) {
      uiBackendTimerRef.current = setTimeout(() => {
        uiBackendTimerRef.current = null;
        setUiBackendReachable(false);
      }, thresholdMs);
    }

    return () => {
      if (uiBackendTimerRef.current) {
        clearTimeout(uiBackendTimerRef.current);
        uiBackendTimerRef.current = null;
      }
    };
  }, [isBackendReachable, isOnline, uiBackendReachable]);

  const markReachable = useCallback(() => setIsBackendReachable(true), []);
  const markUnreachable = useCallback(() => setIsBackendReachable(false), []);

  return {
    isOnline,
    isBackendReachable,
    uiOnline,
    uiBackendReachable,
    setIsBackendReachable,
    markReachable,
    markUnreachable
  };
}
