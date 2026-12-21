import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Manages the strict-page leave guard: visibility change detection,
 * popstate blocking, beforeunload beacon, and countdown-to-force-stop.
 */
export default function useLeaveGuard({ strictPage, isLogin, dataUjianId, serverNow, onForceStop, sendForceStopBeacon }: any) {
  const leaveDeadlineRef = useRef(null);
  const leaveIntervalRef = useRef(null);
  const leaveArmedRef = useRef(false);
  const [leaveGuard, setLeaveGuard] = useState({ open: false, secondsLeft: 0, reason: '' });
  const leaveOpenPrevRef = useRef(false);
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

  const clearLeaveGuard = useCallback(() => {
    leaveArmedRef.current = false;
    leaveDeadlineRef.current = null;
    if (leaveIntervalRef.current) {
      clearInterval(leaveIntervalRef.current);
      leaveIntervalRef.current = null;
    }
    setLeaveGuard({ open: false, secondsLeft: 0, reason: '' });
  }, []);

  const startLeaveGuard = useCallback((reason) => {
    if (!strictPage || !isLogin || !dataUjianId) return;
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
          onForceStop();
        }
      }
    }, 250);
  }, [dataUjianId, isLogin, onForceStop, serverNow, strictPage]);

  useEffect(() => {
    if (!strictPage || !isLogin || !dataUjianId) {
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
      if (!strictPage || !isLogin || !dataUjianId) return;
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
  }, [clearLeaveGuard, dataUjianId, isLogin, sendForceStopBeacon, startLeaveGuard, strictPage]);

  return {
    leaveGuard,
    clearLeaveGuard,
    startLeaveGuard
  };
}
