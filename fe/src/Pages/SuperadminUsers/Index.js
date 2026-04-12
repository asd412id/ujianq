import axios from 'axios';
import { Button, Spinner, Table, TextInput } from 'flowbite-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HiOfficeBuilding, HiPencil, HiTrash } from 'react-icons/hi';
import { useNavigate } from 'react-router-dom';
import { useRecoilValue } from 'recoil';
import InfiniteScroll from 'react-infinite-scroll-component';
import DeleteModal from '../../components/DeleteModal';
import TableCard from '../../components/TableCard';
import Auth from '../../layouts/Auth';
import { userDataAtom } from '../../recoil/atom/userAtom';
import Form from './Form';

export default function Index() {
  const userData = useRecoilValue(userDataAtom);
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
    email: '',
    role: 'OPERATOR',
    sekolahId: null,
    sekolah: null,
    password: '',
    confirm_password: ''
  };

  const [form, setForm] = useState({
    show: false,
    title: 'Edit User',
    data: initForm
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
      const res = await axios.get(`/superadmin/users?search=${encodeURIComponent(search || '')}&page=${page}&size=${filters.size}`);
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
  }, [filters.size]);

  useEffect(() => {
    const append = filters.page > 0;
    getDatas(filters.page, filters.search, append);
  }, [filters.page, filters.search, reloadTick, getDatas]);

  const enterSekolah = (sekolah) => {
    const sid = sekolah?.id != null ? String(sekolah.id) : '';
    if (!sid) return;
    localStorage.setItem('activeSekolahId', sid);
    localStorage.setItem('activeSekolahName', String(sekolah?.name || ''));
    axios.defaults.headers.common['X-Sekolah-Id'] = sid;
    axios.defaults.headers.common['x-sekolah-id'] = sid;
    navigate('/');
  };

  const errorResponse = (err) => {
    setStatus((s) => ({ ...s, error: err.response?.data?.message ?? 'Gagal memproses data' }));
    setForm((f) => ({ ...f, show: false }));
    setDestroy((d) => ({ ...d, show: false }));
    setTimeout(() => {
      setStatus((s) => ({ ...s, error: null }));
    }, 3000);
  };

  const successResponse = (res) => {
    setStatus((s) => ({ ...s, success: res?.data?.message || 'Berhasil menyimpan data', error: null }));
    setForm((f) => ({ ...f, show: false }));
    setDestroy((d) => ({ ...d, show: false }));
    setDatas(null);
    setFilters((p) => ({ ...p, page: 0 }));
    setStatus((s) => ({ ...s, loaded: false }));
    setReloadTick((t) => t + 1);
    setTimeout(() => {
      setStatus((s) => ({ ...s, success: null }));
    }, 2500);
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
    <Auth
      title='Superadmin: User Sekolah'
      success={status.success}
      error={status.error}
      breadcrumb={[{ label: 'Superadmin: Sekolah', to: '/superadmin/sekolah' }, { label: 'User Sekolah' }]}
    >
      <Form
        open={form.show}
        title={form.title}
        data={form.data}
        onClose={() => setForm((f) => ({ ...f, show: false }))}
        onSubmit={successResponse}
      />

      <DeleteModal
        open={destroy.show}
        onClose={() => setDestroy((d) => ({ ...d, show: false }))}
        onSubmit={successResponse}
        onError={errorResponse}
        text={destroy.title}
        url={destroy.link}
      />

      <div className='flex flex-col gap-4'>
        <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
          <div className='text-sm font-semibold text-slate-600'>
            {userData?.role === 'SUPERADMIN' ? 'Daftar semua user operator/penilai lintas sekolah.' : 'Daftar user.'}
          </div>
          <div className='flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:justify-end'>
            <Button
              type='button'
              size='sm'
              onClick={() => {
                form.data = { ...initForm };
                form.title = 'Tambah User';
                form.show = true;
                setForm({ ...form });
              }}
            >
              Tambah User
            </Button>
            <div className='w-full sm:w-72'>
              <TextInput
                type='search'
                placeholder='Cari nama/email/sekolah/role ...'
                size='sm'
                onChange={searchData}
              />
            </div>
          </div>
        </div>

        <TableCard
          loading={!status.loaded}
          empty={!(Array.isArray(datas?.datas) && datas.datas.length)}
          emptyTitle='Belum ada user'
          emptyDescription='Data user belum tersedia atau pencarian tidak menemukan hasil.'
        >
          <InfiniteScroll
            dataLength={Array.isArray(datas?.datas) ? datas.datas.length : 0}
            next={fetchMore}
            hasMore={(Array.isArray(datas?.datas) ? datas.datas.length : 0) < (Number(datas?.totalItems) || 0)}
            scrollableTarget='app-scroll-container'
            className='w-full'
            loader={<div className='flex justify-center p-3'><Spinner /></div>}
          >
            <Table hoverable={true} className='w-full'>
              <Table.Head>
                <Table.HeadCell>No.</Table.HeadCell>
                <Table.HeadCell>Nama</Table.HeadCell>
                <Table.HeadCell>Email</Table.HeadCell>
                <Table.HeadCell>Role</Table.HeadCell>
                <Table.HeadCell>Sekolah</Table.HeadCell>
                <Table.HeadCell>
                  <span className='sr-only'>Aksi</span>
                </Table.HeadCell>
              </Table.Head>
              <Table.Body className='divide-y'>
                {(Array.isArray(datas?.datas) ? datas.datas : []).map((v, i) => {
                  const sekolah = v?.sekolah;
                  const hasSekolah = Boolean(sekolah?.id);
                  const rowNo = (Number(datas?.currentPage) || 0) * (Number(filters.size) || 20) + i + 1;
                  return (
                    <Table.Row className='bg-white/60 dark:border-gray-700 dark:bg-gray-800' key={v.id || i}>
                      <Table.Cell>{rowNo}.</Table.Cell>
                      <Table.Cell className='whitespace-nowrap font-medium text-slate-800'>
                        {v.name}
                      </Table.Cell>
                      <Table.Cell className='text-slate-600'>{v.email}</Table.Cell>
                      <Table.Cell className='whitespace-nowrap text-slate-600'>{v.role}</Table.Cell>
                      <Table.Cell className='whitespace-nowrap text-slate-600'>
                        {sekolah?.name || '-'}
                      </Table.Cell>
                      <Table.Cell>
                        <div className='flex justify-end gap-1 whitespace-nowrap'>
                          <Button
                            className='py-1 px-0'
                            pill={true}
                            size='xs'
                            color='warning'
                            title='Edit / Assign'
                            onClick={() => {
                              form.data = {
                                ...initForm,
                                id: v.id,
                                name: v.name || '',
                                email: v.email || '',
                                role: v.role || 'OPERATOR',
                                sekolahId: sekolah?.id || null,
                                sekolah: sekolah || null,
                                password: '',
                                confirm_password: ''
                              };
                              form.title = `Edit User: ${v.name}`;
                              form.show = true;
                              setForm({ ...form });
                            }}
                          >
                            <HiPencil className='w-3 h-3' />
                          </Button>
                          <Button
                            className='py-1 px-0'
                            pill={true}
                            size='xs'
                            color='failure'
                            title='Hapus'
                            onClick={() => {
                              destroy.link = `/superadmin/users/${v.id}`;
                              destroy.title = v.name;
                              destroy.show = true;
                              setDestroy({ ...destroy });
                            }}
                          >
                            <HiTrash className='w-3 h-3' />
                          </Button>
                          <Button
                            size='xs'
                            color='info'
                            disabled={!hasSekolah}
                            onClick={() => enterSekolah(sekolah)}
                            title={hasSekolah ? 'Masuk mode kelola untuk sekolah ini' : 'User ini tidak terikat sekolah'}
                          >
                            <HiOfficeBuilding className='w-3 h-3 mr-1' />
                            Kelola Sekolah
                          </Button>
                        </div>
                      </Table.Cell>
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </Table>
          </InfiniteScroll>
        </TableCard>
      </div>
    </Auth>
  );
}
