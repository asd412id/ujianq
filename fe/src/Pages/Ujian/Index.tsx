import axios from 'axios';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AuthPeserta from '../../layouts/AuthPeserta'
import { useAppStore } from '../../store/appStore'
import dateFormat from 'dateformat';
import TestConfirmationModal from './TestConfirmationModal';
import { useNavigate } from 'react-router-dom';
import InfiniteScroll from 'react-infinite-scroll-component';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Card } from '../../components/ui/card';
import { Loader2 } from 'lucide-react';
import { apiErrorMessage } from '../../lib/apiError';
import { clearSession } from '../../lib/session';

export default function Index() {
  const userData = useAppStore((state) => state.userData);
  const [error, setError] = useState(null);
  const [openDialog, setOpenDialog] = useState(false);
  const [jadwal, setJadwal] = useState<any>({});
  const [dataLogin, setDataLogin] = useState(null);
  const riwayatTimerRef = useRef(null);
  const riwayatStopRef = useRef(false);
  const mountedRef = useRef(true);
  const [initialRiwayatLoading, setInitialRiwayatLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [ujians, setUjians] = useState({
    loading: false,
    datas: [],
    loaded: false
  });
  const [isLogin, setIsLogin] = useState(true);
  const setDataUjian = useAppStore((state) => state.setDataUjian);
  const setTm = useAppStore((state) => state.setMonitoringInterval);
  const navigate = useNavigate();

  const initials = useMemo(() => {
    const name = String(userData?.name || '').trim();
    if (!name) return 'P';
    const parts = name.split(' ').filter(Boolean).slice(0, 2);
    return parts.map((p) => p[0]).join('').toUpperCase();
  }, [userData?.name]);

  const getUjian = useCallback(async () => {
    try {
      setUjians((p) => (p.loaded ? p : { ...p, loading: true }));
      const res = await axios.get('/ujian');
      if (!mountedRef.current) return;
      const payload = res?.data;
      const isListResponse = payload && typeof payload === 'object' && Array.isArray(payload?.datas);
      const isActiveExamResponse = payload && typeof payload === 'object' && !Array.isArray(payload) && payload?.jadwal && Array.isArray(payload?.peserta_tests);

      if (isListResponse) {
        setUjians({ loading: false, datas: [...res.data.datas], loaded: true });
        setIsLogin(false);
        setDataUjian(null);
        setTm((prev) => {
          if (prev) clearTimeout(prev);
          return setTimeout(() => getUjian(), 10000);
        });
      } else if (isActiveExamResponse) {
        setTm((prev) => {
          if (prev) clearTimeout(prev);
          return null;
        });
        navigate('/ujian/tes', { replace: true });
      } else {
        setTm((prev) => {
          if (prev) clearTimeout(prev);
          return null;
        });
        setUjians((p) => ({ ...p, loading: false, loaded: true }));
        setIsLogin(false);
        setDataUjian(null);
        setError('Gagal memuat data ujian. Silakan coba lagi.');
        setTimeout(() => {
          setError(null);
        }, 3000);
      }
    } catch (error) {
      if (!mountedRef.current) return;
      const status = error?.response?.status;
      if (status === 401) {
        clearSession();
        return;
      }

      setUjians((p) => ({ ...p, loading: false, loaded: true }));
      if (!error?.response) {
        setError('Kamu sedang offline. Sambungkan internet untuk memuat data ujian.');
        setTm((prev) => {
          if (prev) clearTimeout(prev);
          return setTimeout(() => getUjian(), 10000);
        });
      } else {
        setError(apiErrorMessage(error, 'Gagal mengambil data ujian'));
      }
      setTimeout(() => {
        setError(null);
      }, 3000);
    }
  }, [navigate, setDataUjian, setTm]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      setTm((prev) => {
        if (prev) clearTimeout(prev);
        return null;
      });
    };
  }, [setTm]);

  const getLogin = useCallback(async () => {
    try {
      const res = await axios.get(`/ujian/selesai?page=${page}&size=20`);
      const newDatas = res.data;
      const incoming = Array.isArray(newDatas?.datas) ? newDatas.datas : [];
      setDataLogin((prev) => {
        const prevItems = Array.isArray(prev?.datas) ? prev.datas : [];
        const merged = page > 0 ? [...prevItems, ...incoming] : [...incoming];
        const map = new Map();
        merged.forEach((it) => {
          if (it && it.id != null) map.set(String(it.id), it);
        });
        return { ...newDatas, datas: Array.from(map.values()) };
      });
      if (page === 0) setInitialRiwayatLoading(false);
    } catch (err) {
      if (err?.response?.status === 401) {
        clearSession();
        return;
      }
      setError('Tidak dapat memuat hasil ujian');
      if (page === 0) setInitialRiwayatLoading(false);
    }

  }, [page]);

  const refreshRiwayat = useCallback(async () => {
    try {
      const res = await axios.get(`/ujian/selesai?page=0&size=20`);
      const newDatas = res.data;
      const incoming = Array.isArray(newDatas?.datas) ? newDatas.datas : [];
      setDataLogin((prev) => {
        const prevItems = Array.isArray(prev?.datas) ? prev.datas : [];
        const merged = [...incoming, ...prevItems];
        const map = new Map();
        merged.forEach((it) => {
          if (it && it.id != null) map.set(String(it.id), it);
        });
        return { ...(prev || {}), ...newDatas, datas: Array.from(map.values()) };
      });
    } catch (err) {
      if (err?.response?.status === 401) {
        clearSession();
      }
    }
  }, []);

  useEffect(() => {
    getUjian();
  }, [getUjian]);

  useEffect(() => {
    getLogin();
  }, [getLogin]);

  useEffect(() => {
    riwayatStopRef.current = false;

    if (riwayatTimerRef.current) {
      clearTimeout(riwayatTimerRef.current);
      riwayatTimerRef.current = null;
    }

    if (!isLogin && ujians.datas.length === 0 && !initialRiwayatLoading) {
      const tick = async () => {
        await refreshRiwayat();
        if (riwayatStopRef.current) return;
        riwayatTimerRef.current = setTimeout(tick, 10000);
      };

      riwayatTimerRef.current = setTimeout(tick, 10000);
    }

    return () => {
      riwayatStopRef.current = true;
      if (riwayatTimerRef.current) {
        clearTimeout(riwayatTimerRef.current);
        riwayatTimerRef.current = null;
      }
    };
  }, [initialRiwayatLoading, isLogin, refreshRiwayat, ujians.datas.length]);

  const fetchMore = () => {
    setPage((p) => p + 1);
  };

  if (!isLogin) {
    return (
      <AuthPeserta title={'Data Peserta Ujian'} error={error}>
        <TestConfirmationModal
          open={openDialog}
          onClose={() => setOpenDialog(false)}
          jid={jadwal.id}
          onError={(e) => {
            setError(e);
            setTimeout(() => {
              setError(null);
            }, 3000);
          }}
          onSubmit={() => {
            navigate('/ujian/tes');
          }}
        >
          <h5 className="text-lg font-semibold text-center" style={{ lineHeight: '1em' }}>{jadwal.name}</h5>
          <p className='text-center' style={{ lineHeight: '1em' }}>{jadwal.desc}</p>
          <p className="text-center font-semibold my-4" style={{ lineHeight: '1.2em' }}>{`Timer ${jadwal.duration} menit akan mulai berjalan! Yakin ingin memulai ujian?`}</p>
          {jadwal?.strict_page && (
            <div className='rounded-lg bg-rose-50 p-3 text-center text-xs font-semibold text-rose-700'>
              Mode Kunci Halaman aktif. Jangan keluar dari halaman ujian selama ujian berlangsung.
            </div>
          )}
        </TestConfirmationModal>

        <div className='flex flex-col gap-4'>
          <div className='rounded-2xl border border-slate-200/70 bg-white/70 p-4 shadow-sm shadow-slate-900/5 backdrop-blur'>
            <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'>
              <div className='flex min-w-0 items-start gap-3'>
                <div className='flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-100 to-emerald-100 text-lg font-extrabold text-sky-700 ring-1 ring-slate-200'>
                  {initials}
                </div>
                <div className='min-w-0'>
                  <div className='text-sm font-semibold text-emerald-700'>Selamat datang</div>
                  <div className='mt-0.5 truncate text-2xl font-bold tracking-tight text-slate-900'>{userData.name}</div>
                  <div className='mt-1 text-xs font-medium text-slate-500'>Periksa data peserta dan pilih ujian yang tersedia.</div>
                </div>
              </div>
              <div className='flex flex-wrap items-center gap-2 sm:justify-end'>
                <span className='inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200'>Nomor Peserta: {userData.username}</span>
                <span className='inline-flex items-center rounded-full bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200'>Ruang: {userData.ruang ?? '-'}</span>
                <span className='inline-flex items-center rounded-full bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200'>JK: {userData.jk === 'L' ? 'Laki-Laki' : 'Perempuan'}</span>
              </div>
            </div>
          </div>

          <div className='grid grid-cols-1 gap-4 lg:grid-cols-12'>
            <div className='lg:col-span-5'>
              <div className='rounded-2xl border border-slate-200/70 bg-white/70 p-4 shadow-sm shadow-slate-900/5 backdrop-blur'>
                <div className='flex items-start justify-between gap-3'>
                  <div>
                    <div className='text-sm font-semibold text-sky-700'>Ujian tersedia</div>
                    <div className='mt-0.5 text-xs font-medium text-slate-500'>Klik ujian untuk konfirmasi dan mulai.</div>
                  </div>
                  <span className='rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700 ring-1 ring-sky-200'>
                    {ujians.loading ? 'Memuat…' : `${ujians.datas.length} ujian`}
                  </span>
                </div>

                <div className='relative mt-4 flex flex-col gap-2'>
                  {ujians.loading ? (
                    <div className='flex items-center justify-center rounded-xl border border-slate-200 bg-white/60 py-10'>
                      <Loader2 className='h-8 w-8 animate-spin text-emerald-600' />
                    </div>
                  ) : ujians.datas.length ? (
                    <div className='grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1'>
                      {ujians.datas.map((v, i) => {
                        return (
                          <Card
                            key={v.id}
                            className='cursor-pointer rounded-xl border border-slate-200 bg-sky-50/80 text-sky-700 shadow-sm shadow-slate-900/5 transition-all duration-200 hover:bg-sky-100'
                            onClick={() => {
                              setJadwal(v);
                              setOpenDialog(true);
                            }}
                          >
                            <div className='flex flex-col gap-2 p-4'>
                              <div className='min-w-0'>
                                <div className='text-xs font-semibold italic text-sky-800'>
                                  {v.jadwal_kategory.name + (v.jadwal_kategory.desc ? ' (' + v.jadwal_kategory.desc + ')' : '')}
                                </div>
                                <h5 className='mt-0.5 break-words text-lg font-semibold leading-tight text-slate-900'>{v.name}</h5>
                                {v.desc && <div className='mt-1 text-xs italic leading-relaxed text-slate-600'>{v.desc}</div>}
                              </div>
                              <div className='grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-700'>
                                <div className='flex items-center justify-between gap-2'>
                                  <span className='text-slate-500'>Soal</span>
                                  <span className='font-semibold'>{Number(v.total_soal ?? v.soal_count ?? 0)} nomor</span>
                                </div>
                                <div className='flex items-center justify-between gap-2'>
                                  <span className='text-slate-500'>Durasi</span>
                                  <span className='font-semibold'>{v.duration} menit</span>
                                </div>
                                <div className='col-span-2 flex items-center justify-between gap-2'>
                                  <span className='text-slate-500'>Mulai</span>
                                  <span className='font-semibold'>{dateFormat(new Date(v.start), 'dd/mm/yyyy HH:MM')}</span>
                                </div>
                                <div className='col-span-2 flex items-center justify-between gap-2'>
                                  <span className='text-slate-500'>Selesai</span>
                                  <span className='font-semibold'>{dateFormat(new Date(v.end), 'dd/mm/yyyy HH:MM')}</span>
                                </div>
                              </div>
                              <div className='rounded-lg bg-sky-100 px-3 py-2 text-xs font-semibold text-sky-800'>
                                Klik untuk mulai
                              </div>
                            </div>
                          </Card>
                        );
                      })}
                    </div>
                  ) : (
                    <Alert className='shadow-sm shadow-slate-900/5'><AlertDescription>Tidak ada ujian saat ini</AlertDescription></Alert>
                  )}
                </div>
              </div>
            </div>

            <div className='lg:col-span-7'>
              <div className='rounded-2xl border border-slate-200/70 bg-white/70 p-4 shadow-sm shadow-slate-900/5 backdrop-blur'>
                <div className='flex items-start justify-between gap-3'>
                  <div>
                    <div className='text-sm font-semibold text-amber-700'>Riwayat ujian</div>
                    <div className='mt-0.5 text-xs font-medium text-slate-500'>Ujian yang sudah pernah dikerjakan.</div>
                  </div>
                  <span className='rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 ring-1 ring-amber-200'>
                    {Number(dataLogin?.totalItems) || (dataLogin?.datas?.length ?? 0)}
                  </span>
                </div>

                {ujians.datas.length === 0 && initialRiwayatLoading && (
                  <div className='mt-4 flex items-center justify-center rounded-xl border border-slate-200 bg-white/60 py-10'>
                    <Loader2 className='h-8 w-8 animate-spin text-emerald-600' />
                  </div>
                )}

                {ujians.datas.length === 0 && !initialRiwayatLoading && (
                  <InfiniteScroll
                    dataLength={dataLogin?.datas?.length ?? 0}
                    next={fetchMore}
                    hasMore={(Array.isArray(dataLogin?.datas) ? dataLogin.datas.length : 0) < (Number(dataLogin?.totalItems) || 0)}
                    scrollableTarget='app-scroll-container'
                    className='mt-4 w-full grid grid-cols-1 gap-2 sm:grid-cols-2'
                    loader={null}
                  >
                    {dataLogin?.datas.length ? dataLogin.datas.map((v, i) => {
                      return (
                        <Card key={i} className='rounded-xl border border-slate-200 bg-amber-50/80 text-amber-700 shadow-sm shadow-slate-900/5'>
                          <div className='flex flex-col gap-2 p-4'>
                            <div className='min-w-0'>
                              <div className='text-xs font-semibold italic text-amber-800'>
                                {v.jadwal.jadwal_kategory.name + (v.jadwal.jadwal_kategory.desc ? ' (' + v.jadwal.jadwal_kategory.desc + ')' : '')}
                              </div>
                              <h5 className='mt-0.5 break-words text-lg font-semibold leading-tight text-slate-900'>{v.jadwal.name}</h5>
                              {v.jadwal.desc && <div className='mt-1 text-xs italic leading-relaxed text-slate-600'>{v.jadwal.desc}</div>}
                            </div>

                            <div className='grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-700'>
                              <div className='flex items-center justify-between gap-2'>
                                <span className='text-slate-500'>Soal</span>
                                <span className='font-semibold'>{Number(v.total_soal ?? v.jadwal.soal_count ?? 0)} nomor</span>
                              </div>
                              <div className='flex items-center justify-between gap-2'>
                                <span className='text-slate-500'>Durasi</span>
                                <span className='font-semibold'>{v.jadwal.duration} menit</span>
                              </div>
                              <div className='col-span-2 flex items-center justify-between gap-2'>
                                <span className='text-slate-500'>Mulai</span>
                                <span className='font-semibold'>{dateFormat(new Date(v.start), 'dd/mm/yyyy HH:MM')}</span>
                              </div>
                              <div className='col-span-2 flex items-center justify-between gap-2'>
                                <span className='text-slate-500'>Selesai</span>
                                <span className='font-semibold'>{dateFormat(new Date(v.end), 'dd/mm/yyyy HH:MM')}</span>
                              </div>
                            </div>

                            {v.jadwal.show_score && (
                              <div className='rounded-lg bg-amber-100 px-3 py-2 text-xs font-bold italic text-amber-800'>
                                #NILAI: {parseFloat(v.nilai).toFixed(2)}
                              </div>
                            )}
                          </div>
                        </Card>
                      );
                    }) : <Alert className='mt-4 shadow-sm shadow-slate-900/5'><AlertDescription>Anda belum mengerjakan ujian</AlertDescription></Alert>}
                  </InfiniteScroll>
                )}

                {ujians.datas.length > 0 && (
                  <div className='mt-4'>
                    <Alert className='shadow-sm shadow-slate-900/5'><AlertDescription>Riwayat ujian dapat dilihat setelah tidak ada ujian aktif.</AlertDescription></Alert>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </AuthPeserta>
    )
  }

  // isLogin === true: show loading state while getUjian resolves
  return (
    <AuthPeserta title={'Data Peserta Ujian'} error={error}>
      <div className='flex items-center justify-center py-20'>
        <Loader2 className='h-8 w-8 animate-spin text-emerald-600' />
      </div>
    </AuthPeserta>
  );
}
