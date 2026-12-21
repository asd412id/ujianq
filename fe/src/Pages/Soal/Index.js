import axios from 'axios';
import { Button, Spinner, Table, TextInput } from 'flowbite-react';
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { GiNotebook } from 'react-icons/gi';
import { HiEye, HiPencil, HiTrash } from 'react-icons/hi';
import InfiniteScroll from 'react-infinite-scroll-component';
import { Link, useParams } from 'react-router-dom';
import { useRecoilValue } from 'recoil';
import DeleteModal from '../../components/DeleteModal';
import TableCard from '../../components/TableCard';
import Auth from '../../layouts/Auth';
import { userDataAtom } from '../../recoil/atom/userAtom';
import DaftarSoal from './DaftarSoal';
import Form from './Form';

export default function Index() {
  const { katid } = useParams();
  const userData = useRecoilValue(userDataAtom);
  const [datas, setDatas] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [title, setTitle] = useState('...');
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
      const res = await axios.get(`/soal-kategories/${katid}`);
      setTitle(res.data.name);
    } catch (error) {
      errorResponse('Tidak dapat memuat data: ' + (error?.response?.data?.message || error.message));
    }
  }, [errorResponse, katid]);

  const getDatas = useCallback(async (page, search, append) => {
    if (inFlightRef.current) return;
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
        error: err.response?.data?.message ?? 'Tidak dapat memuat data'
      }));
    } finally {
      inFlightRef.current = false;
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
        <div className={`flex flex-col gap-3 sm:flex-row sm:items-center ` + (operatorLike ? 'sm:justify-between' : 'sm:justify-end')}>
          {operatorLike && (
            <div className="flex flex-wrap items-center gap-2">
              <Button type='button' size={`sm`}
                onClick={() => {
                  form.data = initForm;
                  form.title = 'Data Baru';
                  form.show = true;
                  setForm({ ...form });
                }}>Tambah Data</Button>
            </div>
          )}
          <div className="w-full sm:w-72">
            <TextInput type='search' placeholder='Cari data ...' size={`sm`} onChange={searchData}
            />
          </div>
        </div>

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
            loader={<div className='flex justify-center p-3'><Spinner /></div>}
          >
            <Table hoverable={true} className='w-full'>
              <Table.Head>
                <Table.HeadCell>
                  No.
                </Table.HeadCell>
                <Table.HeadCell>
                  Soal
                </Table.HeadCell>
                <Table.HeadCell>
                  Deskripsi
                </Table.HeadCell>
                <Table.HeadCell>
                  Mata Pelajaran
                </Table.HeadCell>
                <Table.HeadCell>
                  Jumlah Soal
                </Table.HeadCell>
                <Table.HeadCell>
                  <span className="sr-only">
                    Edit
                  </span>
                </Table.HeadCell>
              </Table.Head>
              <Table.Body className="divide-y">
                {(Array.isArray(datas?.datas) ? datas.datas : []).map((v, i) => {
                  return <Table.Row className="bg-white/60 dark:border-gray-700 dark:bg-gray-800" key={v.id}>
                    <Table.Cell className="whitespace-nowrap">
                      {i + 1}.
                    </Table.Cell>
                    <Table.Cell className="whitespace-nowrap">
                      <span className='font-medium text-slate-800'>{v.name}</span>
                    </Table.Cell>
                    <Table.Cell>
                      <span className='text-slate-600'>{v.desc}</span>
                    </Table.Cell>
                    <Table.Cell>
                      {v.mapel?.name}
                    </Table.Cell>
                    <Table.Cell>
                      {v.soal_count}
                    </Table.Cell>
                    <Table.Cell>
                      <div className="flex justify-end gap-1 whitespace-nowrap">
                        <Link to={`/soal/${katid}/${v.id}`}>
                          <Button className='py-1 px-0' pill={true} size={`xs`} color='info' title='Daftar Soal'>
                            <GiNotebook className='w-3 h-3' />
                          </Button>
                        </Link>
                        <Button className='py-1 px-0' pill={true} size={`xs`} color='purple' title='Detail Soal'
                          onClick={() => {
                            setDaftarSoal({ show: true, data: { ...v, soalKategoryId: katid } });
                          }}><HiEye className='w-3 h-3' /></Button>
                        {operatorLike &&
                          <>
                            <Button className='py-1 px-0' pill={true} size={`xs`} color='warning' title='Edit'
                              onClick={() => {
                                form.data = { ...initForm, ...v };
                                form.show = true;
                                form.title = `Ubah Data ${v.name}`;
                                setForm({ ...form });
                              }}><HiPencil className='w-3 h-3' /></Button>
                            <Button className='py-1 px-0' pill={true} size={`xs`} color='failure' title='Hapus'
                              onClick={() => {
                                destroy.link = `/soals/${katid}/${v.id}`;
                                destroy.title = v.name;
                                destroy.show = true;
                                setDestroy({ ...destroy });
                              }}><HiTrash className='w-3 h-3' /></Button>
                          </>
                        }
                      </div>
                    </Table.Cell>
                  </Table.Row>
                })}
              </Table.Body>
            </Table>
          </InfiniteScroll>
        </TableCard>
      </div>
    </Auth>
  )
}
