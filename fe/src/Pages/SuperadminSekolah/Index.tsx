import axios from 'axios';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Trash2, Loader2 } from 'lucide-react';
import InfiniteScroll from 'react-infinite-scroll-component';
import DeleteModal from '../../components/DeleteModal';
import TableCard from '../../components/TableCard';
import Auth from '../../layouts/Auth';
import Form from './Form';
import { useNavigate } from 'react-router-dom';
import BackupSekolahModal from '../../components/BackupSekolahModal';
import RestoreSekolahModal from '../../components/RestoreSekolahModal';
import { formatBytes } from '../../utils/Helpers';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Badge } from '../../components/ui/badge';
import DataTable from '../../components/DataTable';
import PageToolbar from '../../components/PageToolbar';
import { apiErrorMessage } from '../../lib/apiError';

export default function Index() {
  const navigate = useNavigate();
  const [datas, setDatas] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [status, setStatus] = useState({
    loaded: false,
    success: null,
    error: null,
  });
  const inFlightRef = useRef(false);
  const rerunNeededRef = useRef(false);
  const pendingFetchRef = useRef({ page: 0, search: '', append: false });
  const [tm, setTm] = useState(null);
  const [filters, setFilters] = useState({
    search: '',
    page: 0,
    size: 20
  });

  const initForm = {
    id: null,
    name: '',
    maxStorageMb: 0,
    operatorName: '',
    operatorEmail: '',
    operatorPassword: ''
  };

  const initInclude = {
    sekolah: true,
    users: true,
    mapel: true,
    peserta: true,
    soal: true,
    jadwal: true,
    history: true,
    assets: true
  };

  const openRestore = (sekolah) => {
    setRestoreSekolah({ id: sekolah?.id ?? null, name: String(sekolah?.name || '') });
    setRestoreModal(true);
  };

  const openBackup = (sekolah) => {
    setBackupSekolah({ id: sekolah?.id ?? null, name: String(sekolah?.name || '') });
    setBackupModal(true);
  };

  const [form, setForm] = useState({
    show: false,
    title: 'Sekolah Baru',
    data: initForm
  });

  const [destroy, setDestroy] = useState({
    show: false,
    title: '',
    link: null
  });

  const [backupModal, setBackupModal] = useState(false);
  const [backupSekolah, setBackupSekolah] = useState({ id: null, name: '' });
  const [restoreModal, setRestoreModal] = useState(false);
  const [restoreSekolah, setRestoreSekolah] = useState({ id: null, name: '' });

  const getDatas = useCallback(async (page, search, append) => {
    if (inFlightRef.current) {
      rerunNeededRef.current = true;
      pendingFetchRef.current = { page, search, append };
      return;
    }
    pendingFetchRef.current = { page, search, append };
    inFlightRef.current = true;
    try {
      const res = await axios.get(`/superadmin/sekolahs?search=${encodeURIComponent(search || '')}&page=${page}&size=${filters.size}`);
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
    setStatus((s) => ({
      ...s,
      loaded: true,
      error: apiErrorMessage(err, 'Gagal memproses data')
    }));
    setForm((f) => ({ ...f, show: false }));
    setDestroy((d) => ({ ...d, show: false }));
    setTimeout(() => {
      setStatus((s) => ({ ...s, error: null }));
    }, 3000);
  };

  const successResponse = (res) => {
    setStatus((s) => ({ ...s, success: res.data?.message ?? 'Berhasil' }));
    setForm((f) => ({ ...f, show: false }));
    setDestroy((d) => ({ ...d, show: false }));
    setBackupModal(false);
    setRestoreModal(false);
    setDatas(null);
    setFilters((p) => ({ ...p, page: 0 }));
    setStatus((s) => ({ ...s, loaded: false }));
    setReloadTick((t) => t + 1);
    setTimeout(() => {
      setStatus((s) => ({ ...s, success: null }));
    }, 3000);
  };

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
      }, 700));
    }
  };

  return (
    <Auth title='Superadmin: Sekolah' success={status.success} error={status.error}>
      <BackupSekolahModal
        open={backupModal}
        onClose={() => setBackupModal(false)}
        sekolahName={backupSekolah?.name}
        downloadUrl={backupSekolah?.id ? `/superadmin/sekolahs/${backupSekolah.id}/backup` : null}
        defaultInclude={initInclude}
        onSuccess={(msg) => {
          setStatus((s) => ({ ...s, success: msg }));
          setTimeout(() => setStatus((s) => ({ ...s, success: null })), 3000);
        }}
        onError={(msg) => {
          setStatus((s) => ({ ...s, error: msg }));
          setTimeout(() => setStatus((s) => ({ ...s, error: null })), 4000);
        }}
      />

      <RestoreSekolahModal
        open={restoreModal}
        onClose={() => setRestoreModal(false)}
        sekolahName={restoreSekolah?.name}
        restoreUrl={restoreSekolah?.id ? `/superadmin/sekolahs/${restoreSekolah.id}/restore` : null}
        defaultInclude={initInclude}
        canOverrideSchool={true}
        onSuccess={(msg) => {
          successResponse({ data: { message: msg } });
        }}
        onError={(msg) => {
          setStatus((s) => ({ ...s, error: msg }));
          setTimeout(() => setStatus((s) => ({ ...s, error: null })), 4000);
        }}
      />

      <Form
        open={form.show}
        onClose={() => {
          form.show = false;
          setForm({ ...form });
        }}
        data={form.data}
        onSubmit={successResponse}
        title={form.title}
      />

      <DeleteModal
        open={destroy.show}
        onClose={() => {
          destroy.show = false;
          setDestroy({ ...destroy });
        }}
        onSubmit={successResponse}
        onError={errorResponse}
        text={destroy.title}
        url={destroy.link}
      />

      <div className='flex flex-col gap-4'>
        <PageToolbar
          left={
            <Button
              type='button'
              size='sm'
              onClick={() => {
                form.data = initForm;
                form.title = 'Sekolah Baru';
                form.show = true;
                setForm({ ...form });
              }}
            >
              Tambah Sekolah
            </Button>
          }
          right={<div className='w-full sm:w-72'>
            <Input type='search' placeholder='Cari sekolah ...' onChange={searchData} />
          </div>}
        />

        <TableCard
          loading={!status.loaded}
          empty={!datas?.datas?.length}
          emptyTitle='Belum ada sekolah'
          emptyDescription='Silakan tambahkan sekolah baru atau ubah pencarian.'
        >
          <InfiniteScroll
            dataLength={Array.isArray(datas?.datas) ? datas.datas.length : 0}
            next={fetchMore}
            hasMore={(Array.isArray(datas?.datas) ? datas.datas.length : 0) < (Number(datas?.totalItems) || 0)}
            scrollableTarget='app-scroll-container'
            className='w-full'
            loader={<div className='flex justify-center p-3'><Loader2 className='h-5 w-5 animate-spin' /></div>}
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
                  header: 'Nama Sekolah',
                  cardTitle: true,
                  cellClassName: 'whitespace-nowrap',
                  cell: (v) => <span className='font-medium text-slate-800'>{v.name}</span>,
                },
                {
                  key: 'users',
                  header: 'User',
                  headClassName: 'whitespace-nowrap',
                  cellClassName: 'whitespace-nowrap text-slate-600',
                  cell: (v) => {
                    const operatorCount = Number(v.operatorCount) || 0;
                    const penilaiCount = Number(v.penilaiCount) || 0;
                    return (
                      <div className='flex flex-wrap gap-1'>
                        <Badge variant='secondary' className='whitespace-nowrap'>OP: {operatorCount}</Badge>
                        <Badge variant='outline' className='whitespace-nowrap'>PN: {penilaiCount}</Badge>
                      </div>
                    );
                  },
                },
                {
                  key: 'kuota',
                  header: 'Kuota',
                  headClassName: 'whitespace-nowrap',
                  cellClassName: 'whitespace-nowrap text-slate-600',
                  cell: (v) => {
                    const max = Number(v.maxStorageBytes) || 0;
                    return max > 0 ? formatBytes(max) : 'Tidak dibatasi';
                  },
                },
                {
                  key: 'terpakai',
                  header: 'Terpakai',
                  headClassName: 'whitespace-nowrap',
                  cellClassName: 'whitespace-nowrap text-slate-600',
                  cell: (v) => {
                    const max = Number(v.maxStorageBytes) || 0;
                    const used = Number(v.storageUsedBytes) || 0;
                    const percent = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
                    return (
                      <div className='flex flex-col'>
                        <span>{formatBytes(used)}</span>
                        {max > 0 && <span className='text-xs text-slate-500'>{percent}%</span>}
                      </div>
                    );
                  },
                },
                {
                  key: 'kelola',
                  header: 'Kelola',
                  headClassName: 'whitespace-nowrap',
                  cardAction: true,
                  cell: (v) => (
                    <Button
                      size='sm'
                      onClick={() => {
                        const sid = String(v.id);
                        localStorage.setItem('activeSekolahId', sid);
                        localStorage.setItem('activeSekolahName', String(v.name || ''));
                        axios.defaults.headers.common['X-Sekolah-Id'] = sid;
                        navigate('/');
                      }}
                    >
                      Kelola
                    </Button>
                  ),
                },
                {
                  key: 'backup',
                  header: 'Backup',
                  headClassName: 'whitespace-nowrap',
                  cardAction: true,
                  cell: (v) => (
                    <div className='flex flex-wrap gap-1'>
                      <Button
                        size='sm'
                        disabled={false}
                        onClick={() => openBackup(v)}
                      >
                        Backup
                      </Button>
                      <Button
                        size='sm'
                        variant='destructive'
                        disabled={false}
                        onClick={() => openRestore(v)}
                      >
                        Restore
                      </Button>
                    </div>
                  ),
                },
                {
                  key: 'actions',
                  header: <span className='sr-only'>Aksi</span>,
                  cardAction: true,
                  cell: (v) => (
                    <div className='flex justify-end gap-1'>
                      <Button
                        variant='ghost'
                        size='icon-sm'
                        aria-label={`Edit ${v.name}`}
                        onClick={() => {
                          const max = Number(v.maxStorageBytes) || 0;
                          form.data = {
                            ...initForm,
                            id: v.id,
                            name: v.name,
                            maxStorageMb: max > 0 ? Math.round(max / (1024 * 1024)) : 0
                          };
                          form.show = true;
                          form.title = `Ubah Sekolah ${v.name}`;
                          setForm({ ...form });
                        }}
                      >
                        <Pencil className='h-4 w-4' />
                      </Button>
                      <Button
                        variant='ghost'
                        size='icon-sm'
                        aria-label={`Hapus ${v.name}`}
                        onClick={() => {
                          destroy.link = `/superadmin/sekolahs/${v.id}`;
                          destroy.title = v.name;
                          destroy.show = true;
                          setDestroy({ ...destroy });
                        }}
                      >
                        <Trash2 className='h-4 w-4' />
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          </InfiniteScroll>
        </TableCard>
      </div>
    </Auth>
  );
}
