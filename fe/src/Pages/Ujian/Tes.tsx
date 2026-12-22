import axios from 'axios';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Dialog, DialogBody, DialogContent, DialogTitle } from '../../components/ui/dialog';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useOnlineStatus from './hooks/useOnlineStatus'
import useAssetPrefetch from './hooks/useAssetPrefetch'
import AuthPeserta from '../../layouts/AuthPeserta'
import { useAppStore } from '../../store/appStore';
import { useNavigate } from 'react-router-dom';
import { TbCircleDot } from 'react-icons/tb';
import Xarrow, { useXarrow } from 'react-xarrows';
import md5 from 'md5';
import { generateColor } from '../../utils/Helpers';
import { MdArrowBack, MdArrowForward, MdDoneAll } from 'react-icons/md';
import TestConfirmationModal from './TestConfirmationModal';
import SafeHtml from '../../components/SafeHtml';
import { apiErrorMessage, isTransientRequestError } from '../../lib/apiError';
import { clearSession } from '../../lib/session';
import { HiOutlineExclamationCircle } from 'react-icons/hi';
import {
  saveJawaban, loadJawaban,
  saveProgress, loadProgress,
  saveExamSnapshot, loadExamSnapshot,
  clearExamCache as clearIDBExamCache,
  initOfflineStorage, getStorageEstimate,
  savePendingFinish, loadPendingFinish, clearPendingFinish
} from '../../utils/offlineStorage';

