import axios from 'axios';
import React, { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom';
import Auth from '../../layouts/Auth';
import dateFormat from 'dateformat';
import { FiEdit } from 'react-icons/fi';
import InputNilai from './InputNilai';
import SearchSelect from '../../components/SearchSelect';
import TableCard from '../../components/TableCard';
import { useExamEvents } from '../../utils/realtime';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '../../components/ui/table';

export default function Penilaian() {
  const { jid, id } = useParams();
  const [success, setSuccess] = useState(null);
  const [error, setError] = useState(null);
  const [title, setTitle] = useState('...');
  const [kategoriTitle, setKategoriTitle] = useState('...');
  const [ruangs, setRuangs] = useState([]);
  const [ruang, setRuang] = useState('');
  const [pesertas, setPesertas] = useState([]);
  const [search, setSearch] = useState('');
  const [tm, setTm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchValue, setSearchValue] = useState('');
  const [confirm, setConfirm] = useState({
    show: false,
    id: '',
    text: '',
    url: ''
  });

  const hasInitialLoadedRef = React.useRef(false);
  const pollTimeoutRef = React.useRef(null);
  const realtimeTimerRef = React.useRef(null);
  const connectedRef = React.useRef(false);
  const inFlightRef = React.useRef(false);
  const rerunNeededRef = React.useRef(false);
  const isMountedRef = React.useRef(true);
  const ruangRef = React.useRef('');
  const searchRef = React.useRef('');

  const getJadwal = useCallback(async () => {
    try {
      const res = await axios.get(`/jadwals/${jid}/${id}`);
      setTitle(res.data.name);
    } catch (error) {
      errorResponse('Tidak dapat memuat data');
    }
  }, [id, jid]);

  const loadKategori = useCallback(async () => {
    try {
      const res = await axios.get(`/jadwal-kategories/${jid}`);
      setKategoriTitle(res.data.name);
    } catch (_) { /* breadcrumb fallback */ }
  }, [jid]);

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
      if (isMountedRef.current) errorResponse('Tidak dapat memuat data');
    } finally {
      inFlightRef.current = false;
      hasInitialLoadedRef.current = true;
      if (!isMountedRef.current) return;
      setLoading(false);

      if (rerunNeededRef.current) {
        rerunNeededRef.current = false;
        getPesertas();
        return;
      }

      if (pollTimeoutRef.current) {
        clearTimeout(pollTimeoutRef.current);
        pollTimeoutRef.current = null;
      }
      pollTimeoutRef.current = setTimeout(() => {
        getPesertas();
      }, connectedRef.current ? 20000 : 5000);
    }
  }, [id, jid]);

  // Realtime invalidations refresh immediately; polling stays as the fallback
  // (5s when SSE is unavailable, 20s safety reconcile while connected).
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

    if (ruang) {
      getPesertas();
    } else if (hasInitialLoadedRef.current) {
      setLoading(false);
    }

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
    setTm(setTimeout(() => {
      setSearchValue(e.target.value);
    }, 500));
  }

  // Cleanup search debounce timer on unmount
  useEffect(() => {
    return () => {
      if (tm) clearTimeout(tm);
    };
  }, [tm]);
  return (
    <Auth title={`Penilaian Ujian ${title}${ruang ? ' (' + ruang + ')' : ''}`} success={success} error={error}
      breadcrumb={[
        { label: 'Jadwal Ujian', to: '/jadwal' },
        { label: kategoriTitle, to: `/jadwal/${jid}` },
        { label: `Penilaian ${title}` }
      ]}>
      <InputNilai
        open={confirm.show}
        id={confirm.id}
        onClose={() => {
          setConfirm(prev => ({ ...prev, show: false }));
        }}
        onSubmit={(e) => {
          setConfirm(prev => ({ ...prev, show: false }));
          successResponse(e.data.message);
          getPesertas();
        }}
      />

      <div className="flex flex-col gap-1">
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
                    return <TableRow className={(v?.peserta_logins?.length > 0 && v?.peserta_logins?.[0]?.checked) ? 'bg-success/5' : ''} key={v.id}>
                      <TableCell className="whitespace-nowrap font-medium text-foreground">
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
                          <div className="flex gap-1 flex-wrap">
                            {v?.peserta_logins?.[0]?.start && <Badge className='whitespace-nowrap' variant='success'>Mulai {dateFormat(v.peserta_logins[0].start, 'dd-mmm-yyyy HH:MM')}</Badge>}
                            {v?.peserta_logins?.[0]?.end && <Badge className='whitespace-nowrap' variant='secondary'>Selesai {dateFormat(v.peserta_logins[0].end, 'dd-mmm-yyyy HH:MM')}</Badge>}
                          </div>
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
                          {(v?.peserta_logins?.length > 0 && v?.peserta_logins?.[0]?.end) &&
                            <Button type='button' size='icon-sm' variant='outline'
                              title='Periksa Ujian'
                              aria-label={`Periksa ujian ${v.name}`}
                              onClick={() => {
                                setConfirm(prev => ({ ...prev, show: true, id: v?.peserta_logins?.[0]?.id }));
                              }}><FiEdit className='w-3 h-5' /></Button>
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
