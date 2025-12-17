import axios from 'axios';
import { Button, Dropdown, Spinner, Table, TextInput } from 'flowbite-react';
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { HiCloudDownload, HiCloudUpload, HiOutlineQuestionMarkCircle, HiPencil, HiTrash } from 'react-icons/hi';
import { FaIdCard } from 'react-icons/fa';
import InfiniteScroll from 'react-infinite-scroll-component';
import DeleteModal from '../../components/DeleteModal';
import TableCard from '../../components/TableCard';
import Auth from '../../layouts/Auth';
import Form from './Form';
import Excel from 'exceljs';
import { BsFileSpreadsheet, BsTrash2 } from 'react-icons/bs';
import { DropdownItem } from 'flowbite-react/lib/esm/components/Dropdown/DropdownItem';
import KartuPeserta from './KartuPeserta';
import { AiOutlineLogout } from 'react-icons/ai';
import MonitorConfirm from '../Jadwal/MonitorConfirm';
import { handleDownload } from '../../utils/Helpers';
import ConfirmModal from '../../components/ConfirmModal';
import SearchSelect from '../../components/SearchSelect';
import SafeHtml from '../../components/SafeHtml';

export default function Index() {
  const [datas, setDatas] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [status, setStatus] = useState({
    loaded: false,
    success: null,
    error: null,
  })
  const [loading, setLoading] = useState(false);
  const inFlightRef = useRef(false);
  const [tm, setTm] = useState(null)
  const [filters, setFilters] = useState({
    search: '',
    page: 0,
    size: 20
  })
  const [ruangs, setRuangs] = useState([]);
  const initForm = {
    id: null,
    name: '',
    username: '',
    password: '',
    jk: 'L',
    ruang: ''
  };
  const [form, setForm] = useState({
    show: false,
    title: 'Data Baru',
    data: initForm,
  });
  const [destroy, setDestroy] = useState({
    show: false,
    title: '',
    link: ''
  });
  const [destroyBatch, setDestroyBatch] = useState({
    show: false,
    ruang: '',
  })
  const uexcel = useRef(null);
  const [kartuPeserta, setkartuPeserta] = useState(false);
  const [confirm, setConfirm] = useState({
    show: false,
    text: '',
    url: ''
  })

  const errorResponse = useCallback((err) => {
    setStatus((s) => ({
      ...s,
      loaded: true,
      error: err.response?.data?.message ?? 'Gagal memproses data'
    }));
    setForm((f) => ({ ...f, show: false }));
    setDestroy((d) => ({ ...d, show: false }));
    setDestroyBatch((b) => ({ ...b, show: false }));
    setTimeout(() => {
      setStatus((s) => ({ ...s, error: null }));
    }, 3000);
  }, []);

  const getRuangs = useCallback(async () => {
    try {
      const res = await axios('/pesertas/ruangs');
      setRuangs(res.data);
    } catch (error) {
      errorResponse(error);
    }
  }, [errorResponse]);

  const getDatas = useCallback(async (page, search, append) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setLoading(true);
    try {
      const res = await axios.get(`/pesertas?search=${encodeURIComponent(search || '')}&page=${page}&size=${filters.size}`);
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
      setLoading(false);
      inFlightRef.current = false;
    }
  }, [filters.size]);

  useEffect(() => {
    const append = filters.page > 0;
    getDatas(filters.page, filters.search, append);
  }, [filters.page, filters.search, reloadTick, getDatas]);

  useEffect(() => {
    getRuangs();
  }, [getRuangs])

  

  const successResponse = (res) => {
    setStatus((s) => ({ ...s, success: res.data.message }));
    setForm((f) => ({ ...f, show: false }));
    setDestroy((d) => ({ ...d, show: false }));
    setDestroyBatch((b) => ({ ...b, show: false }));
    setDatas(null);
    setFilters((p) => ({ ...p, page: 0 }));
    setStatus((s) => ({ ...s, loaded: false }));
    setReloadTick((t) => t + 1);
    getRuangs();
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

  const importExcel = async (e) => {
    if (e.target.files[0] !== undefined) {
      status.loaded = false;
      setStatus({ ...status });
      const workbook = new Excel.Workbook();
      const reader = new FileReader();
      reader.readAsArrayBuffer(e.target.files[0]);
      reader.onload = async () => {
        const buffer = reader.result;
        try {
          const wb = await workbook.xlsx.load(buffer);
          const sheet = wb.getWorksheet('Peserta');
          const dp = [];
          for (let i = 1; i <= sheet.rowCount; i++) {
            if (i > 1) {
              const row = sheet.getRow(i);
              const val = {
                username: String(row.getCell('B').text),
                name: String(row.getCell('C').text),
                jk: String(row.getCell('D').text),
                password: String(row.getCell('E').text),
                ruang: String(row.getCell('F').text)
              };
              dp.push(val);
            }
          }
          uexcel.current.value = ''
          saveImported(dp);
        } catch (error) {
          uexcel.current.value = ''
          status.error = 'Format file excel tidak dikenali!';
          status.loaded = true;
          setStatus({ ...status });
          setTimeout(() => {
            status.error = null;
            setStatus({ ...status });
          }, 3000);
        }
      }
    }
  }

  const saveImported = async (data) => {
    try {
      const res = await axios.post('/pesertas/import', data, {
        timeout: 180000
      });
      status.loaded = true;
      setStatus({ ...status });
      successResponse(res);
    } catch (error) {
      status.loaded = true;
      setStatus({ ...status });
      errorResponse(error);
    }
  }

  const downloadKartu = () => {
    setkartuPeserta(true);
  }

  const destroyAll = async () => {
    try {
      const res = await axios.delete(`/pesertas/all?ruang=${destroyBatch.ruang}`);
      successResponse(res);
    } catch (error) {
      errorResponse(error);
    }
  }

  return (
    <Auth title={`Daftar Peserta`} success={status.success} error={status.error}>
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

      <ConfirmModal
        open={destroyBatch.show}
        accept='Ya, Saya Yakin'
        reject='Tidak'
        onClose={() => {
          destroyBatch.show = false;
          destroyBatch.ruang = '';
          setDestroyBatch({ ...destroyBatch });
        }}
        onSubmit={destroyAll}>
        <div className="mb-5">
          <HiOutlineQuestionMarkCircle className="mx-auto mb-4 h-14 w-14 text-red-600 dark:text-red-200" />
          <h3 className="mb-3 text-lg font-normal text-gray-500 dark:text-gray-400">
            Anda yakin ingin menghapus data peserta pada ruangan ini?
          </h3>
          <div className="flex justify-center">
            <div className="w-48 text-left">
              <SearchSelect value={destroyBatch?.ruang ? { id: destroyBatch?.ruang, text: destroyBatch?.ruang } : { id: '', text: 'Semua Ruang' }} options={[{ id: '', text: 'Semua Ruang' }, ...ruangs.map(v => { return { id: v, text: v } })]} placeholder='Pilih Ruang' onChange={e => {
                destroyBatch.ruang = e.id;
                setDestroyBatch({ ...destroyBatch });
              }} />
            </div>
          </div>
        </div>
      </ConfirmModal>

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

      <KartuPeserta
        open={kartuPeserta}
        onClose={() => setkartuPeserta(false)}
      />

      <div className="flex flex-col gap-4">
        <div className="relative z-20 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between overflow-visible">
          <div className="flex flex-col md:flex-row flex-wrap gap-2">
            <Button type='button' size={`sm`}
              onClick={() => {
                form.data = initForm;
                form.title = 'Data Baru';
                form.show = true;
                setForm({ ...form });
              }} disabled={!status.loaded}>Tambah Data</Button>
            {datas?.datas?.length > 0 &&
              <>
                <Button type='button' size={`sm`} color='purple' onClick={() => downloadKartu()} disabled={!status.loaded}><FaIdCard className='w-4 h-4 mr-1' /> Download Kartu</Button>
                <Button type='button' size={`sm`} color='failure' onClick={() => {
                  destroyBatch.show = true;
                  destroyBatch.ruang = '';
                  setDestroyBatch({ ...destroyBatch });
                }} disabled={!status.loaded}><BsTrash2 className='w-4 h-4 mr-1' /> Hapus Semua</Button>
                <Button type='button' size={`sm`} color='success' onClick={() => {
                  confirm.text = `Yakin ingin mereset login semua peserta?`;
                  confirm.url = `/pesertas/reset`
                  confirm.show = true;
                  setConfirm({ ...confirm });
                }} disabled={!status.loaded}><AiOutlineLogout className='w-4 h-4 mr-1' /> Reset Login</Button>
              </>
            }
            <Dropdown
              size={'sm'}
              color='gray'
              label={<div className='flex items-center text-green-600'><BsFileSpreadsheet className='w-4 h-4 mr-1' /> Excel</div>}
            >
              <DropdownItem icon={HiCloudDownload} onClick={e => handleDownload('/assets/template_peserta.xlsx', 'DATA PESERTA UJIAN.xlsx')}>
                Download Template Excel
              </DropdownItem>
              <DropdownItem icon={HiCloudUpload}
                onClick={() => {
                  uexcel.current.click();
                }} disabled={!status.loaded}>
                Impor Excel
              </DropdownItem>
            </Dropdown>
            <input type="file" ref={uexcel} className='hidden' accept='.xls,.xlsx,.ods' onChange={importExcel} />
          </div>
          <div className="w-full lg:w-72">
            <TextInput type='search' placeholder='Cari data ...' size={`sm`} onChange={searchData}
            />
          </div>
        </div>

        <TableCard
          loading={!status.loaded || loading}
          empty={!datas?.datas?.length}
          emptyTitle='Belum ada peserta'
          emptyDescription='Tambahkan peserta baru atau impor dari Excel.'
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
                    Nama
                  </Table.HeadCell>
                  <Table.HeadCell>
                    Username
                  </Table.HeadCell>
                  <Table.HeadCell>
                    Jenis Kelamin
                  </Table.HeadCell>
                  <Table.HeadCell>
                    Ruang
                  </Table.HeadCell>
                  <Table.HeadCell>
                    <span className="sr-only">
                      Edit
                    </span>
                  </Table.HeadCell>
                </Table.Head>
                <Table.Body className="divide-y">
                  {datas?.datas.length && datas?.datas.map((v, i) => {
                    return <Table.Row className="bg-white/60 dark:border-gray-700 dark:bg-gray-800" key={v.id}>
                      <Table.Cell>
                        {i + 1}.
                      </Table.Cell>
                      <Table.Cell className="whitespace-nowrap font-medium text-slate-800">
                        {v.name}
                      </Table.Cell>
                      <Table.Cell>
                        <span className='text-slate-600'>{v.username}</span>
                      </Table.Cell>
                      <Table.Cell>
                        {v.jk === 'L' ? 'Laki-Laki' : 'Perempuan'}
                      </Table.Cell>
                      <Table.Cell>
                        {v.ruang}
                      </Table.Cell>
                      <Table.Cell>
                        <div className="flex justify-end gap-1 whitespace-nowrap">
                          {v.token !== null &&
                            <Button className='py-1 px-0' pill={true} size={`xs`} color='purple' title='Reset Login'
                              onClick={() => {
                                confirm.text = `Yakin ingin mereset login<br/><b>${v.name}</b>?<br/>Peserta akan logout dari perangkat!`;
                                confirm.url = `/pesertas/${v.id}/reset`
                                confirm.show = true;
                                setConfirm({ ...confirm });
                              }}><AiOutlineLogout className='w-3 h-3' /></Button>
                          }
                          <Button className='py-1 px-0' pill={true} size={`xs`} color='warning' title='Edit'
                            onClick={() => {
                              form.data = { ...initForm, ...v };
                              form.show = true;
                              form.title = `Ubah Data ${v.name}`;
                              setForm({ ...form });
                            }}><HiPencil className='w-3 h-3' /></Button>
                          <Button className='py-1 px-0' pill={true} size={`xs`} color='failure' title='Hapus'
                            onClick={() => {
                              destroy.link = `/pesertas/${v.id}`;
                              destroy.title = v.name;
                              destroy.show = true;
                              setDestroy({ ...destroy });
                            }}><HiTrash className='w-3 h-3' /></Button>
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
