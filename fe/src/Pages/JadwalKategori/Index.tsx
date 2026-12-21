import axios from 'axios';
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { HiPencil, HiTrash } from 'react-icons/hi';
import { MdSchedule } from 'react-icons/md';
import InfiniteScroll from 'react-infinite-scroll-component';
import { Link } from 'react-router-dom';
import DeleteModal from '../../components/DeleteModal';
import TableCard from '../../components/TableCard';
import Auth from '../../layouts/Auth';
import Form from './Form';
import { useRecoilValue } from 'recoil';
import { userDataAtom } from '../../recoil/atom/userAtom';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '../../components/ui/table';
import PageToolbar from '../../components/PageToolbar';
import { Loader2 } from 'lucide-react';

export default function Index() {
  const userData = useRecoilValue(userDataAtom);
  const [datas, setDatas] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [status, setStatus] = useState({
    loaded: false,
    success: null,
    error: null,
  })
  const inFlightRef = useRef(false);
  const [tm, setTm] = useState(null)
  const [filters, setFilters] = useState({
    search: '',
    page: 0,
    size: 20
  })
  const initForm = {
    id: null,
    name: '',
    desc: '',
    soal_kategories: [],
  };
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

  const getDatas = useCallback(async (page, search, append) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const res = await axios.get(`/jadwal-kategories?search=${encodeURIComponent(search || '')}&page=${page}&size=${filters.size}`);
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
    }
  }, [filters.size]);

  useEffect(() => {
    const append = filters.page > 0;
    getDatas(filters.page, filters.search, append);
  }, [filters.page, filters.search, reloadTick, getDatas]);

  const operatorLike = userData.role === 'OPERATOR' || (userData.role === 'SUPERADMIN' && Boolean(localStorage.getItem('activeSekolahId')));

  const errorResponse = (err) => {
    setStatus((s) => ({ ...s, error: err.response?.data?.message ?? 'Gagal memproses data' }));
    setForm((f) => ({ ...f, show: false }));
    setDestroy((d) => ({ ...d, show: false }));
    setTimeout(() => {
      setStatus((s) => ({ ...s, error: null }));
    }, 3000);
  }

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
    if (tm) {
      clearTimeout(tm);
    }
    if (e.target.value !== filters.search) {
      setTm(setTimeout(() => {
        setDatas(null);
        setStatus((s) => ({ ...s, loaded: false }));
        setFilters((p) => ({ ...p, search: e.target.value, page: 0 }));
      }, 1000));
    }
  };

  const formatSoalKategoriLabel = (sk) => {
    const raw = String(sk?.name ?? '').trim();
    const cleaned = raw.replace(/\s*\(\s*\)\s*$/, '').trim();
    if (!sk?.desc) return cleaned;
    return `${cleaned} (${sk.desc})`;
  };

  return (
    <Auth title={`Jadwal Ujian`} success={status.success} error={status.error}>
      <Form
        open={form.show}
        onClose={() => {
          form.show = false;
          setForm({ ...form });
        }}
        data={form.data}
        onSubmit={successResponse}
        title={form.title} />

      <DeleteModal
        open={destroy.show}
        onClose={() => {
          destroy.show = false;
          setDestroy({ ...destroy });
        }}
        onSubmit={successResponse}
        onError={errorResponse}
        text={destroy.title}
        url={destroy.link} />

      <div className="flex flex-col gap-4">
        <PageToolbar
          left={operatorLike ? (
            <Button type='button' size='sm' onClick={() => {
              form.data = initForm;
              form.title = 'Data Baru';
              form.show = true;
              setForm({ ...form });
            }}>Tambah Data</Button>
          ) : null}
          right={<div className="w-full sm:w-72"><Input type='search' placeholder='Cari data ...' onChange={searchData} /></div>}
        />

        <TableCard
          loading={!status.loaded}
          empty={!datas?.datas?.length}
          emptyTitle='Belum ada kategori jadwal'
          emptyDescription='Buat kategori jadwal untuk mengelompokkan ujian.'
        >
          <InfiniteScroll
            dataLength={Array.isArray(datas?.datas) ? datas.datas.length : 0}
            next={fetchMore}
            hasMore={(Array.isArray(datas?.datas) ? datas.datas.length : 0) < (Number(datas?.totalItems) || 0)}
            scrollableTarget='app-scroll-container'
            className='w-full'
            loader={<div className='flex justify-center p-3'><Loader2 className='h-4 w-4 animate-spin' /></div>}
          >
              <Table className='w-full'>
                <TableHeader>
                  <TableRow>
                    <TableHead>No.</TableHead>
                    <TableHead>Kategori Jadwal</TableHead>
                    <TableHead>Deskripsi</TableHead>
                    <TableHead>Kategori Soal</TableHead>
                    <TableHead>Jumlah Jadwal</TableHead>
                    <TableHead><span className="sr-only">Aksi</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {datas?.datas.length > 0 && datas?.datas.map((v, i) => {
                    return <TableRow key={v.id}>
                      <TableCell>{i + 1}.</TableCell>
                      <TableCell><span className='font-medium text-slate-800'>{v.name}</span></TableCell>
                      <TableCell><span className='text-slate-600'>{v.desc}</span></TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {v.soal_kategories.map(v => {
                            return <div key={v.id} className="flex"><Badge variant='secondary'>{formatSoalKategoriLabel(v)}</Badge></div>
                          })}
                        </div>
                      </TableCell>
                      <TableCell>{v.jadwals.length}</TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1 whitespace-nowrap">
                          <Button asChild variant='ghost' size='icon-sm' aria-label='Daftar Jadwal' title='Daftar Jadwal'>
                            <Link to={`/jadwal/${v.id}`}><MdSchedule className='h-4 w-4' /></Link>
                          </Button>
                          {operatorLike &&
                            <>
                              <Button variant='ghost' size='icon-sm' aria-label='Edit' title='Edit'
                                onClick={() => {
                                  form.data = { ...initForm, ...v };
                                  form.show = true;
                                  form.title = `Ubah Data ${v.name}`;
                                  setForm({ ...form });
                                }}><HiPencil className='h-4 w-4' /></Button>
                              <Button variant='ghost' size='icon-sm' aria-label='Hapus' title='Hapus'
                                onClick={() => {
                                  destroy.link = `/jadwal-kategories/${v.id}`;
                                  destroy.title = v.name;
                                  destroy.show = true;
                                  setDestroy({ ...destroy });
                                }}><HiTrash className='h-4 w-4 text-destructive' /></Button>
                            </>
                          }
                        </div>
                      </TableCell>
                    </TableRow>
                  })}
                </TableBody>
              </Table>
            </InfiniteScroll>
        </TableCard>
      </div>
    </Auth>
  )
}
