import axios from 'axios';
import { Button, Card, Checkbox, Modal, Radio, Textarea, TextInput } from 'flowbite-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRecoilState } from 'recoil'
import AuthPeserta from '../../layouts/AuthPeserta'
import { useNavigate } from 'react-router-dom';
import { DataUjian } from '../../recoil/atom/DataUjian';
import { ServerTimeOffset } from '../../recoil/atom/ServerTimeOffset';
import { NomorSoal } from '../../recoil/atom/nomorSoal';
import { Jawaban } from '../../recoil/atom/Jawaban';
import { TbCircleDot } from 'react-icons/tb';
import Xarrow, { useXarrow } from 'react-xarrows';
import md5 from 'md5';
import { generateColor } from '../../utils/Helpers';
import { MdArrowBack, MdArrowForward, MdDoneAll } from 'react-icons/md';
import { StopUjian } from '../../recoil/atom/StopUjian';
import TestConfirmationModal from './TestConfirmationModal';
import SafeHtml from '../../components/SafeHtml';
import { HiOutlineExclamationCircle } from 'react-icons/hi';
import { MonitoringInterval } from '../../recoil/atom/MonitoringInterval';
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
  const [dataUjian, setDataUjian] = useRecoilState(DataUjian);
  const [number, setNumber] = useRecoilState(NomorSoal);
  const [soal, setSoal] = useState({});
  const [jawaban, setJawaban] = useRecoilState(Jawaban);
  const [crts, setCrts] = useState({});
  const navigate = useNavigate();
  const [stopUjian, setStopUjian] = useRecoilState(StopUjian);
  const [serverTimeOffset, setServerTimeOffset] = useRecoilState(ServerTimeOffset);
  const serverNow = useCallback(() => Date.now() + serverTimeOffset, [serverTimeOffset]);
  const [, setTm] = useRecoilState(MonitoringInterval);
  const [ready, setReady] = useState(null);
  const [openDialog, setOpenDialog] = useState(false);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isBackendReachable, setIsBackendReachable] = useState(true);
  const [uiOnline, setUiOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [uiBackendReachable, setUiBackendReachable] = useState(true);
  const [assetPrefetch, setAssetPrefetch] = useState({ visible: false, requestId: null, status: null, total: 0, done: 0 });
  const [assetPrefetchBlocking, setAssetPrefetchBlocking] = useState(false);
  const [storageWarning, setStorageWarning] = useState(null);
  const [transitionBlocking, setTransitionBlocking] = useState({ visible: false, text: '' });
  const assetPrefetchTimeoutRef = useRef(null);
  const assetPrefetchHideRef = useRef(null);
  const uiOnlineTimerRef = useRef(null);
  const uiBackendTimerRef = useRef(null);
  const [timeUp, setTimeUp] = useState(false);
  const [timeUpDialog, setTimeUpDialog] = useState(false);
  const timeUpFinalizeTimerRef = useRef(null);
  const timeUpRetryCountRef = useRef(0);
  const updateXarrow = useXarrow();
  const updateXarrowRef = useRef(updateXarrow);
  const xarrowIntervalRef = useRef(null);
  const pollingInFlightRef = useRef(false);
  const pollUjianStatusRef = useRef(null);
  const syncInFlightRef = useRef(false);
  const syncRetryTimeoutRef = useRef(null);
  const updateAnswerRef = useRef(null);
  const autoSyncTimeoutRef = useRef(null);
  const isFinalizingRef = useRef(false);
  const [pendingFinish, setPendingFinish] = useState(false);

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
      const urls = new Set();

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

      const requestId = `${ujian?.id || 'ujian'}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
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

      navigator.serviceWorker.ready
        .then((reg) => {
          reg?.active?.postMessage({ type: 'CACHE_URLS', urls: list, requestId });
        })
        .catch(() => {
        });
    } catch (e) {
    }
  }, [extractImageUrlsFromHtml]);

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

  const playLeaveWarningSound = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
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
      osc.onended = () => {
        try {
          ctx.close?.();
        } catch (e) {
        }
      };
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

  useEffect(() => {
    setJawaban({});
    setNumber(0);
    setStopUjian(false);
  }, [setJawaban, setNumber, setStopUjian]);

  const getUjian = useCallback(async () => {
    try {
      setReady(null);
      setJawaban({});
      setTransitionBlocking({ visible: true, text: 'Memuat Ujian...' });
      const res = await axios.get('/ujian');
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
          if (cachedProgress && Number.isInteger(cachedProgress.number)) {
            nextNumber = cachedProgress.number;
          }
        } catch (e) {
        }
        const maxIdx = Math.max(0, (payload?.peserta_tests?.length ?? 0) - 1);
        setNumber(Math.min(Math.max(0, nextNumber), maxIdx));
        setTransitionBlocking({ visible: false, text: '' });
        setIsLogin(true);

        // Server says exam is expired — trigger timeUp so client flushes answers then closes
        if (payload.expired) {
          setTimeUp(true);
          setTimeUpDialog(true);
        }
      } else {
        setTransitionBlocking({ visible: false, text: '' });
        setError('Gagal memuat data ujian. Respon server tidak valid.');
        setTimeout(() => {
          setError(null);
        }, 3000);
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
      setTransitionBlocking({ visible: false, text: '' });
      if (!error?.response) {
        setIsBackendReachable(false);
        const ok = await hydrateFromOfflineCache();
        if (ok) {
          setTransitionBlocking({ visible: false, text: '' });
          setError('Kamu sedang offline. Ujian dibuka dari cache.');
          setTimeout(() => {
            setError(null);
          }, 3000);
          return;
        }
      }
      setError(error?.response?.data?.message || 'Gagal mengambil data ujian');
      setTimeout(() => {
        setError(null);
      }, 3000);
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
  }, [cacheExamSnapshot, hydrateFromOfflineCache, navigate, prefetchExamImages, setDataUjian, setJawaban, setNumber, setServerTimeOffset, setStopUjian, setTm]);

  const pollUjianStatus = useCallback(async () => {
    if (!isLogin || !dataUjian?.id) return;
    if (pollingInFlightRef.current) return;
    pollingInFlightRef.current = true;
    let continuePolling = true;
    try {
      const res = await axios.get('/ujian');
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
      if (!err?.response) {
        setIsBackendReachable(false);
      }
      if (err?.response?.status === 401) {
        continuePolling = false;
        window.location.reload();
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
      if (continuePolling) {
        setTm((prev) => {
          if (prev) clearTimeout(prev);
          return setTimeout(() => {
            pollUjianStatusRef.current?.();
          }, 10000);
        });
      }
    }
  }, [clearLocalCache, dataUjian?.id, isLogin, navigate, setDataUjian, setJawaban, setNumber, setStopUjian, setTm, timeUp]);

  useEffect(() => {
    pollUjianStatusRef.current = pollUjianStatus;
  }, [pollUjianStatus]);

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
      const body = new Blob([JSON.stringify({})], { type: 'application/json' });
      if (navigator?.sendBeacon) {
        navigator.sendBeacon(url, body);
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
    try {
      await axios.post(`/ujian/${id}/force-stop`);
    } catch (e) {
      try {
        await axios.patch(`/ujian/${id}`);
      } catch (e2) {
      }
    } finally {
      clearLocalCache(id);
      setIsLogin(false);
      setDataUjian(null);
      setJawaban({});
      setNumber(0);
      setStopUjian(false);
      navigate('/ujian');
    }
  }, [clearLeaveGuard, clearLocalCache, dataUjian?.id, navigate, setDataUjian, setJawaban, setNumber, setStopUjian]);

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
    return Object.values(jawaban || {}).filter(v => v?.sent === false).length;
  }, [jawaban]);

  const timeUpReasonText = useMemo(() => {
    if (!uiOnline) return 'Kamu sedang offline. Jawaban tersimpan di perangkat dan akan dikirim saat online.';
    if (!uiBackendReachable) return 'Tidak dapat terhubung ke server. Jawaban tersimpan di perangkat dan akan dicoba dikirim lagi.';
    if (pendingCount > 0) return `Masih ada ${pendingCount} jawaban belum terkirim. Sedang mencoba mengirim...`;
    return 'Sedang menyelesaikan ujian...';
  }, [pendingCount, uiBackendReachable, uiOnline]);

  const uiStatusText = useMemo(() => {
    if (!uiOnline) return 'Offline';
    if (!uiBackendReachable) return isSyncing ? 'Mencoba mengirim...' : 'Offline';
    return isSyncing ? 'Online • Mengirim...' : 'Online';
  }, [isSyncing, uiBackendReachable, uiOnline]);

  const assetPrefetchProgress = useMemo(() => {
    const total = Number(assetPrefetch?.total) || 0;
    const doneRaw = Number(assetPrefetch?.done) || 0;
    const done = Math.min(Math.max(0, doneRaw), total);
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    return { total, done, pct };
  }, [assetPrefetch?.done, assetPrefetch?.total]);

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

  const updateAnswer = useCallback(async () => {
    if (!dataUjian?.id) return;
    if (!isOnline) return;
    if (syncInFlightRef.current) return;
    if (!jawaban || Object.keys(jawaban).length === 0) return;

    let filter = Object.entries(jawaban).filter(([i, v]) => v?.sent === false);
    filter = Object.fromEntries(filter);
    if (Object.keys(filter).length === 0) return;

    syncInFlightRef.current = true;
    setIsSyncing(true);
    try {
      await axios.put('/ujian/' + dataUjian.id, filter);
      setIsBackendReachable(true);
      setJawaban((prev) => {
        const next = { ...(prev || {}) };
        Object.keys(filter).forEach((k) => {
          const current = prev?.[k];
          const sentPayload = filter?.[k];
          if (!current || !sentPayload) return;

          if (isSameAnswerEntry(current, sentPayload)) {
            next[k] = { ...current, sent: true };
          }
        });
        return next;
      });
    } catch (error) {
      const status = error?.response?.status;
      if (!error?.response || (typeof status === 'number' && status >= 500)) {
        setIsBackendReachable(false);
      }
      if (status === 401) {
        window.location.reload();
        return;
      }
      if (status === 406) {
        // Exam was closed (possibly by cron) — try late-submit endpoint
        try {
          await axios.post('/ujian/' + dataUjian.id + '/late-submit', filter);
          setIsBackendReachable(true);
          setJawaban((prev) => {
            const next = { ...(prev || {}) };
            Object.keys(filter).forEach((k) => {
              const current = prev?.[k];
              const sentPayload = filter?.[k];
              if (!current || !sentPayload) return;
              if (isSameAnswerEntry(current, sentPayload)) {
                next[k] = { ...current, sent: true };
              }
            });
            return next;
          });
          return;
        } catch (lateErr) {
          // Late-submit also failed — give up
          clearLocalCache(dataUjian?.id);
          navigate('/ujian');
          return;
        }
      }

      if (!syncRetryTimeoutRef.current) {
        syncRetryTimeoutRef.current = setTimeout(() => {
          syncRetryTimeoutRef.current = null;
          updateAnswerRef.current?.();
        }, 3000);
      }
    } finally {
      syncInFlightRef.current = false;
      setIsSyncing(false);
    }
  }, [clearLocalCache, dataUjian?.id, isOnline, isSameAnswerEntry, jawaban, navigate, setJawaban]);

  useEffect(() => {
    updateAnswerRef.current = updateAnswer;
  }, [updateAnswer]);

  useEffect(() => {
    if (!dataUjian?.id) return;
    if (ready === null) return;
    if (!jawaban || Object.keys(jawaban).length === 0) return;
    saveJawaban(String(dataUjian.id), jawaban).catch(() => {});
  }, [jawaban, dataUjian?.id, ready]);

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
    return () => {
      if (assetPrefetchTimeoutRef.current) {
        clearTimeout(assetPrefetchTimeoutRef.current);
        assetPrefetchTimeoutRef.current = null;
      }
      if (assetPrefetchHideRef.current) {
        clearTimeout(assetPrefetchHideRef.current);
        assetPrefetchHideRef.current = null;
      }
      if (syncRetryTimeoutRef.current) {
        clearTimeout(syncRetryTimeoutRef.current);
        syncRetryTimeoutRef.current = null;
      }
      if (autoSyncTimeoutRef.current) {
        clearTimeout(autoSyncTimeoutRef.current);
        autoSyncTimeoutRef.current = null;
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
      setError('Sedang offline. Jawaban kamu tersimpan di perangkat dan akan dikirim saat online.');
      setTimeout(() => {
        setError(null);
      }, 3000);
      return;
    }
    if (isSyncing) {
      setError('Sedang mengirim jawaban. Tunggu sebentar.');
      setTimeout(() => {
        setError(null);
      }, 3000);
      return;
    }
    updateAnswerRef.current?.();
  }, [isOnline, isSyncing]);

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
      setStopUjian(false);
      setTimeUp(false);
      setTimeUpDialog(false);
      navigate('/ujian');
      return true;
    } catch (err) {
      const status = err?.response?.status;
      if (status === 406) {
        // Exam already closed by cron — flush remaining answers via late-submit
        try {
          const unsent = Object.fromEntries(
            Object.entries(jawaban || {}).filter(([, v]) => v?.sent === false)
          );
          if (Object.keys(unsent).length > 0) {
            await axios.post('/ujian/' + id + '/late-submit', unsent);
          }
        } catch (_lateErr) {
          // Best-effort — answers may be lost if window expired
        }
        clearLocalCache(id);
        clearPendingFinish(String(id)).catch(() => {});
        setPendingFinish(false);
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
  }, [clearLocalCache, dataUjian?.id, isBackendReachable, isOnline, jawaban, navigate, pendingCount, setStopUjian]);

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
        setTimeout(() => {
          updateAnswerRef.current?.();
        }, 3000);
      }
    };
    doFinalize();
  }, [pendingFinish, isOnline, isBackendReachable, dataUjian?.id, pendingCount, finalizeUjian]);

  useEffect(() => {
    initOfflineStorage().finally(() => {
      getUjian();
    });
  }, [getUjian]);

  useEffect(() => {
    if (isLogin && dataUjian?.id) {
      pollUjianStatus();
    }
    return () => {
      setTm((prev) => {
        if (prev) clearTimeout(prev);
        return null;
      });
    };
  }, [dataUjian?.id, isLogin, pollUjianStatus, setTm]);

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
    }, 100);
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
            await updateAnswer();
          }
          await axios.patch('/ujian/' + dataUjian.id);
          setIsBackendReachable(true);
          clearLocalCache(dataUjian.id);
          clearPendingFinish(String(dataUjian.id)).catch(() => {});
          setPendingFinish(false);
          setStopUjian(false);
          setTransitionBlocking({ visible: false, text: '' });
          navigate('/ujian');
        } catch (err) {
          const errStatus = err?.response?.status;
          if (!err?.response) {
            setIsBackendReachable(false);
            savePendingFinish(String(dataUjian?.id)).catch(() => {});
            setPendingFinish(true);
            setError('Gagal menghentikan ujian (offline). Akan dicoba otomatis saat online.');
          } else if (errStatus === 406) {
            // Exam already closed (cron) — flush remaining answers via late-submit
            try {
              const unsent = Object.fromEntries(
                Object.entries(jawaban || {}).filter(([, v]) => v?.sent === false)
              );
              if (Object.keys(unsent).length > 0) {
                await axios.post('/ujian/' + dataUjian.id + '/late-submit', unsent);
              }
              clearLocalCache(dataUjian.id);
              clearPendingFinish(String(dataUjian.id)).catch(() => {});
              setPendingFinish(false);
              setStopUjian(false);
              setTransitionBlocking({ visible: false, text: '' });
              navigate('/ujian');
              return;
            } catch (lateErr) {
              // Late-submit failed too — still navigate away
              clearLocalCache(dataUjian?.id);
              navigate('/ujian');
              return;
            }
          } else {
            setError('Gagal menghentikan ujian: ' + (err?.response?.data?.message || ''));
          }
          setStopUjian(false);
          setTransitionBlocking({ visible: false, text: '' });
        }
      };
      doStop();
    }
  }, [clearLocalCache, dataUjian?.id, endMs, isBackendReachable, isOnline, jawaban, navigate, pendingCount, serverNow, setStopUjian, stopUjian, updateAnswer]);

  if (isLogin) {
    return (
      <AuthPeserta title={'Mengerjakan Soal: ' + (dataUjian ? dataUjian?.jadwal?.name : '...')} error={error}>

        <Modal
          show={transitionBlocking.visible}
          size='md'
          popup={true}
          onClose={() => {
          }}
        >
          <Modal.Header />
          <Modal.Body>
            <div className='text-center'>
              <div className='mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-slate-50 ring-1 ring-slate-200'>
                <span className='h-6 w-6 animate-spin rounded-full border-[3px] border-slate-700 border-t-transparent' />
              </div>
              <h3 className='mb-2 text-lg font-semibold text-slate-900'>{transitionBlocking.text || 'Memproses...'}</h3>
              <div className='mt-2 text-xs font-medium text-slate-500'>
                Tunggu sebentar.
              </div>
            </div>
          </Modal.Body>
        </Modal>

        <Modal
          show={assetPrefetchBlocking}
          size='md'
          popup={true}
          onClose={() => {
          }}
        >
          <Modal.Header />
          <Modal.Body>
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
          </Modal.Body>
        </Modal>

        {!assetPrefetchBlocking && (
          <>
            <Modal
              show={timeUpDialog}
              size='md'
              popup={true}
              onClose={() => {
                setTimeUpDialog(true);
              }}
            >
              <Modal.Header />
              <Modal.Body>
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
                      color='gray'
                      onClick={() => {
                        manualSync();
                      }}
                      disabled={!isOnline || pendingCount === 0 || isSyncing}
                    >
                      Kirim Jawaban
                    </Button>
                    <Button
                      color='success'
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
              </Modal.Body>
            </Modal>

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
              <p className='mt-2 mb-6 text-center text-sm text-slate-600'>Pastikan jawaban kamu sudah sesuai. Ujian akan diakhiri setelah kamu konfirmasi.</p>
              {unansweredNumbers.length > 0 && (
                <div className='mb-4 rounded-lg bg-amber-50 p-3 text-left text-xs font-semibold text-amber-800 ring-1 ring-amber-200'>
                  Masih ada {unansweredNumbers.length} soal belum dijawab. Cek kembali nomor:
                  <div className='mt-1 break-words font-bold text-amber-900'>
                    {unansweredNumbersText}
                  </div>
                </div>
              )}
            </TestConfirmationModal>

            <Modal
              show={leaveGuard.open}
              size='md'
              popup={true}
              onClose={() => {
                setLeaveGuard((p) => ({ ...p, open: false }));
              }}
            >
              <Modal.Header />
              <Modal.Body>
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
                      color='gray'
                      onClick={() => {
                        clearLeaveGuard();
                      }}
                    >
                      Tetap di Halaman
                    </Button>
                    <Button
                      color='failure'
                      onClick={() => {
                        forceStopNow();
                      }}
                    >
                      Keluar & Akhiri
                    </Button>
                  </div>
                </div>
              </Modal.Body>
            </Modal>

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
                        {uiStatusText}{pendingCount > 0 ? ` • Pending ${pendingCount}` : ''}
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
                        color='gray'
                        className='shrink-0 !h-7 !py-0.5 !px-2 !text-[11px]'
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
            <div className="flex flex-col items-start">
              <div className='inline-flex items-center gap-2 rounded-full bg-sky-50 px-3 py-1 text-xs font-bold italic text-sky-700 ring-1 ring-sky-200'>
                #SOAL {number + 1}
              </div>
              <div className="mt-4 w-full flex flex-col gap-5">
                <SafeHtml html={soal.text} />
                {soal.type === 'IS' ?
                  <TextInput key={soal.id} disabled={timeUp} placeholder='Masukkan jawaban disini' value={jawaban?.[soal.id]?.jawaban?.answer ?? ''} onChange={(e) => {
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
                            <Radio name='jawaban' className='mt-1' disabled={timeUp} checked={jawaban[soal.id]?.jawaban?.corrects?.[v.key] === true} onChange={e => {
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
                              <Checkbox className='mt-1' disabled={timeUp} checked={jawaban[soal.id]?.jawaban?.corrects?.[v.key] === true} onChange={e => {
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
                                        <Radio name={rowName} checked={jawaban[soal.id]?.jawaban?.corrects?.[v.key] === true} onChange={e => {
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
                                        <Radio name={rowName} checked={jawaban[soal.id]?.jawaban?.corrects?.[v.key] === false} onChange={e => {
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
                                return jawaban[soal.id]?.jawaban?.corrects?.[k] != null && <Xarrow key={k + lineId} startAnchor='right' endAnchor='left' start={`opt-${k}`} end={`rel-${jawaban[soal.id]?.jawaban?.corrects?.[k]}`} headShape='arrow1' headSize={3} showTail={true} tailShape='circle' tailSize={2} color={generateColor(`${md5('7' + k)}`)} />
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

            <Button color={'failure'} className='col-span-2 sm:col-span-1 flex w-full items-center justify-center rounded-xl shadow-sm shadow-slate-900/10' onClick={() => {
              if (!isOnline) {
                setError('Sedang offline. Pastikan online sebelum menyelesaikan ujian.');
                setTimeout(() => setError(null), 3000);
                return;
              }
              if (!isBackendReachable) {
                setError('Tidak dapat terhubung ke server. Coba lagi setelah jaringan/server membaik.');
                setTimeout(() => setError(null), 3000);
                return;
              }
              if (isSyncing) {
                setError('Sedang mengirim jawaban. Tunggu sebentar.');
                setTimeout(() => setError(null), 3000);
                return;
              }
              if (pendingCount > 0) {
                setError(`Masih ada ${pendingCount} jawaban belum terkirim. Klik "Kirim Jawaban" terlebih dahulu.`);
                setTimeout(() => setError(null), 3000);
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