export default function Tes() {
  const [error, setError] = useState(null);
  const [isLogin, setIsLogin] = useState(false);
  const dataUjian = useAppStore((state) => state.dataUjian);
  const setDataUjian = useAppStore((state) => state.setDataUjian);
  const number = useAppStore((state) => state.nomorSoal);
  const setNumber = useAppStore((state) => state.setNomorSoal);
  const [soal, setSoal] = useState<any>({});
  const jawaban = useAppStore((state) => state.jawaban);
  const setJawaban = useAppStore((state) => state.setJawaban);
  const [crts, setCrts] = useState<any>({});
  const navigate = useNavigate();
  const stopUjian = useAppStore((state) => state.stopUjian);
  const setStopUjian = useAppStore((state) => state.setStopUjian);
  const serverTimeOffset = useAppStore((state) => state.serverTimeOffset);
  const setServerTimeOffset = useAppStore((state) => state.setServerTimeOffset);
  const serverNow = useCallback(() => Date.now() + serverTimeOffset, [serverTimeOffset]);
  const setTm = useAppStore((state) => state.setMonitoringInterval);
  const [ready, setReady] = useState(null);
  const [openDialog, setOpenDialog] = useState(false);
  const { isOnline, isBackendReachable, uiOnline, uiBackendReachable, setIsBackendReachable } = useOnlineStatus();
  const { assetPrefetchBlocking, assetPrefetchProgress, prefetchExamImages } = useAssetPrefetch();
  const [isSyncing, setIsSyncing] = useState(false);
  const [storageWarning, setStorageWarning] = useState(null);
  const [transitionBlocking, setTransitionBlocking] = useState({ visible: false, text: '' });
  const [timeUp, setTimeUp] = useState(false);
  const [timeUpDialog, setTimeUpDialog] = useState(false);
  const timeUpFinalizeTimerRef = useRef(null);
  const timeUpRetryCountRef = useRef(0);
  const updateXarrow = useXarrow();
  const updateXarrowRef = useRef(updateXarrow);
  const xarrowIntervalRef = useRef(null);
  const pollingInFlightRef = useRef(false);
  const pollUjianStatusRef = useRef(null);
  const getUjianRef = useRef(null);
  const syncInFlightRef = useRef(false);
  const syncRetryTimeoutRef = useRef(null);
  const updateAnswerRef = useRef(null);
  const jawabanRef = useRef(jawaban);
  const autoSyncTimeoutRef = useRef(null);
  const isFinalizingRef = useRef(false);
  const [pendingFinish, setPendingFinish] = useState(false);
  const errorTimerRef = useRef(null);
  const pendingFinishRetryRef = useRef(null);
  const mountedRef = useRef(true);

  const notifyError = useCallback((message, duration = 3000) => {
    if (errorTimerRef.current) {
      clearTimeout(errorTimerRef.current);
      errorTimerRef.current = null;
    }
    setError(message);
    if (duration > 0) {
      errorTimerRef.current = setTimeout(() => {
        errorTimerRef.current = null;
        setError(null);
      }, duration);
    }
  }, []);

  const stableStringify = useCallback((value) => {
    const t = typeof value;
    if (value == null || t === 'number' || t === 'boolean') return String(value);
    if (t === 'string') return JSON.stringify(value);
    if (t !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) {
      return `[${value.map((v) => stableStringify(v)).join(',')}]`;
    }
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }, []);

  const isSameAnswerEntry = useCallback((a, b) => {
    try {
      if (!a || !b) return false;
      if (String(a.type || '') !== String(b.type || '')) return false;
      if (Number(a.num) !== Number(b.num)) return false;
      return stableStringify(a.jawaban) === stableStringify(b.jawaban);
    } catch (e) {
      return false;
    }
  }, [stableStringify]);

  const clearLocalCache = useCallback((id) => {
    if (!id) return;
    clearIDBExamCache(id).catch(() => {});
  }, []);

  const cacheExamSnapshot = useCallback((ujian) => {
    if (!ujian?.id) return;
    saveExamSnapshot(String(ujian.id), ujian).catch(() => {});
  }, []);

  const hydrateFromOfflineCache = useCallback(async () => {
    try {
      const cached = await loadExamSnapshot();
      if (!mountedRef.current) return false;
      if (!cached || !cached?.id) return false;

      if (cached.server_time) {
        setServerTimeOffset(cached.server_time - Date.now());
      }
      setDataUjian(cached);

      let mergedJawaban = {};
      try {
        const serverSeed = {};
        (Array.isArray(cached?.peserta_tests) ? cached.peserta_tests : []).forEach((v) => {
          if (!v?.id) return;
          serverSeed[v.id] = {
            num: v.num,
            type: v.type,
            jawaban: v.jawaban,
            sent: true
          };
        });
        mergedJawaban = { ...serverSeed };
      } catch (e) {
      }

      try {
        const cachedJawab = await loadJawaban(String(cached.id));
        if (!mountedRef.current) return false;
        if (cachedJawab && typeof cachedJawab === 'object') {
          // Only use cached entries that were NOT yet sent to server.
          // Server snapshot is authoritative for already-sent answers.
          Object.keys(cachedJawab).forEach(key => {
            const entry = cachedJawab[key];
            if (entry && entry.sent === false) {
              mergedJawaban[key] = entry;
            }
          });
        }
      } catch (e) {
      }

      setJawaban({ ...mergedJawaban });

      let nextNumber = cached.current_number ?? 0;
      try {
        const cachedProgress = await loadProgress(String(cached.id));
        if (!mountedRef.current) return false;
        if (cachedProgress && Number.isInteger(cachedProgress.number)) {
          nextNumber = cachedProgress.number;
        }
      } catch (e) {
      }
      const maxIdx = Math.max(0, (cached?.peserta_tests?.length ?? 0) - 1);
      setNumber(Math.min(Math.max(0, nextNumber), maxIdx));

      setIsLogin(true);

      // Check if there's a queued finish from a prior offline session
      try {
        const pf = await loadPendingFinish(String(cached.id));
        if (!mountedRef.current) return false;
        if (pf) setPendingFinish(true);
      } catch { /* noop */ }

      return true;
    } catch (e) {
      return false;
    }
  }, [setDataUjian, setJawaban, setNumber, setServerTimeOffset]);

  const strictPage = Boolean(dataUjian?.jadwal?.strict_page);
  const leaveDeadlineRef = useRef(null);
  const leaveIntervalRef = useRef(null);
  const leaveArmedRef = useRef(false);
  const [leaveGuard, setLeaveGuard] = useState({ open: false, secondsLeft: 0, reason: '' });
  const leaveOpenPrevRef = useRef(false);

  const endMs = useMemo(() => {
    if (!dataUjian?.start || !dataUjian?.jadwal?.duration) return null;
    const startMs = new Date(dataUjian.start).getTime();
    const durationMs = Number(dataUjian.jadwal.duration) * 60 * 1000;
    return startMs + durationMs;
  }, [dataUjian?.jadwal?.duration, dataUjian?.start]);

  // AudioContext singleton ref to avoid leaking instances
  const audioCtxRef = useRef(null);

  const playLeaveWarningSound = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.value = 880;

      const t0 = ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.25);

      osc.connect(gain);
      gain.connect(ctx.destination);

      if (ctx.state === 'suspended') {
        ctx.resume?.().catch(() => { });
      }

      osc.start(t0);
      osc.stop(t0 + 0.26);
    } catch (e) {
    }
  }, []);

  useEffect(() => {
    if (leaveGuard.open && !leaveOpenPrevRef.current) {
      playLeaveWarningSound();
    }
    leaveOpenPrevRef.current = leaveGuard.open;
  }, [leaveGuard.open, playLeaveWarningSound]);

  const lineId = useMemo(() => {
    if (soal?.type !== 'JD' || soal?.id == null) return null;
    return 'line' + soal.id;
  }, [soal?.id, soal?.type]);

  useEffect(() => {
    updateXarrowRef.current = updateXarrow;
  }, [updateXarrow]);

  useEffect(() => {
    setNumber(0);
    setStopUjian(false);
    // jawaban is reset inside getUjian to avoid flash-clearing answers
  }, [setNumber, setStopUjian]);

  const getUjian = useCallback(async () => {
    try {
      setReady(null);
      setJawaban({});
      setTransitionBlocking({ visible: true, text: 'Memuat Ujian...' });
      const res = await axios.get('/ujian');
      if (!mountedRef.current) return;
      setIsBackendReachable(true);
      const payload = res?.data;
      const isListResponse = payload && typeof payload === 'object' && Array.isArray(payload?.datas);
      const isActiveExamResponse = payload && typeof payload === 'object' && !Array.isArray(payload) && payload?.jadwal && Array.isArray(payload?.peserta_tests);

      if (isListResponse) {
        setTransitionBlocking({ visible: false, text: '' });
        navigate('/ujian');
      } else if (isActiveExamResponse) {
        if (payload.server_time) {
          setServerTimeOffset(payload.server_time - Date.now());
        }
        cacheExamSnapshot(payload);
        prefetchExamImages(payload);
        setDataUjian(payload);
        const jawab = {};
        payload.peserta_tests.forEach(v => {
          jawab[v.id] = {
            num: v.num,
            type: v.type,
            jawaban: v.jawaban,
            sent: true
          };
        });

        let mergedJawaban = { ...jawab };
        try {
          const cached = await loadJawaban(String(res.data.id));
          if (!mountedRef.current) return;
          if (cached && typeof cached === 'object') {
            // Only use cached entries that were NOT yet sent to server.
            // Server data is authoritative for sent answers.
            Object.keys(cached).forEach(key => {
              const entry = cached[key];
              if (entry && entry.sent === false) {
                mergedJawaban[key] = entry;
              }
            });
          }
        } catch (e) {
        }

        setJawaban({ ...mergedJawaban });

        let nextNumber = payload.current_number;
        try {
          const cachedProgress = await loadProgress(String(payload.id));
          if (!mountedRef.current) return;
          if (cachedProgress && Number.isInteger(cachedProgress.number)) {
            nextNumber = cachedProgress.number;
          }
        } catch (e) {
        }
        const maxIdx = Math.max(0, (payload?.peserta_tests?.length ?? 0) - 1);
        setNumber(Math.min(Math.max(0, nextNumber), maxIdx));
        setTransitionBlocking({ visible: false, text: '' });
        setIsLogin(true);

        // Check if there's a queued finish from prior offline session
        try {
          const pf = await loadPendingFinish(String(payload.id));
          if (!mountedRef.current) return;
          if (pf) setPendingFinish(true);
        } catch { /* noop */ }

        // Server says exam is expired — trigger timeUp so client flushes answers then closes
        if (payload.expired) {
          setTimeUp(true);
          setTimeUpDialog(true);
        }
      } else {
        setTransitionBlocking({ visible: false, text: '' });
        notifyError('Gagal memuat data ujian. Silakan coba lagi.');
        setIsLogin(false);
        setDataUjian(null);
        setJawaban({});
        setNumber(0);
        setStopUjian(false);

        setTm((prev) => {
          if (prev) clearTimeout(prev);
          return null;
        });
        navigate('/ujian', { replace: true });
      }
    } catch (error) {
      if (!mountedRef.current) return;
      setTransitionBlocking({ visible: false, text: '' });
      if (!error?.response) {
        setIsBackendReachable(false);
        const ok = await hydrateFromOfflineCache();
        if (!mountedRef.current) return;
        if (ok) {
          setTransitionBlocking({ visible: false, text: '' });
          notifyError('Kamu sedang offline. Ujian dibuka dari cache.');
          return;
        }
      }
      notifyError(apiErrorMessage(error, 'Gagal mengambil data ujian'));
      setIsLogin(false);
      setDataUjian(null);
      setJawaban({});
      setNumber(0);
      setStopUjian(false);

      setTm((prev) => {
        if (prev) clearTimeout(prev);
        return null;
      });
      navigate('/ujian');
    }
  }, [cacheExamSnapshot, hydrateFromOfflineCache, navigate, notifyError, prefetchExamImages, setDataUjian, setIsBackendReachable, setJawaban, setNumber, setServerTimeOffset, setStopUjian, setTm]);

  const pollUjianStatus = useCallback(async () => {
    if (!isLogin || !dataUjian?.id) return;
    if (pollingInFlightRef.current) return;
    pollingInFlightRef.current = true;
    let continuePolling = true;
    try {
      const res = await axios.get('/ujian');
      if (!mountedRef.current) {
        continuePolling = false;
        return;
      }
      setIsBackendReachable(true);
      if (Array.isArray(res.data?.datas)) {
        continuePolling = false;
        clearLocalCache(dataUjian.id);
        setIsLogin(false);
        setDataUjian(null);
        setJawaban({});
        setNumber(0);
        setStopUjian(false);
        navigate('/ujian');
        return;
      }

      if (res?.data?.id && res.data.id !== dataUjian.id) {
        continuePolling = false;
        clearLocalCache(dataUjian.id);
        setIsLogin(false);
        setDataUjian(null);
        setJawaban({});
        setNumber(0);
        setStopUjian(false);
        navigate('/ujian');
        return;
      }

      // Server flagged exam as expired — trigger timeUp so client flushes answers
      if (res?.data?.expired && !timeUp) {
        setTimeUp(true);
        setTimeUpDialog(true);
      }
    } catch (err) {
      if (!mountedRef.current) {
        continuePolling = false;
        return;
      }
      if (!err?.response) {
        setIsBackendReachable(false);
      }
      if (err?.response?.status === 401) {
        continuePolling = false;
        clearSession();
        return;
      }
      if (err?.response?.status === 406) {
        continuePolling = false;
        clearLocalCache(dataUjian.id);
        setIsLogin(false);
        setDataUjian(null);
        setJawaban({});
        setNumber(0);
        setStopUjian(false);
        navigate('/ujian');
        return;
      }
    } finally {
      pollingInFlightRef.current = false;
      if (continuePolling && mountedRef.current) {
        setTm((prev) => {
          if (prev) clearTimeout(prev);
          return setTimeout(() => {
            pollUjianStatusRef.current?.();
          }, 10000);
        });
      }
    }
  }, [clearLocalCache, dataUjian?.id, isLogin, navigate, setDataUjian, setIsBackendReachable, setJawaban, setNumber, setStopUjian, setTm, timeUp]);

  useEffect(() => {
    pollUjianStatusRef.current = pollUjianStatus;
  }, [pollUjianStatus]);

  useEffect(() => {
    getUjianRef.current = getUjian;
  }, [getUjian]);

  const clearLeaveGuard = useCallback(() => {
    leaveArmedRef.current = false;
    leaveDeadlineRef.current = null;
    if (leaveIntervalRef.current) {
      clearInterval(leaveIntervalRef.current);
      leaveIntervalRef.current = null;
    }
    setLeaveGuard({ open: false, secondsLeft: 0, reason: '' });
  }, []);

  const sendForceStopBeacon = useCallback(() => {
    try {
      const id = dataUjian?.id;
      if (!id) return;
      const apiBase = process.env.REACT_APP_BACKEND_URL || '';
      const url = `${apiBase}/ujian/${id}/force-stop`;
      // Use fetch with keepalive for reliable cross-origin stop
      if (typeof fetch === 'function') {
        // Use Blob with text/plain to avoid CORS preflight (no custom headers)
        const blob = new Blob(['{}'], { type: 'text/plain' });
        fetch(url, {
          method: 'POST',
          keepalive: true,
          credentials: 'include',
          body: blob
        }).catch(() => {});
      } else if (navigator?.sendBeacon) {
        const fd = new FormData();
        fd.append('payload', '{}');
        navigator.sendBeacon(url, fd);
      }
    } catch (e) {
    }
  }, [dataUjian?.id]);

  const forceStopNow = useCallback(async () => {
    const id = dataUjian?.id;
    clearLeaveGuard();
    if (!id) {
      navigate('/ujian');
      return;
    }
    let stopError: any = null;
    try {
      await axios.post(`/ujian/${id}/force-stop`);
    } catch (e) {
      try {
        await axios.patch(`/ujian/${id}`);
      } catch (e2) {
        stopError = e2;
      }
    }
    if (stopError) {
      const status = stopError?.response?.status;
      if (status === 401) {
        clearSession();
        return;
      }
      if (isTransientRequestError(stopError)) {
        if (!stopError?.response) {
          setIsBackendReachable(false);
        }
        await savePendingFinish(String(id)).catch(() => {});
        setPendingFinish(true);
        notifyError('Gagal menghentikan ujian. Akan dicoba otomatis saat koneksi pulih.');
        navigate('/ujian');
        return;
      }
    }
    clearLocalCache(id);
    setIsLogin(false);
    setDataUjian(null);
    setJawaban({});
    setNumber(0);
    setStopUjian(false);
    navigate('/ujian');
  }, [clearLeaveGuard, clearLocalCache, dataUjian?.id, navigate, notifyError, setIsBackendReachable, setDataUjian, setJawaban, setNumber, setStopUjian]);

  const startLeaveGuard = useCallback((reason) => {
    if (!strictPage || !isLogin || !dataUjian?.id) return;
    if (leaveArmedRef.current) return;

    const seconds = 10;
    leaveArmedRef.current = true;
    leaveDeadlineRef.current = serverNow() + seconds * 1000;
    setLeaveGuard({ open: !document.hidden, secondsLeft: seconds, reason: reason || '' });

    leaveIntervalRef.current = setInterval(() => {
      const deadline = leaveDeadlineRef.current;
      if (!deadline) return;
      const remaining = Math.max(0, Math.ceil((deadline - serverNow()) / 1000));

      setLeaveGuard((p) => ({
        ...p,
        secondsLeft: remaining,
        open: p.open || !document.hidden
      }));

      if (remaining <= 0) {
        if (leaveIntervalRef.current) {
          clearInterval(leaveIntervalRef.current);
          leaveIntervalRef.current = null;
        }
        if (leaveArmedRef.current) {
          forceStopNow();
        }
      }
    }, 250);
  }, [dataUjian?.id, forceStopNow, isLogin, serverNow, strictPage]);

  useEffect(() => {
    if (!strictPage || !isLogin || !dataUjian?.id) {
      clearLeaveGuard();
      return;
    }

    try {
      window.history.pushState(null, '', window.location.href);
    } catch (e) {
    }

    const onPopState = () => {
      try {
        window.history.pushState(null, '', window.location.href);
      } catch (e) {
      }
      startLeaveGuard('Kamu mencoba meninggalkan halaman ujian. Ujian akan diakhiri otomatis jika kamu tetap keluar.');
      setLeaveGuard((p) => ({ ...p, open: true }));
    };

    const onBeforeUnload = (e) => {
      if (!strictPage || !isLogin || !dataUjian?.id) return;
      sendForceStopBeacon();
      e.preventDefault();
      e.returnValue = '';
      return '';
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        startLeaveGuard('Kamu berpindah tab/keluar dari halaman ujian. Ujian akan diakhiri otomatis jika kamu tidak kembali.');
        return;
      }
      if (leaveArmedRef.current) {
        setLeaveGuard((p) => ({ ...p, open: true }));
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      clearLeaveGuard();
    };
  }, [clearLeaveGuard, dataUjian?.id, isLogin, sendForceStopBeacon, startLeaveGuard, strictPage]);


  const pendingCount = useMemo(() => {
    return Object.values((jawaban || {}) as Record<string, any>).filter(v => v?.sent === false).length;
  }, [jawaban]);

  const timeUpReasonText = useMemo(() => {
    if (!uiOnline) return 'Kamu sedang offline. Jawaban tersimpan di perangkat dan akan dikirim saat online.';
    if (!uiBackendReachable) return 'Koneksi terputus. Jawaban tersimpan di perangkat dan akan dikirim ulang otomatis.';
    if (pendingCount > 0) return `Masih ada ${pendingCount} jawaban belum terkirim. Sedang mencoba mengirim...`;
    return 'Sedang menyelesaikan ujian...';
  }, [pendingCount, uiBackendReachable, uiOnline]);

  const uiStatusText = useMemo(() => {
    if (!uiOnline) return 'Terputus';
    if (!uiBackendReachable) return isSyncing ? 'Mencoba mengirim...' : 'Terputus';
    return isSyncing ? 'Terhubung • Mengirim...' : 'Terhubung';
  }, [isSyncing, uiBackendReachable, uiOnline]);

  const unansweredNumbers = useMemo(() => {
    const tests = Array.isArray(dataUjian?.peserta_tests) ? dataUjian.peserta_tests : [];
    const missing = [];

    const isAnswered = (test) => {
      const ans = jawaban?.[test?.id]?.jawaban;
      if (!ans) return false;

      if (test?.type === 'IS' || test?.type === 'U') {
        const v = ans?.answer;
        return typeof v === 'string' ? v.trim().length > 0 : Boolean(v);
      }

      const cr = ans?.corrects;
      if (!cr || typeof cr !== 'object') return false;

      if (test?.type === 'PG' || test?.type === 'PGK') {
        return Object.values(cr).some(v => v === true);
      }

      if (test?.type === 'BS') {
        const keys = Array.isArray(test?.options) ? test.options.map(o => o.key) : [];
        if (keys.length === 0) return false;
        return keys.every(k => cr[k] === true || cr[k] === false);
      }

      if (test?.type === 'JD') {
        const keys = Array.isArray(test?.options) ? test.options.map(o => o.key) : [];
        if (keys.length === 0) return false;
        return keys.every(k => cr[k] !== null && cr[k] !== undefined);
      }

      return true;
    };

    tests.forEach((t, idx) => {
      if (!isAnswered(t)) {
        missing.push((Number.isInteger(t?.num) ? t.num : idx) + 1);
      }
    });

    const unique = Array.from(new Set(missing));
    unique.sort((a, b) => a - b);
    return unique;
  }, [dataUjian?.peserta_tests, jawaban]);

  const unansweredNumbersText = useMemo(() => {
    if (unansweredNumbers.length === 0) return '';
    const shown = unansweredNumbers.slice(0, 18);
    const suffix = unansweredNumbers.length > shown.length ? '…' : '';
    return `${shown.join(', ')}${suffix}`;
  }, [unansweredNumbers]);

  const applySentToFilter = useCallback((filter: Record<string, any>) => {
    setJawaban((prev) => {
      const next = { ...(prev || {}) };
      Object.keys(filter || {}).forEach((k) => {
        const current = prev?.[k];
        const sentPayload = filter?.[k];
        if (!current || !sentPayload) return;
        if (isSameAnswerEntry(current, sentPayload)) {
          next[k] = { ...current, sent: true };
        }
      });
      return next;
    });
  }, [isSameAnswerEntry, setJawaban]);

  const updateAnswer = useCallback(async () => {
    if (!dataUjian?.id) return false;
    if (!isOnline) return false;
    if (syncInFlightRef.current) return false;
    const currentJawaban = jawabanRef.current;
    if (!currentJawaban || Object.keys(currentJawaban).length === 0) return true;

    const unsentEntries: [string, any][] = Object.entries(currentJawaban as Record<string, any>).filter(([i, v]) => v?.sent === false);
    const filter: Record<string, any> = Object.fromEntries(unsentEntries);
    if (Object.keys(filter).length === 0) return true;

    syncInFlightRef.current = true;
    setIsSyncing(true);
    try {
      await axios.put('/ujian/' + dataUjian.id, filter);
      setIsBackendReachable(true);
      applySentToFilter(filter);
      return true;
    } catch (error) {
      const status = error?.response?.status;
      if (!error?.response || (typeof status === 'number' && status >= 500)) {
        setIsBackendReachable(false);
      }
      if (status === 401) {
        clearSession();
        return false;
      }
      if (status === 406) {
        // Exam was closed (possibly by cron) — try late-submit endpoint
        try {
          await axios.post('/ujian/' + dataUjian.id + '/late-submit', filter);
          setIsBackendReachable(true);
          applySentToFilter(filter);
          return true;
        } catch (lateErr) {
          if (!isTransientRequestError(lateErr)) {
            // Late-submit window is closed and cannot be retried; give up.
            clearLocalCache(dataUjian?.id);
            setDataUjian(null);
            setJawaban({});
            setNumber(0);
            setStopUjian(false);
            navigate('/ujian');
            return false;
          }
          // Transient failure: keep cached answers and retry below.
          if (!lateErr?.response) {
            setIsBackendReachable(false);
          }
        }
      }

      if (!syncRetryTimeoutRef.current) {
        syncRetryTimeoutRef.current = setTimeout(() => {
          syncRetryTimeoutRef.current = null;
          updateAnswerRef.current?.();
        }, 3000);
      }
      return false;
    } finally {
      syncInFlightRef.current = false;
      setIsSyncing(false);
    }
  }, [applySentToFilter, clearLocalCache, dataUjian?.id, isOnline, navigate, setIsBackendReachable, setDataUjian, setJawaban, setNumber, setStopUjian]);

  useEffect(() => {
    jawabanRef.current = jawaban;
  }, [jawaban]);

  useEffect(() => {
    updateAnswerRef.current = updateAnswer;
  }, [updateAnswer]);

  useEffect(() => {
    if (!dataUjian?.id) return;
    if (!jawaban || Object.keys(jawaban).length === 0) return;
    saveJawaban(String(dataUjian.id), jawaban).catch(() => {});
  }, [jawaban, dataUjian?.id]);

  useEffect(() => {
    if (!dataUjian?.id) return;
    const persistLatest = () => {
      const latest = jawabanRef.current;
      if (!latest || Object.keys(latest).length === 0) return;
      saveJawaban(String(dataUjian.id), latest).catch(() => {});
    };
    window.addEventListener('pagehide', persistLatest);
    return () => window.removeEventListener('pagehide', persistLatest);
  }, [dataUjian?.id]);

  useEffect(() => {
    if (!dataUjian?.id) return;
    saveProgress(String(dataUjian.id), { number }).catch(() => {});
  }, [number, dataUjian?.id]);

  useEffect(() => {
    if (!isOnline) return;
    if (pendingCount <= 0) return;

    if (autoSyncTimeoutRef.current) {
      clearTimeout(autoSyncTimeoutRef.current);
      autoSyncTimeoutRef.current = null;
    }

    const delay = isBackendReachable ? 800 : 5000;
    autoSyncTimeoutRef.current = setTimeout(() => {
      autoSyncTimeoutRef.current = null;
      updateAnswerRef.current?.();
    }, delay);

    return () => {
      if (autoSyncTimeoutRef.current) {
        clearTimeout(autoSyncTimeoutRef.current);
        autoSyncTimeoutRef.current = null;
      }
    };
  }, [isOnline, isBackendReachable, pendingCount, jawaban]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (syncRetryTimeoutRef.current) {
        clearTimeout(syncRetryTimeoutRef.current);
        syncRetryTimeoutRef.current = null;
      }
      if (autoSyncTimeoutRef.current) {
        clearTimeout(autoSyncTimeoutRef.current);
        autoSyncTimeoutRef.current = null;
      }
      if (errorTimerRef.current) {
        clearTimeout(errorTimerRef.current);
        errorTimerRef.current = null;
      }
      if (pendingFinishRetryRef.current) {
        clearTimeout(pendingFinishRetryRef.current);
        pendingFinishRetryRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isLogin) return;
    const checkQuota = async () => {
      const est = await getStorageEstimate();
      if (est.pct > 85) {
        setStorageWarning(`Penyimpanan perangkat hampir penuh (${est.pct}%). Jawaban mungkin tidak tersimpan offline.`);
      } else {
        setStorageWarning(null);
      }
    };
    checkQuota();
    const interval = setInterval(checkQuota, 60000);
    return () => clearInterval(interval);
  }, [isLogin]);

  const manualSync = useCallback(() => {
    if (!isOnline) {
      notifyError('Sedang offline. Jawaban kamu tersimpan di perangkat dan akan dikirim saat online.');
      return;
    }
    if (isSyncing) {
      notifyError('Sedang mengirim jawaban. Tunggu sebentar.');
      return;
    }
    updateAnswerRef.current?.();
  }, [isOnline, isSyncing, notifyError]);

  const finalizeUjian = useCallback(async () => {
    const id = dataUjian?.id;
    if (!id) return false;
    if (!isOnline) return false;
    if (!isBackendReachable) return false;
    if (pendingCount > 0) return false;
    if (isFinalizingRef.current) return false;
    isFinalizingRef.current = true;
    try {
      await axios.patch('/ujian/' + id);
      setIsBackendReachable(true);
      clearLocalCache(id);
      clearPendingFinish(String(id)).catch(() => {});
      setPendingFinish(false);
      setDataUjian(null);
      setJawaban({});
      setNumber(0);
      setStopUjian(false);
      setTimeUp(false);
      setTimeUpDialog(false);
      navigate('/ujian');
      return true;
    } catch (err) {
      const status = err?.response?.status;
      if (status === 401) {
        clearSession();
        return false;
      }
      if (status === 406) {
        // Exam already closed by cron — flush remaining answers via late-submit
        let lateErr: any = null;
        try {
          const unsent = Object.fromEntries(
            Object.entries((jawabanRef.current || {}) as Record<string, any>).filter(([, v]) => v?.sent === false)
          );
          if (Object.keys(unsent).length > 0) {
            await axios.post('/ujian/' + id + '/late-submit', unsent);
          }
        } catch (_lateErr) {
          lateErr = _lateErr;
        }
        if (lateErr && isTransientRequestError(lateErr)) {
          // Keep cached answers so the pending finish can retry later.
          if (!lateErr?.response) {
            setIsBackendReachable(false);
          }
          return false;
        }
        clearLocalCache(id);
        clearPendingFinish(String(id)).catch(() => {});
        setPendingFinish(false);
        setDataUjian(null);
        setJawaban({});
        setNumber(0);
        setStopUjian(false);
        setTimeUp(false);
        setTimeUpDialog(false);
        navigate('/ujian');
        return true;
      }
      if (!err?.response || (typeof status === 'number' && status >= 500)) {
        setIsBackendReachable(false);
      }
      return false;
    } finally {
      isFinalizingRef.current = false;
    }
  }, [clearLocalCache, dataUjian?.id, isBackendReachable, isOnline, navigate, pendingCount, setIsBackendReachable, setDataUjian, setJawaban, setNumber, setStopUjian]);

  useEffect(() => {
    if (!isLogin || !endMs) return;
    if (timeUp) return;

    const t = setInterval(() => {
      if (serverNow() >= endMs) {
        setTimeUp(true);
        setTimeUpDialog(true);
      }
    }, 1000);

    return () => {
      clearInterval(t);
    };
  }, [endMs, isLogin, serverNow, timeUp]);

  useEffect(() => {
    if (!isLogin || !endMs) return;
    if (timeUp) return;
    if (serverNow() < endMs) return;
    setTimeUp(true);
    setTimeUpDialog(true);
  }, [endMs, isLogin, serverNow, timeUp]);

  useEffect(() => {
    if (!timeUp || !dataUjian?.id) return;

    // Persist finish intent so it survives browser close
    savePendingFinish(String(dataUjian.id)).catch(() => {});
    setPendingFinish(true);

    if (timeUpFinalizeTimerRef.current) {
      clearTimeout(timeUpFinalizeTimerRef.current);
      timeUpFinalizeTimerRef.current = null;
    }
    timeUpRetryCountRef.current = 0;

    const attempt = async () => {
      if (isFinalizingRef.current) return;
      updateAnswerRef.current?.();
      const ok = await finalizeUjian();
      if (!ok) {
        // Exponential backoff: 3s, 6s, 12s, 24s, ... capped at 30s
        timeUpRetryCountRef.current += 1;
        const delay = Math.min(3000 * Math.pow(2, timeUpRetryCountRef.current - 1), 30000);
        timeUpFinalizeTimerRef.current = setTimeout(attempt, delay);
      }
    };
    attempt();

    return () => {
      if (timeUpFinalizeTimerRef.current) {
        clearTimeout(timeUpFinalizeTimerRef.current);
        timeUpFinalizeTimerRef.current = null;
      }
    };
  }, [dataUjian?.id, finalizeUjian, timeUp]);

  // Auto-finalize when coming back online with a queued pendingFinish
  useEffect(() => {
    if (!pendingFinish) return;
    if (!isOnline || !isBackendReachable) return;
    if (!dataUjian?.id) return;

    // Flush any remaining pending answers first, then finalize
    const doFinalize = async () => {
      if (pendingCount > 0) {
        updateAnswerRef.current?.();
        return; // will re-trigger when pendingCount drops to 0
      }
      const ok = await finalizeUjian();
      if (!ok) {
        // Retry after 3s if still online
        if (pendingFinishRetryRef.current) {
          clearTimeout(pendingFinishRetryRef.current);
        }
        pendingFinishRetryRef.current = setTimeout(() => {
          pendingFinishRetryRef.current = null;
          updateAnswerRef.current?.();
        }, 3000);
      }
    };
    doFinalize();
    return () => {
      if (pendingFinishRetryRef.current) {
        clearTimeout(pendingFinishRetryRef.current);
        pendingFinishRetryRef.current = null;
      }
    };
  }, [pendingFinish, isOnline, isBackendReachable, dataUjian?.id, pendingCount, finalizeUjian]);

  useEffect(() => {
    initOfflineStorage().finally(() => {
      if (mountedRef.current) {
        getUjianRef.current?.();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isLogin && dataUjian?.id) {
      pollUjianStatusRef.current?.();
    }
    return () => {
      setTm((prev) => {
        if (prev) clearTimeout(prev);
        return null;
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataUjian?.id, isLogin, setTm]);

  useEffect(() => {
    if (dataUjian && dataUjian.peserta_tests && number < dataUjian.peserta_tests.length) {
      setSoal(dataUjian.peserta_tests[number]);
    }
  }, [dataUjian, number]);

  useEffect(() => {
    if (Object.keys(soal).length > 0) {
      if (soal.type === 'PG' || soal.type === 'PGK' || soal.type === 'BS') {
        const opt = {};
        soal.options.forEach(v => {
          opt[v.key] = Boolean(jawaban[soal.id]?.jawaban?.corrects?.[v.key]);
        });
        setCrts(opt);
      } else if (soal.type === 'JD') {
        const opt = {};
        soal.options.forEach(v => {
          opt[v.key] = jawaban[soal.id]?.jawaban?.corrects?.[v.key] ?? null;
        });
        setCrts(opt);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jawaban, soal]);

  useEffect(() => {
    if (xarrowIntervalRef.current) {
      clearInterval(xarrowIntervalRef.current);
      xarrowIntervalRef.current = null;
    }

    if (soal.type !== 'JD') return;

    xarrowIntervalRef.current = setInterval(() => {
      updateXarrowRef.current?.();
    }, 500);
    return () => {
      if (xarrowIntervalRef.current) {
        clearInterval(xarrowIntervalRef.current);
        xarrowIntervalRef.current = null;
      }
    };
  }, [soal.id, soal.type]);

  useEffect(() => {
    if (soal.type === 'JD') {
      updateXarrowRef.current?.();
    }
  }, [crts, soal.id, soal.type]);

  useEffect(() => {
    if (stopUjian) {
      setTransitionBlocking({ visible: true, text: 'Menyelesaikan Ujian...' });
      if (endMs && serverNow() >= endMs) {
        setTimeUp(true);
        setTimeUpDialog(true);
        setStopUjian(false);
        setTransitionBlocking({ visible: false, text: '' });
        return;
      }
      if (!isOnline || !isBackendReachable) {
        // Queue finish for when we're back online
        savePendingFinish(String(dataUjian?.id)).catch(() => {});
        setPendingFinish(true);
        setStopUjian(false);
        setError('Sedang offline. Jawaban tersimpan lokal, ujian akan diselesaikan otomatis saat online.');
        setTransitionBlocking({ visible: false, text: '' });
        return;
      }

      const doStop = async () => {
        try {
          // Flush any pending answers first, then finalize
          if (pendingCount > 0) {
            const synced = await updateAnswer();
            if (!synced) {
              notifyError('Gagal mengirim jawaban. Silakan coba lagi.');
              setStopUjian(false);
              setTransitionBlocking({ visible: false, text: '' });
              return;
            }
          }
          await axios.patch('/ujian/' + dataUjian.id);
          setIsBackendReachable(true);
          clearLocalCache(dataUjian.id);
          clearPendingFinish(String(dataUjian.id)).catch(() => {});
          setPendingFinish(false);
          setDataUjian(null);
          setJawaban({});
          setNumber(0);
          setStopUjian(false);
          setTransitionBlocking({ visible: false, text: '' });
          navigate('/ujian');
        } catch (err) {
          const errStatus = err?.response?.status;
          if (!err?.response) {
            setIsBackendReachable(false);
            savePendingFinish(String(dataUjian?.id)).catch(() => {});
            setPendingFinish(true);
            notifyError('Gagal menghentikan ujian (offline). Akan dicoba otomatis saat online.');
          } else if (errStatus === 406) {
            // Exam already closed (cron) — flush remaining answers via late-submit
            let lateErr: any = null;
            try {
              const unsent = Object.fromEntries(
                Object.entries((jawabanRef.current || {}) as Record<string, any>).filter(([, v]) => v?.sent === false)
              );
              if (Object.keys(unsent).length > 0) {
                await axios.post('/ujian/' + dataUjian.id + '/late-submit', unsent);
              }
            } catch (_lateErr) {
              lateErr = _lateErr;
            }
            if (lateErr && isTransientRequestError(lateErr)) {
              // Transient failure: keep cached answers and retry later.
              if (!lateErr?.response) {
                setIsBackendReachable(false);
              }
              savePendingFinish(String(dataUjian?.id)).catch(() => {});
              setPendingFinish(true);
              notifyError('Gagal mengirim jawaban. Akan dicoba otomatis saat koneksi pulih.');
              setStopUjian(false);
              setTransitionBlocking({ visible: false, text: '' });
              return;
            }
            clearLocalCache(dataUjian.id);
            clearPendingFinish(String(dataUjian.id)).catch(() => {});
            setPendingFinish(false);
            setDataUjian(null);
            setJawaban({});
            setNumber(0);
            setStopUjian(false);
            setTransitionBlocking({ visible: false, text: '' });
            navigate('/ujian');
            return;
          } else {
            notifyError('Gagal menghentikan ujian: ' + apiErrorMessage(err));
          }
          setStopUjian(false);
          setTransitionBlocking({ visible: false, text: '' });
        }
      };
      doStop();
    }
  }, [clearLocalCache, dataUjian?.id, endMs, isBackendReachable, isOnline, navigate, notifyError, pendingCount, serverNow, setIsBackendReachable, setDataUjian, setJawaban, setNumber, setStopUjian, stopUjian, updateAnswer]);

  if (isLogin) {
    return (
      <AuthPeserta title={'Mengerjakan Soal: ' + (dataUjian ? dataUjian?.jadwal?.name : '...')} error={error}>

        <Dialog
          open={transitionBlocking.visible}
          onOpenChange={() => {
          }}
        >
          <DialogContent className='max-w-md' hideClose>
            <DialogTitle className='sr-only'>Memproses</DialogTitle>
            <DialogBody className='py-6'>
            <div className='text-center'>
              <div className='mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-slate-50 ring-1 ring-slate-200'>
                <span className='h-6 w-6 animate-spin rounded-full border-[3px] border-slate-700 border-t-transparent' />
              </div>
              <h3 className='mb-2 text-lg font-semibold text-slate-900'>{transitionBlocking.text || 'Memproses...'}</h3>
              <div className='mt-2 text-xs font-medium text-slate-500'>
                Tunggu sebentar.
              </div>
            </div>
            </DialogBody>
          </DialogContent>
        </Dialog>

        <Dialog open={assetPrefetchBlocking} onOpenChange={() => {}}>
          <DialogContent className='max-w-md' hideClose>
            <DialogTitle className='sr-only'>Menyiapkan Soal</DialogTitle>
            <DialogBody className='py-6'>
            <div className='text-center'>
              <div className='mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-sky-50 ring-1 ring-sky-200'>
                <span className='h-6 w-6 animate-spin rounded-full border-[3px] border-sky-600 border-t-transparent' />
              </div>
              <h3 className='mb-2 text-lg font-semibold text-slate-900'>Menyiapkan Soal</h3>
              <div className='mb-4 text-sm font-semibold text-slate-600 tabular-nums'>
                {assetPrefetchProgress.done}/{assetPrefetchProgress.total}
                <span className='ml-2 text-sky-700'>{assetPrefetchProgress.pct}%</span>
              </div>
              <div className='h-2 w-full overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200'>
                <div
                  className='h-full rounded-full bg-gradient-to-r from-sky-500 via-indigo-500 to-emerald-500 transition-[width] duration-300'
                  style={{ width: `${assetPrefetchProgress.pct}%` }}
                />
              </div>
              <div className='mt-4 text-xs font-medium text-slate-500'>
                Tunggu sebentar, soal sedang dipersiapkan.
              </div>
            </div>
            </DialogBody>
          </DialogContent>
        </Dialog>

        {!assetPrefetchBlocking && (
          <>
            <Dialog
              open={timeUpDialog}
              onOpenChange={(v) => {
                if (!v) setTimeUpDialog(true);
              }}
            >
              <DialogContent className='max-w-md' hideClose>
                <DialogTitle className='sr-only'>Waktu Ujian Habis</DialogTitle>
                <DialogBody className='py-6'>
                <div className='text-center'>
                  <HiOutlineExclamationCircle className='mx-auto mb-4 h-14 w-14 text-amber-600 dark:text-amber-200' />
                  <h3 className='mb-2 text-lg font-semibold text-slate-900'>Waktu Ujian Habis</h3>
                  <p className='mb-4 text-sm text-slate-600'>
                    Jawaban kamu sudah tersimpan di perangkat.
                  </p>
                  <div className='mb-5 rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-800 ring-1 ring-amber-200'>
                    {timeUpReasonText}
                  </div>
                  <div className='flex flex-col justify-center gap-2 sm:flex-row'>
                    <Button
                      variant='outline'
                      onClick={() => {
                        manualSync();
                      }}
                      disabled={!isOnline || pendingCount === 0 || isSyncing}
                    >
                      Kirim Jawaban
                    </Button>
                    <Button
                      variant='success'
                      onClick={async () => {
                        setTransitionBlocking({ visible: true, text: 'Menyelesaikan Ujian...' });
                        const ok = await finalizeUjian();
                        if (!ok) {
                          setTransitionBlocking({ visible: false, text: '' });
                        }
                      }}
                      disabled={!isOnline || !isBackendReachable || pendingCount > 0 || isSyncing}
                    >
                      Selesaikan
                    </Button>
                  </div>
                </div>
                </DialogBody>
              </DialogContent>
            </Dialog>

            <TestConfirmationModal
              open={openDialog}
              onClose={() => setOpenDialog(false)}
              onSubmit={() => {
                setTransitionBlocking({ visible: true, text: 'Menyelesaikan Ujian...' });
                setStopUjian(true);
              }}
              onError={() => window.location.reload()}
              confirmText='Ya, Selesai'
              cancelText='Lanjutkan'
              confirmColor='failure'
              icon={HiOutlineExclamationCircle}
              iconClassName='mx-auto mb-4 h-14 w-14 text-rose-600 dark:text-rose-200'
              blockIfUnanswered={unansweredNumbers.length}
            >
              <h5 className="text-lg font-semibold text-center" style={{ lineHeight: '1em' }}>Selesaikan ujian sekarang?</h5>
              {(!isOnline || !isBackendReachable) && (
                <div className='mt-3 mb-2 rounded-lg bg-rose-50 p-3 text-center text-sm font-semibold text-rose-700 ring-1 ring-rose-200'>
                  {!isOnline ? 'Kamu sedang offline.' : 'Koneksi terputus.'} Jawaban akan disimpan lokal dan ujian akan diselesaikan otomatis saat koneksi pulih.
                </div>
              )}
              {(!isOnline || !isBackendReachable) ? (
                <p className='mt-2 mb-6 text-center text-sm text-slate-600'>Jawaban yang sudah tersimpan tidak akan hilang.</p>
              ) : unansweredNumbers.length > 0 ? (
                <p className='mt-2 mb-4 text-center text-sm text-slate-600'>Kamu belum menjawab semua soal. Soal yang tidak dijawab akan mendapat <span className='font-bold text-rose-600'>nilai 0</span>.</p>
              ) : (
                <p className='mt-2 mb-6 text-center text-sm text-slate-600'>Pastikan jawaban kamu sudah sesuai. Ujian akan diakhiri setelah kamu konfirmasi.</p>
              )}
              {unansweredNumbers.length > 0 && (
                <div className='mb-4 rounded-lg bg-amber-50 p-3 text-left text-sm text-amber-800 ring-1 ring-amber-200'>
                  <div className='font-semibold'><span className='text-amber-900'>{unansweredNumbers.length}</span> dari <span className='text-amber-900'>{dataUjian?.peserta_tests?.length ?? 0}</span> soal belum dijawab:</div>
                  <div className='mt-1 break-words text-xs font-bold text-amber-900'>
                    Nomor {unansweredNumbersText}
                  </div>
                </div>
              )}
            </TestConfirmationModal>

            <Dialog
              open={leaveGuard.open}
              onOpenChange={(v) => {
                if (!v) setLeaveGuard((p) => ({ ...p, open: false }));
              }}
            >
              <DialogContent className='max-w-md'>
                <DialogTitle className='sr-only'>Peringatan Kunci Halaman</DialogTitle>
                <DialogBody className='py-6'>
                <div className='text-center'>
                  <HiOutlineExclamationCircle className='mx-auto mb-4 h-14 w-14 text-rose-600 dark:text-rose-200' />
                  <h3 className='mb-2 text-lg font-semibold text-slate-900'>Peringatan Kunci Halaman</h3>
                  <p className='mb-4 text-sm text-slate-600'>
                    {leaveGuard.reason || 'Kamu mencoba meninggalkan halaman ujian.'}
                  </p>
                  <div className='mb-5 rounded-lg bg-rose-50 p-3 text-sm font-bold text-rose-700'>
                    Ujian akan diakhiri otomatis dalam {leaveGuard.secondsLeft} detik.
                  </div>
                  <div className='flex justify-center gap-2'>
                    <Button
                      variant='outline'
                      onClick={() => {
                        clearLeaveGuard();
                      }}
                    >
                      Tetap di Halaman
                    </Button>
                    <Button
                      variant='destructive'
                      onClick={() => {
                        forceStopNow();
                      }}
                    >
                      Keluar & Akhiri
                    </Button>
                  </div>
                </div>
                </DialogBody>
              </DialogContent>
            </Dialog>

            <div className="flex w-full flex-col gap-3">
              <div className='rounded-2xl border border-slate-200/70 bg-white/70 p-4 shadow-sm shadow-slate-900/5 backdrop-blur'>
                <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
                  <div className='min-w-0'>
                    <div className='text-sm font-semibold text-sky-700'>Semangat mengerjakan!</div>
                    <div className='mt-0.5 truncate text-lg font-bold tracking-tight text-slate-900'>{dataUjian?.jadwal?.name}</div>
                    <div className='mt-1 text-xs font-medium text-slate-500'>Fokus, kerjakan satu per satu. Kamu pasti bisa.</div>
                  </div>
                  <div className='flex flex-col items-stretch gap-2 sm:items-end'>
                    <div className='inline-flex items-center justify-between gap-3 rounded-full bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200'>
                      <span>Soal</span>
                      <span className='text-sky-700'>{number + 1} / {dataUjian?.peserta_tests?.length ?? 0}</span>
                    </div>
                    <div className='flex items-center gap-2 rounded-xl bg-white/60 px-3 py-2 ring-1 ring-slate-200 sm:justify-end overflow-x-auto'>
                      <span className={`shrink-0 inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 whitespace-nowrap ${!uiOnline ? 'bg-rose-50 text-rose-700 ring-rose-200' : (!uiBackendReachable ? 'bg-amber-50 text-amber-700 ring-amber-200' : 'bg-emerald-50 text-emerald-700 ring-emerald-200')}`}>
                        {uiStatusText}{pendingCount > 0 ? ` • Belum terkirim ${pendingCount}` : ''}
                      </span>
                      {storageWarning && (
                        <span className='shrink-0 inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 whitespace-nowrap bg-amber-50 text-amber-700 ring-amber-200' title={storageWarning}>
                          Penyimpanan Hampir Penuh
                        </span>
                      )}
                      {pendingFinish && (
                        <span className='shrink-0 inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 whitespace-nowrap bg-blue-50 text-blue-700 ring-blue-200 animate-pulse'>
                          Menunggu Finalisasi
                        </span>
                      )}
                      <Button
                        variant='outline'
                        size='sm'
                        className='h-7 shrink-0 px-2 text-[11px]'
                        onClick={manualSync}
                        disabled={!isOnline || pendingCount === 0 || isSyncing}
                      >
                        Kirim
                      </Button>
                    </div>
                    <div className='h-2 w-full overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200 sm:w-56'>
                      <div
                        className='h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-500 transition-[width] duration-300'
                        style={{
                          width: `${((number + 1) / Math.max(1, (dataUjian?.peserta_tests?.length ?? 0))) * 100}%`
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>

          <Card className='ck-content rounded-2xl border border-slate-200/70 bg-white/70 shadow-sm shadow-slate-900/5'>
            <div className="flex flex-col items-start p-4 sm:p-5">
              <div className='inline-flex items-center gap-2 rounded-full bg-sky-50 px-3 py-1 text-xs font-bold italic text-sky-700 ring-1 ring-sky-200'>
                #SOAL {number + 1}
              </div>
              <div className="mt-4 w-full flex flex-col gap-5">
                <SafeHtml html={soal.text} />
                {soal.type === 'IS' ?
                  <Input key={soal.id} disabled={timeUp} placeholder='Masukkan jawaban disini' value={jawaban?.[soal.id]?.jawaban?.answer ?? ''} onChange={(e) => {
                    if (timeUp) return;
                    const jawab = {};
                    jawab[soal.id] = {
                      num: number,
                      type: soal.type,
                      sent: false,
                      answeredAt: serverNow(),
                      jawaban: {
                        answer: e.target.value
                      }
                    };
                    setJawaban((prev) => ({ ...(prev || {}), ...jawab }));
                  }} />
                  : soal.type === 'U' ?
                    <Textarea key={soal.id} disabled={timeUp} rows={5} placeholder='Masukkan jawaban disini' value={jawaban?.[soal.id]?.jawaban?.answer ?? ''} onChange={(e) => {
                      if (timeUp) return;
                      const jawab = {};
                      jawab[soal.id] = {
                        num: number,
                        type: soal.type,
                        sent: false,
                        answeredAt: serverNow(),
                        jawaban: {
                          answer: e.target.value
                        }
                      };
                      setJawaban((prev) => ({ ...(prev || {}), ...jawab }));
                    }} />
                    : soal.type === 'PG' ?
                      <div className="flex flex-col gap-1">
                        {soal.options.map((v, i) => {
                          return <label key={i} className={`flex gap-2 items-start`}>
                            <input type='radio' name='jawaban' className='mt-1' disabled={timeUp} checked={jawaban[soal.id]?.jawaban?.corrects?.[v.key] === true} onChange={e => {
                              if (timeUp) return;
                              const jawab = {};
                              const crts = {};
                              soal.options.forEach(vv => {
                                crts[vv.key] = v.key === vv.key;
                              });
                              jawab[soal.id] = {
                                num: number,
                                type: soal.type,
                                sent: false,
                                answeredAt: serverNow(),
                                jawaban: {
                                  corrects: crts
                                }
                              };
                              setJawaban((prev) => ({ ...(prev || {}), ...jawab }));
                            }} />
                            <SafeHtml html={v.text} />
                          </label>
                        })}
                      </div> : soal.type === 'PGK' ?
                        <div className="flex flex-col gap-1">
                          {soal.options.map(v => {
                            return <label key={v.key} className={`flex gap-2 items-start`}>
                              <input type='checkbox' className='mt-1' disabled={timeUp} checked={jawaban[soal.id]?.jawaban?.corrects?.[v.key] === true} onChange={e => {
                                if (timeUp) return;
                                const checked = Boolean(e.target.checked);
                                setCrts((prev) => ({ ...(prev || {}), [v.key]: checked }));
                                setJawaban((prev) => {
                                  const prevEntry = prev?.[soal.id];
                                  const prevCorrects = prevEntry?.jawaban?.corrects && typeof prevEntry.jawaban.corrects === 'object' ? prevEntry.jawaban.corrects : {};
                                  const nextCorrects = { ...prevCorrects, [v.key]: checked };
                                  return {
                                    ...(prev || {}),
                                    [soal.id]: {
                                      num: number,
                                      type: soal.type,
                                      sent: false,
                                      answeredAt: serverNow(),
                                      jawaban: {
                                        corrects: nextCorrects
                                      }
                                    }
                                  };
                                });
                              }} />
                              <SafeHtml html={v.text} />
                            </label>
                          })}
                        </div> : soal.type === 'BS' ?
                          <div className="w-full max-w-xl overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
                            <table className='w-full border-collapse text-sm'>
                              <thead className='bg-slate-50'>
                                <tr>
                                  <th rowSpan={2} className='p-3 text-left font-semibold text-slate-700'>
                                    {soal.labels?.[0] ?? 'Pernyataan'}
                                  </th>
                                  <th colSpan={2} className='p-3 text-center font-semibold text-slate-700'>
                                    {soal.labels?.[1] ?? 'Benar/Salah'}
                                  </th>
                                </tr>
                                <tr>
                                  <th className='w-24 p-2 text-center font-semibold text-slate-700'>Benar</th>
                                  <th className='w-24 p-2 text-center font-semibold text-slate-700'>Salah</th>
                                </tr>
                              </thead>
                              <tbody>
                                {soal.options.map(v => {
                                  const rowName = `bs-${soal.id}-${v.key}`;
                                  return <tr key={v.key} className='border-t border-slate-200 hover:bg-slate-50'>
                                    <td className='p-3 align-top text-slate-600'>
                                      <SafeHtml html={v.text} />
                                    </td>
                                    <td className='p-2 align-top'>
                                      <div className='flex justify-center'>
                                        <input type='radio' name={rowName} checked={jawaban[soal.id]?.jawaban?.corrects?.[v.key] === true} onChange={e => {
                                          if (timeUp) return;
                                          setJawaban((prev) => {
                                            const prevEntry = prev?.[soal.id];
                                            const prevCorrects = prevEntry?.jawaban?.corrects && typeof prevEntry.jawaban.corrects === 'object' ? prevEntry.jawaban.corrects : {};
                                            return {
                                              ...(prev || {}),
                                              [soal.id]: {
                                                num: number,
                                                type: soal.type,
                                                sent: false,
                                                answeredAt: serverNow(),
                                                jawaban: {
                                                  corrects: {
                                                    ...prevCorrects,
                                                    [v.key]: true
                                                  }
                                                }
                                              }
                                            };
                                          });
                                        }} />
                                      </div>
                                    </td>
                                    <td className='p-2 align-top'>
                                      <div className='flex justify-center'>
                                        <input type='radio' name={rowName} checked={jawaban[soal.id]?.jawaban?.corrects?.[v.key] === false} onChange={e => {
                                          if (timeUp) return;
                                          setJawaban((prev) => {
                                            const prevEntry = prev?.[soal.id];
                                            const prevCorrects = prevEntry?.jawaban?.corrects && typeof prevEntry.jawaban.corrects === 'object' ? prevEntry.jawaban.corrects : {};
                                            return {
                                              ...(prev || {}),
                                              [soal.id]: {
                                                num: number,
                                                type: soal.type,
                                                sent: false,
                                                answeredAt: serverNow(),
                                                jawaban: {
                                                  corrects: {
                                                    ...prevCorrects,
                                                    [v.key]: false
                                                  }
                                                }
                                              }
                                            };
                                          });
                                        }} />
                                      </div>
                                    </td>
                                  </tr>
                                })}
                              </tbody>
                            </table>
                          </div> : soal.type === 'JD' ?
                            <div className='w-full overflow-x-auto'>
                              <table className='w-full border-collapse'>
                                <thead className='text-center bg-emerald-50'>
                                  <tr>
                                    <th className='p-2 border border-r-0 border-gray-400'>{soal.labels[0]}</th>
                                    <th className='p-2 border border-l-0 border-gray-400'>{soal.labels[1]}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr>
                                    <td className='align-top px-2 md:w-6/12 md:pr-10 pr-5 py-4 border border-r-0 border-gray-400'>
                                      <div className='flex flex-col gap-5'>
                                        {soal.options.map(v => {
                                          return <div key={v.key} className="flex justify-center gap-2 items-center">
                                            <SafeHtml className="bg-blue-50 p-2 rounded shadow" html={v.text} />
                                            <span id={`opt-${v.key}`} className={`cursor-pointer ` + (v.key === ready && 'ring-2 rounded-full ring-yellow-300 bg-yellow-200')} onClick={() => {
                                              if (timeUp) return;
                                              const optionKey = v.key;
                                              setCrts((prev) => ({ ...(prev || {}), [optionKey]: null }));
                                              setReady(optionKey);
                                              setJawaban((prev) => {
                                                const prevEntry = prev?.[soal.id];
                                                const prevCorrects = prevEntry?.jawaban?.corrects && typeof prevEntry.jawaban.corrects === 'object' ? prevEntry.jawaban.corrects : {};
                                                const nextCorrects = { ...prevCorrects, [optionKey]: null };
                                                return {
                                                  ...(prev || {}),
                                                  [soal.id]: {
                                                    num: number,
                                                    type: soal.type,
                                                    sent: false,
                                                    answeredAt: serverNow(),
                                                    jawaban: {
                                                      corrects: nextCorrects
                                                    }
                                                  }
                                                };
                                              });
                                            }}>
                                              <TbCircleDot className='w-7 h-7 text-blue-700' />
                                            </span>
                                          </div>
                                        })}
                                      </div>
                                    </td>
                                    <td className='align-top px-2 md:w-6/12 pl-5 md:pl-10 py-4 border border-l-0 border-gray-400'>
                                      <div className='flex flex-col gap-5'>
                                        {soal.relations.map(v => {
                                          return <div key={v.key} className="flex justify-center gap-2 items-center">
                                            <span id={`rel-${v.key}`} className='cursor-pointer' onClick={() => {
                                              if (timeUp) return;
                                              if (ready !== null) {
                                                const leftKey = ready;
                                                const rightKey = v.key;
                                                setCrts((prev) => ({ ...(prev || {}), [leftKey]: rightKey }));
                                                setReady(null);
                                                setJawaban((prev) => {
                                                  const prevEntry = prev?.[soal.id];
                                                  const prevCorrects = prevEntry?.jawaban?.corrects && typeof prevEntry.jawaban.corrects === 'object' ? prevEntry.jawaban.corrects : {};
                                                  const nextCorrects = { ...prevCorrects, [leftKey]: rightKey };
                                                  return {
                                                    ...(prev || {}),
                                                    [soal.id]: {
                                                      num: number,
                                                      type: soal.type,
                                                      sent: false,
                                                      answeredAt: serverNow(),
                                                      jawaban: {
                                                        corrects: nextCorrects
                                                      }
                                                    }
                                                  };
                                                });
                                              }
                                            }}>
                                              <TbCircleDot className='w-7 h-7 text-red-700' />
                                            </span>
                                            <SafeHtml className="flex bg-red-50 p-2 rounded shadow" html={v.text} />
                                          </div>
                                        })}
                                      </div>
                                    </td>
                                  </tr>
                                </tbody>
                              </table>
                              {jawaban[soal.id]?.jawaban?.corrects !== undefined && Object.keys(jawaban[soal.id]?.jawaban?.corrects).map(k => {
                                const relValue = jawaban[soal.id]?.jawaban?.corrects?.[k];
                                if (relValue == null) return null;
                                const startEl = document.getElementById(`opt-${k}`);
                                const endEl = document.getElementById(`rel-${relValue}`);
                                if (!startEl || !endEl) return null;
                                return <Xarrow key={k + lineId} startAnchor='right' endAnchor='left' start={`opt-${k}`} end={`rel-${relValue}`} headShape='arrow1' headSize={3} showTail={true} tailShape='circle' tailSize={2} color={generateColor(`${md5('7' + k)}`)} />
                              })}
                            </div>
                            : null}
              </div>
            </div>

          </Card>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Button className='flex w-full items-center justify-center rounded-xl shadow-sm shadow-slate-900/10' onClick={() => {
                if (number > 0) {
                  setNumber(number - 1);
                } else {
                  setNumber(dataUjian.peserta_tests.length - 1);
                }
              }}><MdArrowBack className='w-5 h-5 mr-2' /> Sebelumnya</Button>
            <Button className='flex w-full items-center justify-center rounded-xl shadow-sm shadow-slate-900/10' onClick={() => {
                if (number < dataUjian.peserta_tests.length - 1) {
                  setNumber(number + 1);
                } else {
                  setNumber(0);
                }
              }}>Berikutnya <MdArrowForward className='w-5 h-5 ml-2' /></Button>

            <Button variant='destructive' className='col-span-2 sm:col-span-1 flex w-full items-center justify-center rounded-xl shadow-sm shadow-slate-900/10' onClick={() => {
              if (isSyncing) {
                notifyError('Sedang mengirim jawaban. Tunggu sebentar.');
                return;
              }
              if (pendingCount > 0) {
                notifyError(`Masih ada ${pendingCount} jawaban belum terkirim. Klik "Kirim Jawaban" terlebih dahulu.`);
                return;
              }
              setOpenDialog(true);
            }}>
              Selesai Ujian <MdDoneAll className='w-5 h-5 ml-2' />
            </Button>
          </div>
        </div>
          </>
        )}
      </AuthPeserta>
    )
  }

  return (
    <AuthPeserta title={'Memuat Ujian...'} error={error}>
      <div className='flex min-h-[50vh] w-full items-center justify-center'>
        <div className='text-center'>
          <div className='mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-slate-50 ring-1 ring-slate-200'>
            <span className='h-6 w-6 animate-spin rounded-full border-[3px] border-slate-700 border-t-transparent' />
          </div>
          <h3 className='mb-1 text-base font-semibold text-slate-900'>{transitionBlocking.text || 'Menyiapkan Ujian...'}</h3>
          <div className='text-xs font-medium text-slate-500'>Tunggu sebentar.</div>
        </div>
      </div>
    </AuthPeserta>
  );
}
