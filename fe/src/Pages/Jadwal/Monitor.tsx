import axios from 'axios';
import React, { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom';
import Auth from '../../layouts/Auth';
import dateFormat from 'dateformat';
import { HiCog } from 'react-icons/hi';
import { BiReset } from 'react-icons/bi';
import { BsStopCircle } from 'react-icons/bs';
import MonitorConfirm from './MonitorConfirm';
import { AiOutlineLogout } from 'react-icons/ai';
import Timer from '../../components/Timer';
import SearchSelect from '../../components/SearchSelect';
import SafeHtml from '../../components/SafeHtml';
import TableCard from '../../components/TableCard';
import { escapeHtml } from '../../utils/Helpers';
import { useExamEvents } from '../../utils/realtime';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '../../components/ui/table';

export default function Monitor() {
  const { jid, id } = useParams();
  const [success, setSuccess] = useState(null);
  const [error, setError] = useState(null);
  const [title, setTitle] = useState('...');
  const [kategoriTitle, setKategoriTitle] = useState('...');
  const [ruangs, setRuangs] = useState([]);
  const [ruang, setRuang] = useState('');
  const [pesertas, setPesertas] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [tm, setTm] = useState(null);
  const [searchValue, setSearchValue] = useState('');
  const [confirm, setConfirm] = useState({
    show: false,
    text: '',
    url: ''
  });

  const hasInitialLoadedRef = React.useRef(false);

  const pollTimeoutRef = React.useRef(null);
  const inFlightRef = React.useRef(false);
  const rerunNeededRef = React.useRef(false);
  const isMountedRef = React.useRef(true);
  const ruangRef = React.useRef('');
  const searchRef = React.useRef('');
  const connectedRef = React.useRef(false);
  const realtimeTimerRef = React.useRef(null);

  const getJadwal = useCallback(async () => {
    try {
      const res = await axios.get(`/jadwals/${jid}/${id}`);
      setTitle(res.data.name);
    } catch (error) {
      errorResponse('Tidak dapat memuat data');
    }
  }, [id, jid]);

  const getRuangs = useCallback(async () => {
    try {
      const res = await axios.get(`/jadwals/${jid}/${id}/ruangs`);
      setRuangs(res.data);
      if (res.data.length) {
        setRuang(res.data[0]);
      } else {
        hasInitialLoadedRef.current = true;
        setLoading(false);
      }
    } catch (error) {
      errorResponse('Tidak dapat memuat data');
      hasInitialLoadedRef.current = true;
      setLoading(false);
    }
  }, [id, jid]);

  const getPesertas = useCallback(async () => {
    if (inFlightRef.current) {
      rerunNeededRef.current = true;
      return;
    }
    const ruangVal = ruangRef.current;
    if (!ruangVal) {
      return;
    }

    inFlightRef.current = true;
    setLoading(!hasInitialLoadedRef.current);
    const searchVal = searchRef.current;
    try {
      const res = await axios.get(`/jadwals/${jid}/${id}/ruangs/${encodeURIComponent(ruangVal)}?search=${encodeURIComponent(searchVal || '')}`);
      // Ignore a response that no longer matches the selected room/search; the
      // rerun scheduled in `finally` will fetch the current selection.
      if (ruangRef.current === ruangVal && searchRef.current === searchVal) {
        setPesertas(res.data);
      } else {
        rerunNeededRef.current = true;
      }
    } catch (error) {
      errorResponse('Tidak dapat memuat data');
    } finally {
      hasInitialLoadedRef.current = true;
      setLoading(false);
      inFlightRef.current = false;

      if (rerunNeededRef.current) {
        rerunNeededRef.current = false;
        getPesertas();
        return;
      }

      if (!isMountedRef.current) return;
      if (pollTimeoutRef.current) {
        clearTimeout(pollTimeoutRef.current);
        pollTimeoutRef.current = null;
      }
      pollTimeoutRef.current = setTimeout(() => {
        getPesertas();
      }, connectedRef.current ? 20000 : 5000);
    }
  }, [id, jid]);

  // Realtime invalidations trigger an immediate (debounced) refresh. Polling is
  // kept as fallback: 5s when the SSE stream is down, 20s safety reconcile when up.
  const requestRealtimeRefresh = useCallback(() => {
    if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
    realtimeTimerRef.current = setTimeout(() => {
      realtimeTimerRef.current = null;
      getPesertas();
    }, 300);
  }, [getPesertas]);
  const realtimeConnected = useExamEvents(jid, id, requestRealtimeRefresh);
  useEffect(() => {
    connectedRef.current = realtimeConnected;
  }, [realtimeConnected]);

  const loadKategori = useCallback(async () => {
    try {
      const res = await axios.get(`/jadwal-kategories/${jid}`);
      setKategoriTitle(res.data.name);
    } catch (_) { /* breadcrumb fallback */ }
  }, [jid]);

  useEffect(() => {
    getJadwal();
    getRuangs();
    loadKategori();
  }, [getJadwal, getRuangs, loadKategori]);

  useEffect(() => {
    isMountedRef.current = true;
    ruangRef.current = ruang;
    searchRef.current = searchValue;

    if (pollTimeoutRef.current) {
      clearTimeout(pollTimeoutRef.current);
      pollTimeoutRef.current = null;
    }

    if (ruang) getPesertas();

    return () => {
      isMountedRef.current = false;
      if (pollTimeoutRef.current) {
        clearTimeout(pollTimeoutRef.current);
        pollTimeoutRef.current = null;
      }
    };
  }, [getPesertas, ruang, searchValue]);

  useEffect(() => () => {
    if (realtimeTimerRef.current) {
      clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = null;
    }
  }, []);

  const errorResponse = (message) => {
    setError(message);
    setTimeout(() => {
      setError(null);
    }, 3000);
  }

  const successResponse = (message) => {
    setSuccess(message);
    setTimeout(() => {
      setSuccess(null);
    }, 3000);
  }

 

  const handleSearch = (e) => {
    setSearch(e.target.value);
    if (tm) clearTimeout(tm);
    const timerId = setTimeout(() => {
      setSearchValue(e.target.value);
    }, 500);
    setTm(timerId);
  }

  // Cleanup search debounce timer on unmount
  useEffect(() => {
    return () => {
      if (tm) clearTimeout(tm);
    };
  }, [tm]);
  return (
    <Auth title={`Monitoring Ujian ${title}${ruang ? ' (' + ruang + ')' : ''}`} success={success} error={error}
      breadcrumb={[
        { label: 'Jadwal Ujian', to: '/jadwal' },
        { label: kategoriTitle, to: `/jadwal/${jid}` },
        { label: `Monitoring ${title}` }
      ]}>
      <MonitorConfirm
        open={confirm.show}
        url={confirm.url}
        onError={(e) => {
          errorResponse(e?.response?.data?.message ?? 'Terjadi kesalahan');
        }}
        onClose={() => {
          setConfirm(prev => ({ ...prev, show: false }));
        }}
        onSubmit={(e) => {
          setConfirm(prev => ({ ...prev, show: false }));
          successResponse(e.data.message);
          getPesertas();
        }}
      >
        <SafeHtml html={confirm.text} />
      </MonitorConfirm>

      <div className="flex flex-col gap-4">
        <div className={"flex flex-wrap justify-center items-center gap-2 " + (ruang ? 'md:justify-between' : 'md:justify-end')}>
          {ruang &&
            <div className="flex items-center gap-1">
              <span>Ruang/Kelas:</span>
              <div className="w-48">
                <SearchSelect value={ruang ? { id: ruang, text: ruang } : null} options={ruangs.map(v => { return { id: v, text: v } })} placeholder='Pilih Ruang' onChange={e => {
                  setRuang(e.id);
                }} />
              </div>
            </div>
          }
          <div className="flex flex-wrap gap-2 items-center">
            <Input type='search' className='h-9 w-full min-w-48 sm:w-64' placeholder='Cari data ...' value={search} onChange={handleSearch} />
            <Badge
              variant={realtimeConnected ? 'success' : 'warning'}
              title={realtimeConnected ? 'Data diperbarui otomatis saat ada perubahan' : 'Koneksi langsung tidak tersedia, data diperbarui tiap 5 detik'}
              role='status'
              aria-live='polite'
            >
              {realtimeConnected ? 'Pembaruan otomatis' : 'Pembaruan tiap 5 detik'}
            </Badge>
          </div>
        </div>
        <TableCard
          loading={loading}
          empty={!pesertas?.length}
          emptyTitle='Data peserta ujian tidak tersedia'
          emptyDescription='Ubah ruang/kelas atau pencarian untuk melihat peserta.'
        >
          <div className="no-v-scroll">
            <Table className='w-full'>
              <TableHeader>
                <TableRow>
                <TableHead>
                  No.
                </TableHead>
                <TableHead>
                  Nomor Peserta
                </TableHead>
                <TableHead>
                  Nama
                </TableHead>
                <TableHead>
                  Waktu
                </TableHead>
                <TableHead>
                  Soal
                </TableHead>
                <TableHead>
                  Nilai
                </TableHead>
                <TableHead>
                  <span className="sr-only">
                    Aksi
                  </span>
                </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pesertas?.map((v, i) => {
                  return <TableRow key={v.id}>
                    <TableCell className="whitespace-nowrap font-medium text-gray-900">
                      {i + 1}.
                    </TableCell>
                    <TableCell>
                      {v.username}
                    </TableCell>
                    <TableCell>
                      {v.name}
                    </TableCell>
                    <TableCell>
                      {v?.peserta_logins?.length ?
                        (() => {
                          const login = v?.peserta_logins?.[0];
                          const start = login?.start;
                          const end = login?.end;
                          const durationMin = v?.jadwals?.[0]?.duration;
                          const endMs = (start && durationMin) ? (new Date(start).getTime() + (Number(durationMin) * 60 * 1000)) : null;
                          return (
                            <div className="flex gap-1 flex-wrap items-center">
                              {start && <Badge className='whitespace-nowrap' variant='success'>Mulai {dateFormat(start, 'dd-mmm-yyyy HH:MM')}</Badge>}
                              {end ? (
                                <Badge className='whitespace-nowrap' variant='secondary'>Selesai {dateFormat(end, 'dd-mmm-yyyy HH:MM')}</Badge>
                              ) : (
                                endMs && (
                                  <div className="text-emerald-700 font-semibold">
                                    <Timer key={v.id} endMs={endMs} />
                                  </div>
                                )
                              )}
                            </div>
                          );
                        })()
                        : <div className='flex'><Badge className='whitespace-nowrap' variant='secondary'>Standby</Badge></div>}
                    </TableCell>
                    <TableCell>
{v?.peserta_logins?.length > 0 &&
                        (() => {
                          const stats = v?.peserta_logins?.[0]?.peserta_tests?.[0] || {};
                          const dikerja = Number(stats?.dikerja) || 0;
                          const total = Number(stats?.total_soal) || 0;
                          const done = total > 0 ? Math.min(dikerja, total) : dikerja;
                          const isComplete = total > 0 && done >= total;
                          return (
                            <div className="flex gap-1 flex-wrap">
                              <Badge variant={isComplete ? 'success' : 'warning'}>
                                {done}/{total}
                              </Badge>
                            </div>
                          );
                        })()
                      }
                    </TableCell>
                    <TableCell>
                      {(() => { const tv = v?.peserta_logins?.[0]?.peserta_tests?.[0]?.total_nilai; return tv != null ? parseFloat(tv).toFixed(2) : '0.00'; })()}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end whitespace-nowrap">
                        {(v?.peserta_logins?.length > 0 || v.token) &&
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant='ghost' size='icon-sm' aria-label='Aksi peserta'><HiCog className='h-4 w-4' /></Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align='end'>
                             {v.token &&
                              <DropdownMenuItem onClick={() => {
                                setConfirm(prev => ({
                                  ...prev,
                                  text: `Yakin ingin mereset login<br/><b>${escapeHtml(v.name)}</b>?<br/>Peserta akan logout dari perangkat!`,
                                  url: `/pesertas/${v.id}/reset`,
                                  show: true
                                }));
                              }}>
                                <AiOutlineLogout className='mr-2 h-4 w-4' />Reset Login
                              </DropdownMenuItem>
                            }
                            {v?.peserta_logins?.length > 0 &&
                              <>
                                {v?.peserta_logins?.[0]?.end === null &&
                                  <DropdownMenuItem onClick={() => {
                                    setConfirm(prev => ({
                                      ...prev,
                                      text: `Yakin ingin menghentikan ujian<br/><b>${escapeHtml(v.name)}</b>?`,
                                      url: `/jadwals/${jid}/${id}/stop/${v?.peserta_logins?.[0]?.id}`,
                                      show: true
                                    }));
                                  }}>
                                    <BsStopCircle className='mr-2 h-4 w-4' />Hentikan Ujian
                                  </DropdownMenuItem>
                                }
                                <DropdownMenuItem onClick={() => {
                                  setConfirm(prev => ({
                                    ...prev,
                                    text: `Yakin ingin mereset ujian<br/><b>${escapeHtml(v.name)}</b>?<br/>Ujian yang telah dikerjakan pada jadwal ini akan dihapus!`,
                                    url: `/jadwals/${jid}/${id}/reset/${v?.peserta_logins?.[0]?.id}`,
                                    show: true
                                  }));
                                }}>
                                  <BiReset className='mr-2 h-4 w-4' />Reset Ujian
                                </DropdownMenuItem>
                              </>
                            }
                            </DropdownMenuContent>
                          </DropdownMenu>
                        }
                      </div>
                    </TableCell>
                  </TableRow>
                })}
              </TableBody>
            </Table>
          </div>
        </TableCard>
      </div>
    </Auth>
  )
}
