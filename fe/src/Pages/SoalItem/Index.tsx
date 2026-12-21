import axios from 'axios';
import ExcelJS from 'exceljs';
import { Button, Dropdown, Spinner, Table, TextInput } from 'flowbite-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FcViewDetails } from 'react-icons/fc';
import { HiCloudDownload, HiCloudUpload, HiPencil, HiTrash } from 'react-icons/hi';
import InfiniteScroll from 'react-infinite-scroll-component';
import { useParams } from 'react-router-dom';
import striptags from 'striptags';
import { shortText } from "limit-text-js";
import DeleteModal from '../../components/DeleteModal';
import TableCard from '../../components/TableCard';
import Auth from '../../layouts/Auth';
import Form from './Form';
import View from './View';
import DaftarSoal from '../Soal/DaftarSoal';
import { BsFileSpreadsheet, BsFileWord } from 'react-icons/bs';
import { DropdownItem } from 'flowbite-react/lib/esm/components/Dropdown/DropdownItem';
import { alphabetRange, excelRichTexttoHtml, extractImageFromExcel, handleDownload, sprintf } from '../../utils/Helpers';
import md5 from 'md5';
import SafeHtml from '../../components/SafeHtml';

export default function Index() {
  const { katid, soalid } = useParams();
  const [datas, setDatas] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [title, setTitle] = useState('...');
  const [kategoriTitle, setKategoriTitle] = useState('...');
  const [status, setStatus] = useState({
    loaded: false,
    disabled: false,
    success: null,
    error: null,
  })
  const inFlightRef = useRef(false);
  const [view, setView] = useState({
    show: false,
    data: {},
    loading: false,
  })
  const [daftarSoal, setDaftarSoal] = useState({
    show: false,
    data: null
  })
  const [tm, setTm] = useState(null)
  const [filters, setFilters] = useState({
    search: '',
    page: 0,
    size: 20
  })
  const initForm = useMemo(() => {
    return {
      id: null,
      type: 'PG',
      num: 1,
      text: '',
      bobot: 1,
      labels: [],
      options: [],
      relations: [],
      corrects: {},
      answer: '',
      assets: [],
      shuffle: false,
      soalId: soalid
    };
  }, [soalid]);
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
const uexcel = useRef(null);
  const udoc = useRef(null);

  const isWhiteFill = (fill) => {
    if (!fill?.fgColor) return false;
    const argb = fill.fgColor.argb;
    if (argb === 'FFFFFFFF') return true; // white in ARGB format
    const isThemeWhite = fill.fgColor.theme === 1 && fill.fgColor.tint === 0;
    return isThemeWhite;
  };

  const getSoalItem = useCallback(async (id) => {
    const res = await axios.get(`/soal-items/${soalid}/${id}`);
    return res.data;
  }, [soalid]);

  const errorResponse = useCallback((err) => {
    setStatus((s) => ({
      ...s,
      loaded: true,
      disabled: false,
      error: err.response?.data?.message ?? 'Gagal memproses data'
    }));
    setForm((f) => ({ ...f, show: false, data: initForm }));
    setDestroy((d) => ({ ...d, show: false }));
    setDatas(null);
    setFilters((p) => ({ ...p, page: 0 }));
    setTimeout(() => {
      setStatus((s) => ({ ...s, error: null }));
    }, 3000);
  }, [initForm]);

  const loadSoal = useCallback(async () => {
    try {
      const res = await axios.get(`/soals/${katid}/${soalid}`);
      setTitle(`${res.data.name}${res.data.desc ? ' (' + res.data.desc + ')' : ''}`);
    } catch (error) {
      errorResponse('Tidak dapat memuat data: ' + (error?.response?.data?.message || error.message));
    }
  }, [errorResponse, katid, soalid]);

  const getDatas = useCallback(async (page, search, append) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const res = await axios.get(`/soal-items/${soalid}?search=${encodeURIComponent(search || '')}&page=${page}&size=${filters.size}`);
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
  }, [filters.size, soalid]);

  const loadKategori = useCallback(async () => {
    try {
      const res = await axios.get(`/soal-kategories/${katid}`);
      setKategoriTitle(res.data.name);
    } catch (_) { /* breadcrumb fallback to '...' */ }
  }, [katid]);

  useEffect(() => {
    loadSoal();
    loadKategori();
  }, [loadSoal, loadKategori]);

  useEffect(() => {
    const append = filters.page > 0;
    getDatas(filters.page, filters.search, append);
  }, [filters.page, filters.search, reloadTick, getDatas]);

 

  const successResponse = (res) => {
    setStatus((s) => ({ ...s, success: res.data.message, disabled: false }));
    setForm((f) => ({ ...f, show: false, data: initForm }));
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

  const createAssetFilename = ({ image, rowIndex, colIndex, imageIndex, timeSeed }) => {
    const safeExtension = String(image?.extension || 'png').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png';
    const hashSeed = [image?.name || 'img', rowIndex, colIndex, imageIndex, timeSeed].join(':');
    return `/assets/${soalid}/${md5(hashSeed)}.${safeExtension}`;
  };

  const importExcel = (e) => {
    if (e.target.files[0] === undefined) return;

    setStatus((s) => ({ ...s, disabled: true, error: null }));
    const timeSeed = Date.now();
    const workbook = new ExcelJS.Workbook();
    const reader = new FileReader();

    const onReaderFailed = () => {
      setStatus((s) => ({ ...s, disabled: false }));
      errorResponse('Gagal membaca file Excel. Silakan coba file lain.');
      if (uexcel.current) {
        uexcel.current.value = '';
      }
    };

    reader.onerror = onReaderFailed;
    reader.onabort = onReaderFailed;
    reader.readAsArrayBuffer(e.target.files[0]);

    reader.onload = async () => {
      try {
        const buffer = reader.result;
        await workbook.xlsx.load(buffer);

        const worksheet = workbook.getWorksheet('Soal');
        if (!worksheet) {
          throw new Error('Sheet "Soal" tidak ditemukan pada file Excel');
        }

        const images = extractImageFromExcel(workbook, worksheet)
          .filter((img) => img?.base64Data)
          .sort((a, b) => {
            const rowA = Number(a?.range?.tl?.nativeRow || 0);
            const rowB = Number(b?.range?.tl?.nativeRow || 0);
            if (rowA !== rowB) return rowA - rowB;
            const colA = Number(a?.range?.tl?.nativeCol || 0);
            const colB = Number(b?.range?.tl?.nativeCol || 0);
            return colA - colB;
          });

        const soals = [];
        for (let i = 2; i <= worksheet.rowCount; i++) {
          const row = worksheet.getRow(i);
          const num = row.getCell(1).text.trim();
          if (!num || isNaN(num)) continue;

          const type = row.getCell(3).text.trim().toUpperCase();
          if (!['pg', 'pgk', 'bs', 'jd', 'u', 'is'].includes(type.toLowerCase())) continue;

          const opsi_count = row.getCell(7).text.trim().split(';').map(v => v.trim());
          const bobot = row.getCell(6).text.trim();
          if (!bobot || isNaN(bobot)) continue;

          const shuffle = row.getCell(5).text.trim().toLocaleLowerCase() === 'ya';

          let soal = row.getCell(2);
          const soalRichText = soal.value?.richText;
          soal = soalRichText ? excelRichTexttoHtml(soalRichText) : soal.text;

          const assets = [];
          if (images.length) {
            const inserted = [];
            for (let j = 0; j < images.length; j++) {
              const v = images[j];
              if (v.range.tl.nativeRow === (i - 1) && v.range.tl.nativeCol === 1) {
                const fileName = createAssetFilename({ image: v, rowIndex: i, colIndex: 2, imageIndex: j, timeSeed });
                const src = sprintf('<p><img src="%s" alt=""></p>', fileName);
                assets.push({ filename: fileName, base64Data: v.base64Data });

                if (v.range.tl.nativeRowOff === 0) {
                  soal = src + soal;
                } else if (v.range.br.nativeRowOff === 0) {
                  soal = soal + src;
                } else {
                  const _break = soal.split("\n\n");
                  if (_break.length > 0) {
                    soal = '';
                    for (let k = 0; k < _break.length; k++) {
                      soal += _break[k];
                      if (!inserted.includes(j)) {
                        inserted.push(j);
                        soal += src;
                      } else if (k < _break.length - 1) {
                        soal += "\n\n";
                      }
                    }
                  }
                }
              }
            }
          }

          const options = [];
          const corrects = {};
          const relations = [];
          const color1 = [];
          const color2 = [];
          let answer = null;
          const labels = row.getCell(4).text.split(';').map(v => v.trim());
          const totalOpsi = opsi_count.reduce((a, b) => parseInt(a) + parseInt(b), 0);

          let ij = 0;
          for (let j = 0; j < totalOpsi; j++) {
            const k = j + 8;
            let val = row.getCell(k);
            const valRichText = val.value?.richText;
            val = valRichText ? excelRichTexttoHtml(valRichText) : val.text;

            if (images.length) {
              const inserted = [];
              for (let l = 0; l < images.length; l++) {
                const v = images[l];
                if (v.range.tl.nativeRow === (i - 1) && v.range.tl.nativeCol === (k - 1)) {
                  const fileName = createAssetFilename({ image: v, rowIndex: i, colIndex: k, imageIndex: l, timeSeed });
                  const src = sprintf('<p><img src="%s" alt=""></p>', fileName);
                  assets.push({ filename: fileName, base64Data: v.base64Data });

                  if (v.range.tl.nativeRowOff === 0) {
                    val = src + val;
                  } else if (v.range.br.nativeRowOff === 0) {
                    val = val + src;
                  } else {
                    const _break = val.split("\n\n");
                    if (_break.length > 0) {
                      val = '';
                      for (let m = 0; m < _break.length; m++) {
                        val += _break[m];
                        if (!inserted.includes(l)) {
                          inserted.push(l);
                          val += src;
                        } else if (m < _break.length - 1) {
                          val += "\n\n";
                        }
                      }
                    }
                  }
                }
              }
            }

            if (type.toLowerCase() === 'is' || type.toLowerCase() === 'u') {
              answer = val.trim();
            } else if (['pg', 'pgk', 'bs'].includes(type.toLowerCase())) {
              options.push({ key: alphabetRange('A', 'Z')[j], text: val.trim() });
              const cellFill = row.getCell(k)?.style?.fill;
              corrects[alphabetRange('A', 'Z')[j]] = (cellFill?.pattern !== 'none') && !isWhiteFill(cellFill);
            } else {
              if (opsi_count.length !== 2) continue;
              if (j < Number(opsi_count[0])) {
                const cellFill = row.getCell(k)?.style?.fill;
                if (!isWhiteFill(cellFill)) {
                  color1[j] = md5(String(JSON.stringify(cellFill?.fgColor)));
                }
                options.push({ key: alphabetRange('A', 'Z')[j], text: val.trim() });
              } else {
                const cellFill2 = row.getCell(k)?.style?.fill;
                if (!isWhiteFill(cellFill2)) {
                  color2[ij] = md5(String(JSON.stringify(cellFill2?.fgColor)));
                }
                relations.push({ key: alphabetRange('A', 'Z')[ij], text: val.trim() });
                ij++;
              }
            }
          }

          if (type.toLowerCase() === 'jd') {
            color1.forEach((v, i1) => {
              color2.forEach((vv, ii) => {
                if (v === vv) {
                  corrects[alphabetRange('A', 'Z')[i1]] = alphabetRange('A', 'Z')[ii];
                }
              });
            });
          }

          soals.push({
            num: Number(num),
            type,
            text: soal,
            bobot: parseFloat(bobot),
            options,
            corrects,
            relations,
            answer,
            shuffle,
            labels,
            assets,
          });
        }

        const res = await axios.post(`/soal-items/${soalid}/import`, soals);
        successResponse(res);
      } catch (error) {
        setStatus((s) => ({ ...s, disabled: false }));
        errorResponse(error?.response?.data?.message || error.message);
      } finally {
        if (uexcel.current) {
          uexcel.current.value = '';
        }
      }
    };
  }


  const importWord = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatus((s) => ({ ...s, disabled: true, error: null }));
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await axios.post(`/soal-items/${soalid}/import-word`, fd, { timeout: 120000 });
      successResponse(res);
    } catch (error) {
      setStatus((s) => ({ ...s, disabled: false }));
      errorResponse(error?.response?.data?.message || error.message || 'Gagal mengimpor dokumen Word');
    } finally {
      if (udoc.current) {
        udoc.current.value = '';
      }
    }
  };

  const downloadWord = async (template) => {
    setStatus((s) => ({ ...s, disabled: true, error: null }));
    try {
      const res = await axios.get(`/soal-items/${soalid}/export-word${template ? '?template=1' : ''}`, {
        responseType: 'blob',
        timeout: 120000,
      });
      const slug = String(template ? 'template-soal' : (title || 'soal'))
        .replace(/[^a-z0-9-_ ]/gi, '')
        .trim()
        .replace(/\s+/g, '-')
        .toLowerCase() || 'soal';
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${slug}.docx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setStatus((s) => ({ ...s, disabled: false }));
    } catch (error) {
      setStatus((s) => ({ ...s, disabled: false }));
      let message = error?.message || 'Gagal mengunduh dokumen Word';
      if (error?.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await error.response.data.text());
          message = parsed?.message || message;
        } catch (_) { /* abaikan */ }
      }
      errorResponse({ response: { data: { message } } });
    }
  };

  const downloadExcel = async () => {
    setStatus((s) => ({ ...s, disabled: true, error: null }));
    try {
      const res = await axios.get(`/soal-items/${soalid}/export-excel`, {
        responseType: 'blob',
        timeout: 120000,
      });
      const slug = String(title || 'soal')
        .replace(/[^a-z0-9-_ ]/gi, '')
        .trim()
        .replace(/\s+/g, '-')
        .toLowerCase() || 'soal';
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${slug}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Revoke ditunda agar unduhan blob tidak terputus sebelum selesai ditulis browser.
      setTimeout(() => window.URL.revokeObjectURL(url), 4000);
      setStatus((s) => ({ ...s, disabled: false }));
    } catch (error) {
      setStatus((s) => ({ ...s, disabled: false }));
      let message = error?.message || 'Gagal mengunduh dokumen Excel';
      if (error?.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await error.response.data.text());
          message = parsed?.message || message;
        } catch (_) { /* abaikan */ }
      }
      errorResponse({ response: { data: { message } } });
    }
  };

  return (
    <Auth title={`Soal ${title}`} success={status.success} error={status.error}
      breadcrumb={[
        { label: 'Bank Soal', to: '/soal' },
        { label: kategoriTitle, to: `/soal/${katid}` },
        { label: title || '...' }
      ]}>
      <Form
        open={form.show}
        onClose={() => {
          setForm((f) => ({ ...f, show: false, data: initForm }));
        }}
        data={form.data}
        onSubmit={successResponse}
        title={form.title} />

      <View
        open={view.show}
        data={view.data}
        loading={view.loading}
        onClose={() => {
          setView({ show: false, data: {}, loading: false });
        }}
      />

      <DaftarSoal
        open={daftarSoal.show}
        data={daftarSoal.data}
        onClose={() => {
          setDaftarSoal({ show: false, data: null });
        }}
      />

      <DeleteModal
        open={destroy.show}
        onClose={() => {
          setDestroy((d) => ({ ...d, show: false }));
        }}
        onSubmit={successResponse}
        onError={errorResponse}
        text={destroy.title}
        url={destroy.link} />

      <div className="flex flex-col gap-4">
        <div className="relative z-20 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between overflow-visible">
            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 items-start sm:items-center">
              <Button type='button' size={`sm`}
              onClick={() => {
                const nextNum = (datas?.datas.length ?? 0) + 1;
                setForm({ data: { ...initForm, num: nextNum }, title: 'Data Baru', show: true });
              }} disabled={status.disabled}>Tambah Data</Button>
            <Dropdown
              size={'sm'}
              color='gray'
              label={<div className='flex items-center text-green-600'><BsFileSpreadsheet className='w-4 h-4 mr-1' /> Excel</div>}
            >
              <DropdownItem icon={HiCloudDownload} onClick={() => handleDownload('/templates/format_soal.xlsx', `SOAL ${title.toUpperCase()}.xlsx`)}>
                Download Template Excel
              </DropdownItem>
              <DropdownItem icon={HiCloudDownload} onClick={() => { if (!status.disabled) downloadExcel(); }}>
                Ekspor Excel (.xlsx)
              </DropdownItem>
              <DropdownItem icon={HiCloudUpload}
                onClick={() => {
                  if (status.disabled) return;
                  uexcel.current.click();
                }}>
                Impor Excel
              </DropdownItem>
            </Dropdown>
            <Dropdown
              size={'sm'}
              color='gray'
              label={<div className='flex items-center text-blue-600'><BsFileWord className='w-4 h-4 mr-1' /> Word</div>}
            >
              <DropdownItem icon={HiCloudDownload} onClick={() => downloadWord(true)}>
                Download Template Word
              </DropdownItem>
              <DropdownItem icon={HiCloudDownload} onClick={() => { if (!status.disabled) downloadWord(false); }}>
                Ekspor Word (.docx)
              </DropdownItem>
              <DropdownItem icon={HiCloudUpload}
                onClick={() => {
                  if (status.disabled) return;
                  udoc.current.click();
                }}>
                Impor Word (.docx, .doc, .odt)
              </DropdownItem>
            </Dropdown>
            <input type="file" ref={uexcel} className='hidden' accept='.xls,.xlsx,.ods' onChange={importExcel} />
            <input type="file" ref={udoc} className='hidden' accept='.doc,.docx,.odt' onChange={importWord} />
          </div>
          <div className="w-full lg:w-72 flex gap-2">
            <Button type='button' size={`sm`} color='purple' onClick={() => {
              setDaftarSoal({ show: true, data: { soalKategoryId: katid, id: soalid, name: title, desc: '', mapel: null } });
            }}>Lihat Soal</Button>
            <TextInput type='search' placeholder='Cari data ...' size={`sm`} onChange={searchData}
            />
          </div>
        </div>

        <TableCard
          loading={!status.loaded}
          empty={!datas?.datas?.length}
          emptyTitle='Belum ada item soal'
          emptyDescription='Tambahkan pertanyaan pada soal ini untuk mulai digunakan di ujian.'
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
                  <Table.HeadCell className='whitespace-nowrap'>
                    Tipe Soal
                  </Table.HeadCell>
                  <Table.HeadCell>
                    Bobot
                  </Table.HeadCell>
                  <Table.HeadCell>
                    <span className="sr-only">
                      Edit
                    </span>
                  </Table.HeadCell>
                </Table.Head>
                <Table.Body className="divide-y">
                  {datas?.datas.length > 0 && datas?.datas.map((v) => {
                    return <Table.Row className="bg-white/60 dark:border-gray-700 dark:bg-gray-800" key={v.id}>
                      <Table.Cell>
                        {v.num}
                      </Table.Cell>
                      <SafeHtml as="td" html={shortText(striptags(v.text, ['sup', 'sub']), 95, '...')} />
                      <Table.Cell>
                        {v.type}
                      </Table.Cell>
                      <Table.Cell>
                        {v.bobot}
                      </Table.Cell>
                      <Table.Cell>
                        <div className="flex justify-end gap-1 whitespace-nowrap">
                          <Button className='py-1 px-0' pill={true} size={`xs`} color='info' title='Tampilkan Soal' onClick={async () => {
                            if (status.disabled) return;
                            setStatus((s) => ({ ...s, disabled: true }));
                            setView({ show: true, data: {}, loading: true });
                            try {
                              const full = await getSoalItem(v.id);
                              setView({ show: true, data: full, loading: false });
                            } catch (e) {
                              setView({ show: false, data: {}, loading: false });
                              errorResponse(e);
                            } finally {
                              setStatus((s) => ({ ...s, disabled: false }));
                            }
                          }}><FcViewDetails className='w-3 h-3' /></Button>
                          <Button className='py-1 px-0' pill={true} size={`xs`} color='warning' title='Edit'
                            onClick={async () => {
                              if (status.disabled) return;
                              setStatus((s) => ({ ...s, disabled: true }));
                              try {
                                const full = await getSoalItem(v.id);
                                setForm((f) => ({
                                  ...f,
                                  data: { ...initForm, ...full, soalId: soalid },
                                  show: true,
                                  title: `Ubah Data Soal Nomor ${full.num ?? v.num}`,
                                }));
                              } catch (e) {
                                errorResponse(e);
                              } finally {
                                setStatus((s) => ({ ...s, disabled: false }));
                              }
                            }}><HiPencil className='w-3 h-3' /></Button>
                          <Button className='py-1 px-0' pill={true} size={`xs`} color='failure' title='Hapus'
                            onClick={() => {
                              setDestroy({ link: `/soal-items/${soalid}/${v.id}`, title: `Soal Nomor ${v.num}`, show: true });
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
