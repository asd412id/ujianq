import { Button } from './ui/button';
import React, { useCallback, useMemo, useState } from 'react'
import { useRecoilState, useRecoilValue } from 'recoil';
import TestConfirmationModal from '../Pages/Ujian/TestConfirmationModal';
import { DataUjian } from '../recoil/atom/DataUjian'
import { Jawaban } from '../recoil/atom/Jawaban';
import { NomorSoal } from '../recoil/atom/nomorSoal';
import { StopUjian } from '../recoil/atom/StopUjian';
import { ServerTimeOffset } from '../recoil/atom/ServerTimeOffset';
import Timer from './Timer';
import { HiOutlineExclamationCircle } from 'react-icons/hi';

export default function SoalNumber() {
  const dataUjian = useRecoilValue(DataUjian);
  const serverTimeOffset = useRecoilValue(ServerTimeOffset);
  const serverNow = useCallback(() => Date.now() + serverTimeOffset, [serverTimeOffset]);
  const [number, setNumber] = useRecoilState(NomorSoal);
  const jawaban = useRecoilValue(Jawaban);
  const [openDialog, setOpenDialog] = useState(false)
  const [, setStopUjian] = useRecoilState(StopUjian);

  const isAnswered = useCallback((test) => {
    if (!test?.id) return false;
    const j = jawaban?.[test.id]?.jawaban;
    if (!j) return false;

    if (test.type === 'IS' || test.type === 'U') {
      return Boolean(String(j?.answer ?? '').trim());
    }

    if (test.type === 'PG') {
      const c = j?.corrects;
      if (!c || typeof c !== 'object') return false;
      return Object.values(c).some((v) => v === true);
    }

    if (test.type === 'PGK') {
      const c = j?.corrects;
      if (!c || typeof c !== 'object') return false;
      return Object.values(c).some((v) => v === true);
    }

    if (test.type === 'BS') {
      const c = j?.corrects;
      if (!c || typeof c !== 'object') return false;
      const keys = Array.isArray(test?.options) ? test.options.map((o) => o?.key).filter(Boolean) : [];
      if (!keys.length) return false;
      return keys.every((k) => c[k] === true || c[k] === false);
    }

    if (test.type === 'JD') {
      const c = j?.corrects;
      if (!c || typeof c !== 'object') return false;
      const keys = Array.isArray(test?.options) ? test.options.map((o) => o?.key).filter(Boolean) : [];
      if (!keys.length) return false;
      return keys.every((k) => c[k] != null);
    }

    return Boolean(j);
  }, [jawaban]);

  const endMs = useMemo(() => {
    if (!dataUjian?.start || !dataUjian?.jadwal?.duration) return null;
    const startMs = new Date(dataUjian.start).getTime();
    const durationMs = Number(dataUjian.jadwal.duration) * 60 * 1000;
    return startMs + durationMs;
  }, [dataUjian?.jadwal?.duration, dataUjian?.start]);

  const totalSoal = dataUjian?.peserta_tests?.length ?? 0;
  const answeredCount = useMemo(() => {
    if (!Array.isArray(dataUjian?.peserta_tests)) return 0;
    return dataUjian.peserta_tests.reduce((acc, t) => {
      return acc + (isAnswered(t) ? 1 : 0);
    }, 0);
  }, [dataUjian?.peserta_tests, isAnswered]);
  const unansweredNumbers = useMemo(() => {
    if (!Array.isArray(dataUjian?.peserta_tests)) return [];
    return dataUjian.peserta_tests
      .map((t, i) => ({ idx: i, answered: isAnswered(t) }))
      .filter((x) => !x.answered)
      .map((x) => x.idx + 1);
  }, [dataUjian?.peserta_tests, isAnswered]);

  const unansweredNumbersText = useMemo(() => {
    return unansweredNumbers.join(', ');
  }, [unansweredNumbers]);

  return (
    <>
      <TestConfirmationModal
        open={openDialog}
        onClose={() => setOpenDialog(false)}
        onSubmit={() => {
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
        {unansweredNumbers.length > 0 ? (
          <p className='mt-2 mb-4 text-center text-sm text-slate-600'>Kamu belum menjawab semua soal. Soal yang tidak dijawab akan mendapat <span className='font-bold text-rose-600'>nilai 0</span>.</p>
        ) : (
          <p className='mt-2 mb-6 text-center text-sm text-slate-600'>Pastikan jawaban kamu sudah sesuai. Ujian akan diakhiri setelah kamu konfirmasi.</p>
        )}
        {unansweredNumbers.length > 0 && (
          <div className='mb-4 rounded-lg bg-amber-50 p-3 text-left text-sm text-amber-800 ring-1 ring-amber-200'>
            <div className='font-semibold'><span className='text-amber-900'>{unansweredNumbers.length}</span> dari <span className='text-amber-900'>{totalSoal}</span> soal belum dijawab:</div>
            <div className='mt-1 break-words text-xs font-bold text-amber-900'>
              Nomor {unansweredNumbersText}
            </div>
          </div>
        )}
      </TestConfirmationModal>
      <div className="flex flex-col gap-4">
        <div className='rounded-xl border border-slate-200 bg-white/70 p-3 shadow-sm shadow-slate-900/5'>
          <div className='text-center'>
            <div className='text-xs font-semibold text-slate-500'>UJIAN</div>
            <h3 className='mt-1 text-base font-bold leading-tight text-slate-900'>{dataUjian?.jadwal?.name}</h3>
            {endMs && (
              <div className='mt-3 inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700'>
                <span className='h-2 w-2 rounded-full bg-emerald-500' />
                <Timer endMs={endMs} onComplete={() => setStopUjian(true)} now={serverNow} />
              </div>
            )}
          </div>

          <div className='mt-3 grid grid-cols-2 gap-2'>
            <div className='rounded-lg bg-slate-50 p-2 text-center ring-1 ring-slate-200'>
              <div className='text-[11px] font-semibold text-slate-500'>Progress</div>
              <div className='text-sm font-bold text-slate-900'>{number + 1}/{totalSoal}</div>
            </div>
            <div className='rounded-lg bg-slate-50 p-2 text-center ring-1 ring-slate-200'>
              <div className='text-[11px] font-semibold text-slate-500'>Terjawab</div>
              <div className='text-sm font-bold text-emerald-700'>{answeredCount}/{totalSoal}</div>
            </div>
          </div>
        </div>

        <div className='rounded-xl border border-slate-200 bg-white/70 p-3 shadow-sm shadow-slate-900/5'>
          <div className='text-center text-sm font-bold text-slate-900'>Nomor Soal</div>
          <div className='mt-3 grid grid-cols-4 gap-2'>
            {Array.isArray(dataUjian?.peserta_tests) && dataUjian.peserta_tests.map((v, i) => {
              const answered = isAnswered(v);
              const isActive = number === i;
              const baseClass = 'flex h-10 items-center justify-center rounded-lg text-sm font-bold ring-1 transition focus:outline-none focus:ring-2 focus:ring-sky-200';
              const stateClass = isActive
                ? 'bg-sky-700 text-white ring-sky-200'
                : (answered
                  ? 'bg-emerald-700 text-white ring-emerald-200'
                  : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50');
              return (
                <button
                  key={v.id ?? i}
                  type='button'
                  className={`${baseClass} ${stateClass}`}
                  onClick={() => {
                    setNumber(i);
                  }}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <Button variant='destructive' className="mt-4 w-full rounded-xl shadow-sm shadow-slate-900/10" onClick={() => setOpenDialog(true)}>
            Selesai Ujian
          </Button>
        </div>
      </div>
    </>
  )
}
