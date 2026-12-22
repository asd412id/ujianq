import axios from 'axios';
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Eye, ListChecks, Loader2, Pencil, Trash2 } from 'lucide-react';
import InfiniteScroll from 'react-infinite-scroll-component';
import { Link, useParams } from 'react-router-dom';
import DeleteModal from '../../components/DeleteModal';
import TableCard from '../../components/TableCard';
import Auth from '../../layouts/Auth';
import { useAppStore } from '../../store/appStore';
import DaftarSoal from './DaftarSoal';
import Form from './Form';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import DataTable from '../../components/DataTable';
import PageToolbar from '../../components/PageToolbar';
import { apiErrorMessage } from '../../lib/apiError';

export default function Index() {
  const { katid } = useParams();
  const userData = useAppStore((state) => state.userData);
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
    mapelId: '',
    katid: katid,
    userId: ''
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
  const [daftarSoal, setDaftarSoal] = useState({
    show: false,
    data: null
  })

  const errorResponse = useCallback((err) => {
    setStatus((s) => ({
      ...s,
      loaded: true,
      error: apiErrorMessage(err)
    }));
    setForm((f) => ({ ...f, show: false }));
    setDestroy((d) => ({ ...d, show: false }));
    setTimeout(() => {
      setStatus((s) => ({ ...s, error: null }));
    }, 3000);
  }, []);

  const loadKategori = useCallback(async () => {
    try {
      const res = await axios.get(`/soal-kategories/${katid}`);
      setTitle(res.data.name);
    } catch (error) {
      errorResponse(error);
    }
  }, [errorResponse, katid]);

  const getDatas = useCallback(async (page, search, append) => {
    if (inFlightRef.current) {
      rerunNeededRef.current = true;
      pendingFetchRef.current = { page, search, append };
      return;
    }
    pendingFetchRef.current = { page, search, append };
    inFlightRef.current = true;
    try {
      const res = await axios.get(`/soals/${katid}?search=${encodeURIComponent(search || '')}&page=${page}&size=${filters.size}`);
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
        error: apiErrorMessage(err)
      }));
    } finally {
      inFlightRef.current = false;
      if (rerunNeededRef.current) {
        rerunNeededRef.current = false;
        const pending = pendingFetchRef.current;
        getDatas(pending.page, pending.search, pending.append);
      }
    }
  }, [filters.size, katid]);

  useEffect(() => {
    loadKategori();
  }, [loadKategori]);

  useEffect(() => {
    const append = filters.page > 0;
    getDatas(filters.page, filters.search, append);
  }, [filters.page, filters.search, reloadTick, getDatas]);

  const operatorLike = userData.role === 'OPERATOR' || (userData.role === 'SUPERADMIN' && Boolean(localStorage.getItem('activeSekolahId')));

 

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

  return (
    <Auth title={`Bank Soal ${title}`} success={status.success} error={status.error}
      breadcrumb={[{ label: 'Bank Soal', to: '/soal' }, { label: title || '...' }]}>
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

      <DaftarSoal
        open={daftarSoal.show}
        data={daftarSoal.data}
        onClose={() => {
          setDaftarSoal({ show: false, data: null });
        }}
      />

      <div className="flex flex-col gap-4">
        <PageToolbar
          left={operatorLike ? (
              <Button type='button' size={`sm`}
                onClick={() => {
                  form.data = initForm;
                  form.title = 'Data Baru';
                  form.show = true;
                  setForm({ ...form });
                }}>Tambah Data</Button>
          ) : null}
          right={<Input type='search' className='w-full sm:w-72' placeholder='Cari data ...' onChange={searchData} />}
        />

        <TableCard
          loading={!status.loaded}
          empty={!datas?.datas?.length}
          emptyTitle='Belum ada soal'
          emptyDescription='Tambahkan soal untuk mulai membuat bank soal.'
        >
          <InfiniteScroll
            dataLength={Array.isArray(datas?.datas) ? datas.datas.length : 0}
            next={fetchMore}
            hasMore={(Array.isArray(datas?.datas) ? datas.datas.length : 0) < (Number(datas?.totalItems) || 0)}
            scrollableTarget='app-scroll-container'
            className='w-full'
            loader={<div className='flex justify-center p-3'><Loader2 className='h-4 w-4 animate-spin' /></div>}
          >
            <DataTable
              rows={Array.isArray(datas?.datas) ? datas.datas : []}
              rowKey={(v) => v.id}
              columns={[
                {
                  key: 'no',
                  header: 'No.',
                  cardIndex: true,
                  cellClassName: 'whitespace-nowrap',
                  cell: (_v, i) => `${i + 1}.`,
                },
                {
                  key: 'name',
                  header: 'Soal',
                  cardTitle: true,
                  cellClassName: 'whitespace-nowrap',
                  cell: (v) => <span className='font-medium text-slate-800'>{v.name}</span>,
                },
                {
                  key: 'desc',
                  header: 'Deskripsi',
                  cell: (v) => <span className='text-slate-600'>{v.desc}</span>,
                },
                {
                  key: 'mapel',
                  header: 'Mata Pelajaran',
                  cell: (v) => v.mapel?.name,
                },
                {
                  key: 'soal_count',
                  header: 'Jumlah Soal',
                  cell: (v) => v.soal_count,
                },
                {
                  key: 'actions',
                  header: <span className='sr-only'>Aksi</span>,
                  cardAction: true,
                  cell: (v) => (
                    <div className='flex justify-end gap-1'>
                      <Link to={`/soal/${katid}/${v.id}`}>
                        <Button variant='ghost' size='icon-sm' aria-label='Daftar Soal' title='Daftar Soal'><ListChecks className='h-4 w-4' /></Button>
                      </Link>
                      <Button variant='ghost' size='icon-sm' aria-label='Detail Soal' title='Detail Soal'
                        onClick={() => {
                          setDaftarSoal({ show: true, data: { ...v, soalKategoryId: katid } });
                        }}><Eye className='h-4 w-4' /></Button>
                      {operatorLike &&
                        <>
                          <Button variant='ghost' size='icon-sm' aria-label='Edit' title='Edit'
                            onClick={() => {
                              form.data = { ...initForm, ...v };
                              form.show = true;
                              form.title = `Ubah Data ${v.name}`;
                              setForm({ ...form });
                            }}><Pencil className='h-4 w-4' /></Button>
                          <Button variant='ghost' size='icon-sm' aria-label='Hapus' title='Hapus'
                            onClick={() => {
                              destroy.link = `/soals/${katid}/${v.id}`;
                              destroy.title = v.name;
                              destroy.show = true;
                              setDestroy({ ...destroy });
                            }}><Trash2 className='h-4 w-4 text-destructive' /></Button>
                        </>
                      }
                    </div>
                  ),
                },
              ]}
            />
          </InfiniteScroll>
        </TableCard>
      </div>
    </Auth>
  )
}
