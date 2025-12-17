import { Button, Modal, Spinner } from 'flowbite-react';
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useRecoilValue } from 'recoil';
import { userDataAtom } from '../../recoil/atom/userAtom';
import html2pdf from 'html2pdf.js';
import printElement from 'print-html-element';
import excel from 'exceljs';
import { BsFileExcel, BsFilePdf, BsPrinter } from 'react-icons/bs';
import axios from 'axios';
import SearchSelect from '../../components/SearchSelect';
import { prepareHtml2PdfElement } from '../../utils/Helpers';

 const getPdfPageHeightPx = (sourceWidthPx, opt) => {
   const fmt = opt?.jsPDF?.format;
   const margin = Number(opt?.margin ?? 0);
   const pageWmm = Array.isArray(fmt) ? Number(fmt[0]) : 210;
   const pageHmm = Array.isArray(fmt) ? Number(fmt[1]) : 297;
   const innerWmm = Math.max(1, pageWmm - (margin * 2));
   const innerHmm = Math.max(1, pageHmm - (margin * 2));
   return sourceWidthPx * (innerHmm / innerWmm);
 };

 const buildPagedPdfSource = (rootTable, opt) => {
   if (!rootTable) return null;

   const rootTbody = rootTable.querySelector(':scope > tbody');
   if (!rootTbody) return null;

   const rootRows = Array.from(rootTbody.children || []);
   const nilaiRow = rootRows.find((tr) => tr.querySelector('table thead'));
   if (!nilaiRow) return null;

   const nilaiTable = nilaiRow.querySelector('table');
   const nilaiTbody = nilaiTable?.querySelector('tbody');
   const nilaiTrs = Array.from(nilaiTbody?.children || []);
   if (!nilaiTrs.length) return null;

   const nilaiRowIndex = rootRows.indexOf(nilaiRow);
   const headerRows = rootRows.slice(0, Math.max(0, nilaiRowIndex));

   const signatureRowIndex = rootRows.findIndex((tr, idx) => {
     if (idx <= nilaiRowIndex) return false;
     const txt = (tr.textContent || '').toLowerCase();
     return txt.includes('guru') && txt.includes('mata');
   });
   const footerRows = signatureRowIndex >= 0 ? rootRows.slice(signatureRowIndex) : [];

   const sourceWidthPx = rootTable.getBoundingClientRect().width || rootTable.offsetWidth || 0;
   if (!sourceWidthPx) return null;

   const pageHeightPx = getPdfPageHeightPx(sourceWidthPx, opt);
   if (!pageHeightPx) return null;

   const sandbox = document.createElement('div');
   sandbox.style.position = 'fixed';
   sandbox.style.left = '-100000px';
   sandbox.style.top = '0';
   sandbox.style.width = `${sourceWidthPx}px`;
   sandbox.style.background = 'white';
   sandbox.style.zIndex = '-1';
   document.body.appendChild(sandbox);

   const cloneOuterTable = (rowsToInclude) => {
     const pageTable = rootTable.cloneNode(false);
     pageTable.style.width = '100%';
     const tbody = document.createElement('tbody');
     pageTable.appendChild(tbody);
     rowsToInclude.forEach((tr) => tbody.appendChild(tr.cloneNode(true)));
     return pageTable;
   };

   const makeNilaiRowWithEmptyBody = () => {
     const nr = nilaiRow.cloneNode(true);
     const t = nr.querySelector('table');
     const tb = t?.querySelector('tbody');
     if (tb) tb.innerHTML = '';
     return { nilaiRowEl: nr, nilaiTbodyEl: tb };
   };

   const nilaiClones = nilaiTrs.map((tr) => tr.cloneNode(true));

   const pages = [];
   let cursor = 0;
   let pageIndex = 0;
   while (cursor < nilaiClones.length) {
     const includeHeader = pageIndex === 0;
     const pageRows = includeHeader ? headerRows : [];
     const pageTable = cloneOuterTable(pageRows);
     const pageTbody = pageTable.querySelector(':scope > tbody');
     const { nilaiRowEl, nilaiTbodyEl } = makeNilaiRowWithEmptyBody();
     pageTbody.appendChild(nilaiRowEl);

     sandbox.appendChild(pageTable);
     let added = 0;
     while (cursor < nilaiClones.length) {
       nilaiTbodyEl.appendChild(nilaiClones[cursor]);
       const h = pageTable.getBoundingClientRect().height;
       if (h > pageHeightPx && nilaiTbodyEl.childElementCount > 1) {
         nilaiTbodyEl.removeChild(nilaiTbodyEl.lastChild);
         break;
       }
       cursor += 1;
       added += 1;
       const h2 = pageTable.getBoundingClientRect().height;
       if (h2 > pageHeightPx && nilaiTbodyEl.childElementCount === 1) {
         break;
       }
     }
     sandbox.removeChild(pageTable);

     if (!added && cursor < nilaiClones.length) {
       nilaiTbodyEl.appendChild(nilaiClones[cursor]);
       cursor += 1;
     }

     pages.push(pageTable);
     pageIndex += 1;
   }

   if (footerRows.length && pages.length) {
     const last = pages[pages.length - 1];
     const lastTbody = last.querySelector(':scope > tbody');
     const appended = footerRows.map((tr) => tr.cloneNode(true));
     appended.forEach((tr) => lastTbody.appendChild(tr));
     sandbox.appendChild(last);
     const overflow = last.getBoundingClientRect().height > pageHeightPx;
     sandbox.removeChild(last);

     if (overflow) {
       appended.forEach(() => {
         if (lastTbody.lastChild) lastTbody.removeChild(lastTbody.lastChild);
       });
       pages.push(cloneOuterTable(footerRows));
     }
   }

   document.body.removeChild(sandbox);

   const host = document.createElement('div');
   host.style.position = 'fixed';
   host.style.left = '-100000px';
   host.style.top = '0';
   host.style.width = `${sourceWidthPx}px`;
   host.style.background = 'white';
   host.style.zIndex = '-1';

   pages.forEach((tbl, idx) => {
     const pageWrap = document.createElement('div');
     pageWrap.style.width = '100%';
     if (idx < pages.length - 1) {
       pageWrap.style.pageBreakAfter = 'always';
       pageWrap.style.breakAfter = 'page';
     }
     pageWrap.appendChild(tbl);
     host.appendChild(pageWrap);
   });

   document.body.appendChild(host);

   return {
     element: host,
     destroy: () => {
       try {
         host.remove();
       } catch {
         void 0;
       }
     }
   };
 };

