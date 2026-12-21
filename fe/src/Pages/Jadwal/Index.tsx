import axios from 'axios';
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { MdMonitor } from 'react-icons/md';
import { HiCloudDownload, HiCog, HiPencil, HiTrash } from 'react-icons/hi';
import { BsUiChecks } from 'react-icons/bs';
import { GoChecklist } from 'react-icons/go';
import InfiniteScroll from 'react-infinite-scroll-component';
import { Link, useParams } from 'react-router-dom';
import DeleteModal from '../../components/DeleteModal';
import TableCard from '../../components/TableCard';
import dateFormat from 'dateformat';
import Auth from '../../layouts/Auth';
import Form from './Form';
import { useRecoilValue } from 'recoil';
import { userDataAtom } from '../../recoil/atom/userAtom';
import DaftarHadir from './DaftarHadir';
import DaftarNilai from './DaftarNilai';
import MonitorConfirm from './MonitorConfirm';
import { AiOutlineLogout } from 'react-icons/ai';
import SafeHtml from '../../components/SafeHtml';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Loader2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '../../components/ui/table';

export default function Index() {
  const userData = useRecoilValue(userDataAtom);
  const { jid } = useParams();
  const [datas, setDatas] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [title, setTitle] = useState('...');
  const [status, setStatus] = useState({
    loaded: false,
    success: null,
    error: null,
  })
  const inFlightRef = useRef(false);
  const rerunNeededRef = useRef(false);
  const pendingFetchRef = useRef({ page: 0, search: '', append: false });
  const tmRef = useRef(null);
  const [filters, setFilters] = useState({
    search: '',
    page: 0,
    size: 20
  })
  const initForm = {
    id: null,
    name: '',
    desc: '',
    start: new Date(),
    end: new Date((new Date()).setMinutes((new Date()).getMinutes() + 60)),
    duration: 60,
    soals: [],
    ruangs: [],
    penilais: [],
    soal_count: 1,
    shuffle: false,
    show_score: false,
    partial_scoring: true,
    active: true,
    jid: jid
  };
  const [confirm, setConfirm] = useState({
    show: false,
    text: '',
    url: ''
  })

  const [form, setForm] = useState({
    show: false,
    title: 'Data Baru',
    data: initForm,
  });
  const [destroy, setDestroy] = useState({
    show: false,
    title: '',
    link: null
  });

  const [printDaftarHadir, setprintDaftarHadir] = useState({
    show: false,
    data: {}
  });
  const [printNilai, setprintNilai] = useState({
    show: false,
    data: {}
  });

  const errorResponse = useCallback((err) => {
    setStatus((s) => ({
      ...s,
      loaded: true,
      error: err?.response?.data?.message ?? err
    }));
    setForm((f) => ({ ...f, show: false }));
    setDestroy((d) => ({ ...d, show: false }));
    setTimeout(() => {
      setStatus((s) => ({ ...s, error: null }));
    }, 3000);
  }, []);

  const loadKategori = useCallback(async () => {
    try {
      const res = await axios.get(`/jadwal-kategories/${jid}`);
      setTitle(res.data.name);
    } catch (error) {
      errorResponse('Tidak dapat memuat data: ' + (error?.response?.data?.message || error.message));
    }
  }, [errorResponse, jid]);

  const getDatas = useCallback(async (page, search, append) => {
    if (inFlightRef.current) {
      rerunNeededRef.current = true;
      pendingFetchRef.current = { page, search, append };
      return;
    }
    pendingFetchRef.current = { page, search, append };
    inFlightRef.current = true;
    try {
      const res = await axios.get(`/jadwals/${jid}?search=${encodeURIComponent(search || '')}&page=${page}&size=${filters.size}`);
      const newData = res.data;
      const incoming = Array.isArray(newData?.datas) ? newData.datas : [];

      setDatas((prev) => {
        const prevItems = append && Array.isArray(prev?.datas) ? prev.datas : [];
        const merged = [...prevItems, ...incoming];
        const map = new Map();
        merged.forEach((it) => {
          if (it && it.id != null) map.set(String(it.id), it);
        });
        return { ...newData, datas: Array.from(map.values()) };
      });

      setStatus((s) => ({ ...s, loaded: true }));
    } catch (err) {
      setStatus((s) => ({
        ...s,
        loaded: true,
        error: err.response?.data?.message ?? 'Tidak dapat memuat data'
      }));
    } finally {
      inFlightRef.current = false;
      if (rerunNeededRef.current) {
        rerunNeededRef.current = false;
        const pending = pendingFetchRef.current;
        getDatas(pending.page, pending.search, pending.append);
      }
    }
  }, [filters.size, jid]);

  useEffect(() => {
    loadKategori();
  }, [loadKategori]);

  useEffect(() => {
    const append = filters.page > 0;
    getDatas(filters.page, filters.search, append);
  }, [filters.page, filters.search, reloadTick, getDatas]);

 

  const successResponse = (res) => {
    setStatus((s) => ({ ...s, success: res.data.message }));
    setForm((f) => ({ ...f, show: false }));
    setDestroy((d) => ({ ...d, show: false }));
    setDatas(null);
    setFilters((p) => ({ ...p, page: 0 }));
    setStatus((s) => ({ ...s, loaded: false }));
    setReloadTick((t) => t + 1);
    setTimeout(() => {
      setStatus((s) => ({ ...s, success: null }));
    }, 3000);
  }

 

  const fetchMore = () => {
    if (!datas) return;
    const totalItems = Number(datas.totalItems) || 0;
    const loadedItems = Array.isArray(datas.datas) ? datas.datas.length : 0;
    if (totalItems > 0 && loadedItems >= totalItems) return;
    setFilters((p) => ({ ...p, page: (Number(datas.currentPage) || 0) + 1 }));
  };

  const searchData = (e) => {
    if (tmRef.current) {
      clearTimeout(tmRef.current);
    }
    if (e.target.value !== filters.search) {
      tmRef.current = setTimeout(() => {
        setDatas(null);
        setStatus((s) => ({ ...s, loaded: false }));
        setFilters((p) => ({ ...p, search: e.target.value, page: 0 }));
      }, 1000);
    }
  };

  return (
    <Auth title={`Jadwal Ujian ${title}`} success={status.success} error={status.error}
      breadcrumb={[{ label: 'Jadwal Ujian', to: '/jadwal' }, { label: title || '...' }]}>
      <Form
        open={form.show}
        onClose={() => {
          setForm((f) => ({ ...f, show: false }));
        }}
        data={form.data}
        onSubmit={successResponse}
        title={form.title} />

      <DeleteModal
        open={destroy.show}
        onClose={() => {
          setDestroy(prev => ({ ...prev, show: false }));
        }}
        onSubmit={successResponse}
        onError={errorResponse}
        text={destroy.title}
        url={destroy.link} />

      <DaftarHadir
        open={printDaftarHadir.show}
        jadwal={printDaftarHadir.data}
        onClose={() => {
          setprintDaftarHadir(prev => ({ ...prev, show: false, data: {} }));
        }}
      />
      <DaftarNilai
        open={printNilai.show}
        jadwal={printNilai.data}
        onClose={() => {
          setprintNilai(prev => ({ ...prev, show: false, data: {} }));
        }}
      />

      <MonitorConfirm
        open={confirm.show}
        url={confirm.url}
        onError={errorResponse}
        onClose={() => {
          confirm.show = false;
          setConfirm({ ...confirm });
        }}
        onSubmit={(e) => {
          confirm.show = false;
          setConfirm({ ...confirm });
          successResponse(e);
        }}
      >
        <SafeHtml html={confirm.text} />
      </MonitorConfirm>

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap justify-center items-center gap-2 md:justify-between">
          <Button type='button' size={`sm`}
            onClick={() => {
              form.data = initForm;
              if (userData.role !== 'OPERATOR') {
                form.data.penilais = [
                  { id: userData.id, text: userData.name }
                ];
              }
              form.title = 'Data Baru';
              form.show = true;
              setForm({ ...form });
            }}>Tambah Data</Button>
          <div className="flex gap-1">
            <Input type='search' className='h-9 w-full min-w-48 sm:w-64' placeholder='Cari data ...' onChange={searchData} />
          </div>
        </div>
        <div className="relative">
          <TableCard
            loading={!status.loaded}
            empty={!datas?.datas?.length}
            emptyTitle='Belum ada jadwal ujian'
            emptyDescription='Tambahkan jadwal untuk mulai menyelenggarakan ujian.'
          >
            <InfiniteScroll
              dataLength={Array.isArray(datas?.datas) ? datas.datas.length : 0}
              next={fetchMore}
              hasMore={(Array.isArray(datas?.datas) ? datas.datas.length : 0) < (Number(datas?.totalItems) || 0)}
              scrollableTarget='app-scroll-container'
              className='w-full'
              loader={<div className='flex justify-center p-2'><Loader2 className='h-5 w-5 animate-spin' /></div>}
            >
              <div className="no-v-scroll">
                <Table className='w-full'>
                  <TableHeader>
                    <TableRow>
                    <TableHead>
                      No.
                    </TableHead>
                    <TableHead>
                      Nama Jadwal
                    </TableHead>
                    <TableHead>
                      Peserta
                    </TableHead>
                    <TableHead>
                      Soal
                    </TableHead>
                    <TableHead>
                      Waktu
                    </TableHead>
                    <TableHead>
                      Durasi
                    </TableHead>
                    <TableHead>
                      Status
                    </TableHead>
                    <TableHead>
                      <span className="sr-only">
                        Edit
                      </span>
                    </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {datas?.datas.length > 0 && datas?.datas.map((v, i) => {
                      return <TableRow key={v.id}>
                        <TableCell>
                          {i + 1}.
                        </TableCell>
                        <TableCell className="text-gray-900">
                          <div className="flex flex-col">
                            <span className='font-semibold'>{v.name}</span>
                            {v.desc !== null &&
                              <span className='text-xs italic'>{v.desc}</span>
                            }
                          </div>
                        </TableCell>
                        <TableCell>
                          {v.pesertas.length}
                        </TableCell>
                        <TableCell>
                          {v.soal_count}
                        </TableCell>
                        <TableCell>
                          <div className="flex gap-1 flex-wrap">
                            <Badge className='whitespace-nowrap' variant='success'>{dateFormat(v.start, 'dd-mmm-yyyy HH:MM')}</Badge>
                            <Badge className='whitespace-nowrap' variant='destructive'>{dateFormat(v.end, 'dd-mmm-yyyy HH:MM')}</Badge>
                          </div>
                        </TableCell>
                        <TableCell>
                          {v.duration} Menit
                        </TableCell>
                        <TableCell>
                          <div className="flex">
                            {v.active ? <Badge className='whitespace-nowrap' variant='success'>Aktif</Badge> : <Badge className='whitespace-nowrap' variant='destructive'>Tidak Aktif</Badge>}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex justify-end">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant='ghost' size='icon-sm' aria-label='Aksi jadwal'><HiCog className='h-4 w-4' /></Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align='end'>
                              <DropdownMenuItem onClick={() => {
                                setprintDaftarHadir(prev => ({
                                  ...prev,
                                  show: true,
                                  data: v
                                }));
                              }}>
                                <GoChecklist className='mr-2 h-4 w-4' />Daftar Hadir
                              </DropdownMenuItem>
                              {v.active &&
                                <Link to={`/jadwal/${jid}/${v.id}/monitor`}>
                                  <DropdownMenuItem><MdMonitor className='mr-2 h-4 w-4' />Monitoring Peserta</DropdownMenuItem>
                                </Link>
                              }
                              {!v.active &&
                                <>
                                  <Link to={`/jadwal/${jid}/${v.id}/penilaian`}>
                                    <DropdownMenuItem><BsUiChecks className='mr-2 h-4 w-4' />Periksa Ujian</DropdownMenuItem>
                                  </Link>
                              <DropdownMenuItem onClick={() => {
                                    setprintNilai(prev => ({
                                      ...prev,
                                      show: true,
                                      data: v
                                    }));
                                  }}>
                                    <HiCloudDownload className='mr-2 h-4 w-4' />Unduh Nilai
                                  </DropdownMenuItem>
                                </>
                              }
                              <DropdownMenuItem onClick={() => {
                                setConfirm(prev => ({
                                  ...prev,
                                  text: `Yakin ingin mereset login peserta pada jadwal ini?`,
                                  url: `/jadwals/${jid}/${v.id}/resetlogin`,
                                  show: true
                                }));
                              }}>
                                <AiOutlineLogout className='mr-2 h-4 w-4' />Reset Login
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => {
                                setForm(prev => ({
                                  ...prev,
                                  data: { ...initForm, ...v, start: new Date(v.start), end: new Date(v.end), ruangs: v.pesertas, penilais: v.users },
                                  show: true,
                                  title: `Ubah Data ${v.name}`
                                }));
                              }}>
                                <HiPencil className='mr-2 h-4 w-4' />Edit
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => {
                                setDestroy(prev => ({
                                  ...prev,
                                  link: `/jadwals/${jid}/${v.id}`,
                                  title: v.name,
                                  show: true
                                }));
                              }}>
                                <HiTrash className='mr-2 h-4 w-4' />Hapus
                              </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </TableCell>
                      </TableRow>
                    })}
                  </TableBody>
                </Table>
              </div>
            </InfiniteScroll>
          </TableCard>
        </div>
      </div>
    </Auth>
  )
}
