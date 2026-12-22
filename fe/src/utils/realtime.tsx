import axios from 'axios';
import { useEffect, useRef, useState } from 'react';

export type ExamEvent = {
  rev: number;
  type: string;
  jadwalId?: string;
  loginId?: string;
  pesertaId?: string;
  ruang?: string;
  at: number;
};

export function apiUrl(path: string): string {
  const base = axios.defaults.baseURL || '';
  if (!base) return path;
  return base.replace(/\/+$/, '') + path;
}

/**
 * Subscribe to lightweight exam monitoring invalidations for one jadwal using
 * Server-Sent Events. Returns whether the stream is currently connected; the
 * caller keeps polling as a correctness fallback when this is false.
 */
export function useExamEvents(
  jid: string | undefined,
  jadwalID: string | undefined,
  onEvent: (event: ExamEvent | null) => void
): boolean {
  const [connected, setConnected] = useState(false);
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    if (!jid || !jadwalID || typeof window === 'undefined' || typeof window.EventSource === 'undefined') {
      setConnected(false);
      return undefined;
    }
    let streamUrl = apiUrl(`/jadwals/${encodeURIComponent(jid)}/${encodeURIComponent(jadwalID)}/events`);
    try {
      const sekolahId = window.localStorage.getItem('activeSekolahId');
      if (sekolahId) {
        streamUrl += `${streamUrl.includes('?') ? '&' : '?'}sekolahId=${encodeURIComponent(sekolahId)}`;
      }
    } catch (_) {
      // localStorage tidak tersedia: tetap buka stream tanpa sekolahId
    }
    const source = new window.EventSource(streamUrl, { withCredentials: true });
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    const handle = (event: MessageEvent) => {
      let payload: ExamEvent | null = null;
      try {
        payload = JSON.parse(event.data) as ExamEvent;
      } catch (_) {
        payload = null;
      }
      if (handlerRef.current) handlerRef.current(payload);
    };
    source.addEventListener('exam', handle as EventListener);
    return () => {
      source.removeEventListener('exam', handle as EventListener);
      source.close();
      setConnected(false);
    };
  }, [jid, jadwalID]);

  return connected;
}