export default function DaftarNilai({ jadwal, open, onClose }) {
  const [show, setShow] = useState(false);
  const [data, setData] = useState(null);
  const userData = useRecoilValue(userDataAtom);
  const [process, setProcess] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [ruangs, setRuangs] = useState([]);
  const [ruang, setRuang] = useState('');
  const [datas, setDatas] = useState([]);
  const pdf = useRef(null);

  useEffect(() => {
    setShow(open);
    setData(jadwal);
    if (!open) {
      setDatas([]);
      setFetching(false);
    }
    const r = [];
    jadwal.pesertas?.forEach((v) => {
      if (!r.includes(v.text)) {
        r.push(v.text);
      }
    });
    setRuangs([...r]);
    if (r.length) {
      setRuang(r[0]);
    }
  }, [jadwal, open]);

  const getPesertas = useCallback(async () => {
    setFetching(true);
    setDatas([]);
    try {
      const res = await axios.get(`/nilais/${jadwal?.id}/${ruang}`);
      setDatas(res.data);
    } catch (error) {
      console.log(error?.response?.data?.message ?? error.message);
    } finally {
      setFetching(false);
    }
  }, [jadwal?.id, ruang]);

  useEffect(() => {
    if (show && ruang !== '' && jadwal?.id) getPesertas();
  }, [getPesertas, jadwal?.id, ruang, show]);

  const downloadPdf = async () => {
    setProcess(true);
    var opt = {
      margin: 10,
      filename: (('daftar nilai ' + data?.name + ' (' + ruang + ')').toUpperCase()) + '.pdf',
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true, imageTimeout: 15000 },
      jsPDF: { unit: 'mm', format: [215, 330], orientation: 'portrait' },
      pagebreak: { mode: ['css', 'legacy'] }
    };
    let paged = null;
    try {
      await new Promise((r) => setTimeout(r, 50));
      paged = buildPagedPdfSource(pdf.current, opt);
      const sourceEl = paged?.element || pdf.current;
      await prepareHtml2PdfElement(sourceEl);
      await html2pdf().set(opt).from(sourceEl).save();
    } finally {
      if (paged?.destroy) paged.destroy();
      setProcess(false);
    }
  }

  const downloadExcel = () => {
    setProcess(true);
    const filename = ('daftar nilai ' + data?.name + ' (' + ruang + ')').toUpperCase();
    const wb = new excel.Workbook();
    const sheet = wb.addWorksheet(ruang.toUpperCase());
    sheet.addRow(['NO', 'ID PESERTA', 'NAMA', 'RUANG/KELAS', 'NILAI', 'KETERANGAN']);

    sheet.getColumn('A').width = 5;
    sheet.getColumn('B').width = 20;
    sheet.getColumn('C').width = 30;
    sheet.getColumn('D').width = 20;
    sheet.getColumn('E').width = 10;
    sheet.getColumn('F').width = 20;

    sheet.getCell('A1').font = { bold: true };
    sheet.getCell('B1').font = { bold: true };
    sheet.getCell('C1').font = { bold: true };
    sheet.getCell('D1').font = { bold: true };
    sheet.getCell('E1').font = { bold: true };
    sheet.getCell('F1').font = { bold: true };

    sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCACACA' } };
    sheet.getCell('B1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCACACA' } };
    sheet.getCell('C1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCACACA' } };
    sheet.getCell('D1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCACACA' } };
    sheet.getCell('E1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCACACA' } };
    sheet.getCell('F1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCACACA' } };

    sheet.getCell('A1').border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    sheet.getCell('B1').border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    sheet.getCell('C1').border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    sheet.getCell('D1').border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    sheet.getCell('E1').border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    sheet.getCell('F1').border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };

    sheet.getColumn('A').alignment = { vertical: 'middle', horizontal: 'center' };
    sheet.getCell('B1').alignment = { vertical: 'middle', horizontal: 'center' };
    sheet.getCell('C1').alignment = { vertical: 'middle', horizontal: 'center' };
    sheet.getColumn('D').alignment = { vertical: 'middle', horizontal: 'center' };
    sheet.getColumn('E').alignment = { vertical: 'middle', horizontal: 'center' };
    sheet.getCell('F1').alignment = { vertical: 'middle', horizontal: 'center' };

    datas?.forEach((v, i) => {
      sheet.addRow([(i + 1), v.username, v.name, v.ruang, ((v.peserta_logins.length && v.peserta_logins[0].peserta_tests.length) ? parseFloat(v.peserta_logins[0]?.peserta_tests[0]?.nilai).toFixed(2) : 0), '']);
      sheet.getCell('A' + (i + 2)).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
      sheet.getCell('B' + (i + 2)).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
      sheet.getCell('C' + (i + 2)).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
      sheet.getCell('D' + (i + 2)).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
      sheet.getCell('E' + (i + 2)).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
      sheet.getCell('F' + (i + 2)).border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });

    wb.xlsx.writeBuffer().then(function (data) {
      const blob = new Blob([data],
        { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${filename}.xlsx`;
      anchor.dispatchEvent(new MouseEvent('click'));
      window.URL.revokeObjectURL(url);
      setProcess(false);
    });
  }

  const printData = () => {
    const opts = {
      pageTitle: (('daftar nilai ' + data?.name + ' (' + ruang + ')').toUpperCase())
    };
    printElement.printElement(pdf.current, opts);
  }

  return (
    <Modal
      show={show}
      size={'4xl'}
      position='top-center'
      onClose={onClose}
    >
      <Modal.Header className='px-3 py-2'>
        Daftar Nilai {data?.name}{ruang ? ' (' + ruang + ')' : ''}
      </Modal.Header>
      <Modal.Body>
        {fetching && (
          <div className="flex justify-center py-10">
            <Spinner size="xl" />
          </div>
        )}
        <div className="flex flex-col gap-5">
          <div className="flex justify-center gap-2 items-center">
            <div className="w-48">
              <SearchSelect value={ruang ? { id: ruang, text: ruang } : null} options={ruangs.map(v => { return { id: v, text: v } })} placeholder='Pilih Ruang' onChange={e => {
                setRuang(e.id);
              }} />
            </div>
            <Button size='sm' onClick={() => downloadPdf()} disabled={process || fetching} className='flex items-center' color={'gray'}><BsFilePdf className='w-4 h-4 text-red-600 mr-1' /> Download PDF</Button>
            <Button size='sm' onClick={() => downloadExcel()} disabled={process || fetching} className='flex items-center' color={'gray'}><BsFileExcel className='w-4 h-4 text-green-600 mr-1' /> Download Excel</Button>
            <Button size='sm' onClick={() => printData()} disabled={process || fetching} className='flex items-center' color={'gray'}><BsPrinter className='w-4 h-4 text-purple-600 mr-1' /> Print</Button>
          </div>
          <table ref={pdf} className='w-full' style={{ lineHeight: '0.95em' }}>
            <tbody>
              {userData.sekolah?.opt?.kop &&
                <tr>
                  <td colSpan={2}>
                    <img src={userData.sekolah?.opt?.kop} alt="" className='mx-auto' />
                  </td>
                </tr>
              }
              <tr>
                <td colSpan={2}>
                  <table className='w-full'>
                    <tbody>
                      <tr>
                        <td className='text-center font-bold pt-3'>DAFTAR NILAI PESERTA</td>
                      </tr>
                      <tr>
                        <td className='text-center font-bold uppercase'>{data?.jadwal_kategory?.name}</td>
                      </tr>
                      <tr>
                        <td className='text-center font-bold uppercase'>{data?.jadwal_kategory?.desc}</td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
              <tr>
                <td valign='top' className='pt-3'>
                  <table>
                    <tbody>
                      <tr>
                        <td>Soal</td>
                        <td className='pl-2'>:</td>
                        <td>{data?.name}</td>
                      </tr>
                      <tr>
                        <td>Kelas/Ruang</td>
                        <td className='pl-2'>:</td>
                        <td>{ruang}</td>
                      </tr>
                      <tr>
                        <td>Jumlah Peserta</td>
                        <td className='pl-2'>:</td>
                        <td>{data?.pesertas?.filter(e => { return e.text === ruang }).length ?? 0} Orang</td>
                      </tr>
                    </tbody>
                  </table>
                </td>
                <td valign='top' align="right">
                  <table>
                    <tbody>
                      <tr>
                        <td align="left">Jumlah Soal</td>
                        <td className='pl-2'>:</td>
                        <td align="left">{data?.soal_count} Nomor</td>
                      </tr>
                      <tr>
                        <td align="left">Durasi</td>
                        <td className='pl-2'>:</td>
                        <td align="left">{data?.duration} Menit</td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
              <tr>
                <td colSpan={2} className={'pt-1 ' + (process && 'pt-4')}>
                  <table className='w-full'>
                    <thead>
                      <tr className='bg-gray-100'>
                        <th className={'border border-black ' + (process && 'pt-1 pb-5')}>NO.</th>
                        <th className={'border border-black p-2 ' + (process && 'pt-1 pb-5')}>ID PESERTA</th>
                        <th className={'border border-black p-2 ' + (process && 'pt-1 pb-5')}>NAMA</th>
                        <th className={'border border-black p-2 ' + (process && 'pt-1 pb-5')}>NILAI</th>
                        <th className={'border border-black p-2 ' + (process && 'pt-1 pb-5')}>KETERANGAN</th>
                      </tr>
                    </thead>
                    <tbody>
                      {datas.map((v, i) => {
                        return <tr key={i} className='break-inside-avoid-page'>
                          <td className={'border border-black p-2 px-1 max-w-0 text-center ' + (process && 'pt-1 pb-5')}>{i + 1}.</td>
                          <td className={'border border-black p-2 ' + (process && 'pt-1 pb-5')}>{v.username}</td>
                          <td className={'border border-black p-2 ' + (process && 'pt-1 pb-5')}>{v.name}</td>
                          <td className={'border border-black p-2 text-center ' + (process && 'pt-1 pb-5')}>{(v.peserta_logins.length && v.peserta_logins[0].peserta_tests.length) ? parseFloat(v.peserta_logins[0]?.peserta_tests[0]?.nilai).toFixed(2) : 0}</td>
                          <td className={'border border-black p-2 ' + (process && 'pt-1 pb-5')}></td>
                        </tr>
                      })}
                    </tbody>
                  </table>
                </td>
              </tr>
              <tr>
                <td colSpan={2} className='pb-10'>
                  <table className="w-full break-inside-avoid-page">
                    <tbody>
                      <tr>
                        <td align="right">
                          <table>
                            <tbody>
                              <tr>
                                <td className="pt-5">......................, ................................... {new Date(data?.start).getFullYear()}</td>
                              </tr>
                              <tr>
                                <td align="left" className='pt-3'>Guru Mata Pelajaran,</td>
                              </tr>
                              <tr>
                                <td height="100"></td>
                              </tr>
                              <tr>
                                <td align="left">(....................................................................)</td>
                              </tr>
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Modal.Body>
    </Modal>
  )
}
