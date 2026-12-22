import axios from 'axios';
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { HiCloudDownload, HiCloudUpload, HiOutlineQuestionMarkCircle } from 'react-icons/hi';
import { Loader2, Pencil, Trash2, RotateCcw, CreditCard } from 'lucide-react';
import InfiniteScroll from 'react-infinite-scroll-component';
import DeleteModal from '../../components/DeleteModal';
import TableCard from '../../components/TableCard';
import Auth from '../../layouts/Auth';
import Form from './Form';
import Excel from 'exceljs';
import { BsFileSpreadsheet, BsTrash2 } from 'react-icons/bs';
import KartuPeserta from './KartuPeserta';
import MonitorConfirm from '../Jadwal/MonitorConfirm';
import { handleDownload, escapeHtml } from '../../utils/Helpers';
import ConfirmModal from '../../components/ConfirmModal';
import SearchSelect from '../../components/SearchSelect';
import SafeHtml from '../../components/SafeHtml';
import PageToolbar from '../../components/PageToolbar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import DataTable from '../../components/DataTable';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '../../components/ui/dropdown-menu';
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
      error: apiErrorMessage(err)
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
    if (inFlightRef.current) {
      rerunNeededRef.current = true;
      pendingFetchRef.current = { page, search, append };
      return;
    }
    pendingFetchRef.current = { page, search, append };
    inFlightRef.current = true;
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
      setStatus((s) => ({ ...s, loaded: false }));
      const workbook = new Excel.Workbook();
      const reader = new FileReader();
      reader.readAsArrayBuffer(e.target.files[0]);
      reader.onload = async () => {
        const buffer = reader.result;
        try {
          const wb = await workbook.xlsx.load(buffer);
          const sheet = wb.getWorksheet('Peserta');
          const dp = [];
          const maxRows = 5000;
          for (let i = 2; i <= Math.min(sheet.rowCount, maxRows + 1); i++) {
            const row = sheet.getRow(i);
            dp.push({
              username: String(row.getCell('B').text),
              name: String(row.getCell('C').text),
              jk: String(row.getCell('D').text),
              password: String(row.getCell('E').text),
              ruang: String(row.getCell('F').text)
            });
          }
          uexcel.current.value = ''
          saveImported(dp);
        } catch (error) {
          uexcel.current.value = ''
          setStatus((s) => ({ ...s, error: 'Format file excel tidak dikenali!', loaded: true }));
          setTimeout(() => {
            setStatus((s) => ({ ...s, error: null }));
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
      setStatus((s) => ({ ...s, loaded: true }));
      successResponse(res);
    } catch (error) {
      setStatus((s) => ({ ...s, loaded: true }));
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

      <ConfirmModal
        open={destroyBatch.show}
        accept='Ya, Saya Yakin'
        reject='Tidak'
        onClose={() => setDestroyBatch({ show: false, ruang: '' })}
        onSubmit={destroyAll}>
        <div className="mb-5">
          <HiOutlineQuestionMarkCircle className="mx-auto mb-4 h-14 w-14 text-red-600" />
          <h3 className="mb-3 text-lg font-normal text-muted-foreground">
            Anda yakin ingin menghapus data peserta pada ruangan ini?
          </h3>
          <div className="flex justify-center">
            <div className="w-48 text-left">
              <SearchSelect value={destroyBatch?.ruang ? { id: destroyBatch?.ruang, text: destroyBatch?.ruang } : { id: '', text: 'Semua Ruang' }} options={[{ id: '', text: 'Semua Ruang' }, ...ruangs.map(v => { return { id: v, text: v } })]} placeholder='Pilih Ruang' onChange={e => {
                setDestroyBatch((b) => ({ ...b, ruang: e.id }));
              }} />
            </div>
          </div>
        </div>
      </ConfirmModal>

      <MonitorConfirm
        open={confirm.show}
        url={confirm.url}
        onError={errorResponse}
        onClose={() => setConfirm({ show: false, text: '', url: '' })}
        onSubmit={(e) => {
          setConfirm({ show: false, text: '', url: '' });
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
        <PageToolbar className='relative z-20'
          left={<>
            <Button type='button' size='sm'
              onClick={() => {
                setForm({ data: initForm, title: 'Data Baru', show: true });
              }} disabled={!status.loaded}>Tambah Data</Button>
            {datas?.datas?.length > 0 &&
              <>
                <Button type='button' size='sm' variant='secondary' onClick={() => downloadKartu()} disabled={!status.loaded}><CreditCard /> Download Kartu</Button>
                <Button type='button' size='sm' variant='destructive' onClick={() => {
                  setDestroyBatch({ show: true, ruang: '' });
                }} disabled={!status.loaded}><BsTrash2 /> Hapus Semua</Button>
                <Button type='button' size='sm' variant='success' onClick={() => {
                  setConfirm({ text: 'Yakin ingin mereset login semua peserta?', url: '/pesertas/reset', show: true });
                }} disabled={!status.loaded}><RotateCcw /> Reset Login</Button>
              </>
            }
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type='button' size='sm' variant='outline' className='text-success'><BsFileSpreadsheet /> Excel</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end'>
                <DropdownMenuItem onClick={() => handleDownload('/templates/template_peserta.xlsx', 'DATA PESERTA UJIAN.xlsx', (err) => errorResponse(err))}>
                  <HiCloudDownload /> Download Template Excel
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => { if (status.loaded) uexcel.current.click(); }}>
                  <HiCloudUpload /> Impor Excel
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <input type="file" ref={uexcel} className='hidden' accept='.xls,.xlsx,.ods' onChange={importExcel} />
          </>}
          right={<Input type='search' className='w-full sm:w-72' placeholder='Cari data ...' onChange={searchData} />}
        />

        <TableCard
          loading={!status.loaded}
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
                    key: 'username',
                    header: 'Nomor Peserta',
                    cell: (v) => <span className='text-muted-foreground'>{v.username}</span>,
                  },
                  {
                    key: 'jk',
                    header: 'Jenis Kelamin',
                    cell: (v) => v.jk === 'L' ? 'Laki-Laki' : 'Perempuan',
                  },
                  {
                    key: 'ruang',
                    header: 'Ruang',
                    cell: (v) => v.ruang,
                  },
                  {
                    key: 'actions',
                    header: <span className="sr-only">Aksi</span>,
                    cardAction: true,
                    cell: (v) => (
                      <div className="flex justify-end gap-1">
                        {v.token !== null &&
                          <Button variant='ghost' size='icon-sm' aria-label='Reset login peserta' title='Reset Login'
                            onClick={() => {
                              setConfirm({ text: `Yakin ingin mereset login<br/><b>${escapeHtml(v.name)}</b>?<br/>Peserta akan logout dari perangkat!`, url: `/pesertas/${v.id}/reset`, show: true });
                            }}><RotateCcw /></Button>
                        }
                        <Button variant='ghost' size='icon-sm' aria-label='Ubah data' title='Ubah'
                          onClick={() => {
                            setForm({ data: { ...initForm, ...v }, show: true, title: `Ubah Data ${v.name}` });
                          }}><Pencil /></Button>
                        <Button variant='ghost' size='icon-sm' aria-label='Hapus data' title='Hapus'
                          onClick={() => {
                            setDestroy({ link: `/pesertas/${v.id}`, title: v.name, show: true });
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
