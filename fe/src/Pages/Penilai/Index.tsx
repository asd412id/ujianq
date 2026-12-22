import axios from 'axios';
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import InfiniteScroll from 'react-infinite-scroll-component';
import DeleteModal from '../../components/DeleteModal';
import TableCard from '../../components/TableCard';
import Auth from '../../layouts/Auth';
import Form from './Form';
import PageToolbar from '../../components/PageToolbar';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import DataTable from '../../components/DataTable';
import { apiErrorMessage } from '../../lib/apiError';

export default function Index() {
  const [datas, setDatas] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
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
    email: '',
    password: '',
    confirm_password: '',
    mapels: [],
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
    if (inFlightRef.current) {
      rerunNeededRef.current = true;
      pendingFetchRef.current = { page, search, append };
      return;
    }
    pendingFetchRef.current = { page, search, append };
    inFlightRef.current = true;
    try {
      const res = await axios.get(`/penilais?search=${encodeURIComponent(search || '')}&page=${page}&size=${filters.size}`);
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
  }, [filters.size]);

  useEffect(() => {
    const append = filters.page > 0;
    getDatas(filters.page, filters.search, append);
  }, [filters.page, filters.search, reloadTick, getDatas]);

  const errorResponse = (err) => {
    setStatus((s) => ({ ...s, error: apiErrorMessage(err) }));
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

  return (
    <Auth title={`Daftar Penilai`} success={status.success} error={status.error}>
      <Form
        open={form.show}
        onClose={() => setForm((f) => ({ ...f, show: false }))}
        data={form.data}
        onSubmit={successResponse}
        title={form.title} />

      <DeleteModal
        open={destroy.show}
        onClose={() => setDestroy((d) => ({ ...d, show: false }))}
        onSubmit={successResponse}
        onError={errorResponse}
        text={destroy.title}
        url={destroy.link} />

      <div className="flex flex-col gap-4">
        <PageToolbar
          left={<Button type='button' size='sm'
              onClick={() => {
                setForm({ data: initForm, title: 'Data Baru', show: true });
              }}>Tambah Data</Button>}
          right={<Input type='search' className='w-full sm:w-72' placeholder='Cari data ...' onChange={searchData} />}
        />

        <TableCard
          loading={!status.loaded}
          empty={!datas?.datas?.length}
          emptyTitle='Belum ada penilai'
          emptyDescription='Tambahkan penilai untuk mulai mengelola ujian.'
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
                  cell: (_v, i) => `${i + 1}.`,
                },
                {
                  key: 'name',
                  header: 'Nama',
                  cardTitle: true,
                  cellClassName: 'whitespace-nowrap font-medium',
                  cell: (v) => v.name,
                },
                {
                  key: 'email',
                  header: 'Email',
                  cellClassName: 'text-muted-foreground',
                  cell: (v) => v.email,
                },
                {
                  key: 'mapels',
                  header: 'Mata Pelajaran',
                  cell: (v) => (
                    <div className='flex flex-wrap gap-1'>
                      {v.mapels.map((vv) => (
                        <Badge key={vv.id} variant='secondary' className='whitespace-nowrap'>{vv.text}</Badge>
                      ))}
                    </div>
                  ),
                },
                {
                  key: 'actions',
                  header: <span className='sr-only'>Aksi</span>,
                  cardAction: true,
                  cell: (v) => (
                    <div className='flex justify-end gap-1'>
                      <Button variant='ghost' size='icon-sm' aria-label='Ubah data' title='Ubah'
                        onClick={() => {
                          setForm({ data: { ...initForm, ...v }, show: true, title: `Ubah Data ${v.name}` });
                        }}><Pencil /></Button>
                      <Button variant='ghost' size='icon-sm' aria-label='Hapus data' title='Hapus'
                        onClick={() => {
                          setDestroy({ link: `/penilais/${v.id}`, title: v.name, show: true });
                        }}><Trash2 /></Button>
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
