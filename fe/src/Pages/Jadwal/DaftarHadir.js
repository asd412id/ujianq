import { Button, Modal, Select } from 'flowbite-react';
import React, { useEffect, useRef, useState } from 'react'
import { useRecoilValue } from 'recoil';
import { userDataAtom } from '../../recoil/atom/userAtom';
import html2pdf from 'html2pdf.js';
import printElement from 'print-html-element';
import { BsFilePdf, BsPrinter } from 'react-icons/bs';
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
   const pesertaRow = rootRows.find((tr) => tr.querySelector('table.border-collapse thead'));
   if (!pesertaRow) return null;

   const pesertaTable = pesertaRow.querySelector('table.border-collapse');
   const pesertaTbody = pesertaTable?.querySelector('tbody');
   const pesertaTrs = Array.from(pesertaTbody?.children || []);
   if (!pesertaTrs.length) return null;

   const pesertaRowIndex = rootRows.indexOf(pesertaRow);
   const headerRows = rootRows.slice(0, Math.max(0, pesertaRowIndex));

   const signatureRowIndex = rootRows.findIndex((tr, idx) => {
     if (idx <= pesertaRowIndex) return false;
     const txt = (tr.textContent || '').toLowerCase();
     return txt.includes('pengawas') && txt.includes('ujian');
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

   const makePesertaRowWithEmptyBody = () => {
     const pr = pesertaRow.cloneNode(true);
     const t = pr.querySelector('table.border-collapse');
     const tb = t?.querySelector('tbody');
     if (tb) tb.innerHTML = '';
     return { pesertaRowEl: pr, pesertaTbodyEl: tb };
   };

   const pesertaClones = pesertaTrs.map((tr) => tr.cloneNode(true));

   const pages = [];
   let cursor = 0;
   let pageIndex = 0;
   while (cursor < pesertaClones.length) {
     const includeHeader = pageIndex === 0;
     const pageRows = includeHeader ? headerRows : [];
     const pageTable = cloneOuterTable(pageRows);
     const pageTbody = pageTable.querySelector(':scope > tbody');
     const { pesertaRowEl, pesertaTbodyEl } = makePesertaRowWithEmptyBody();
     pageTbody.appendChild(pesertaRowEl);

     sandbox.appendChild(pageTable);
     let added = 0;
     while (cursor < pesertaClones.length) {
       pesertaTbodyEl.appendChild(pesertaClones[cursor]);
       const h = pageTable.getBoundingClientRect().height;
       if (h > pageHeightPx && pesertaTbodyEl.childElementCount > 1) {
         pesertaTbodyEl.removeChild(pesertaTbodyEl.lastChild);
         break;
       }
       cursor += 1;
       added += 1;
       const h2 = pageTable.getBoundingClientRect().height;
       if (h2 > pageHeightPx && pesertaTbodyEl.childElementCount === 1) {
         break;
       }
     }
     sandbox.removeChild(pageTable);

     if (!added && cursor < pesertaClones.length) {
       pesertaTbodyEl.appendChild(pesertaClones[cursor]);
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

export default function DaftarHadir({ jadwal, open, onClose }) {
  const [show, setShow] = useState(false);
  const [data, setData] = useState(null);
  const userData = useRecoilValue(userDataAtom);
  const [process, setProcess] = useState(false);
  const [ruangs, setRuangs] = useState([]);
  const [ruang, setRuang] = useState('');
  const [pengawas, setPengawas] = useState(1);
  const [countPengawas, setCountPengawas] = useState([]);
  const pdf = useRef(null);

  useEffect(() => {
    setShow(open);
    if (!open) {
      setData(null);
      setRuangs([]);
      setRuang('');
      setPengawas(1);
      setCountPengawas([1]);
      return;
    }
    setData(jadwal);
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
    setPengawas(1);
    setCountPengawas([1]);
  }, [open, jadwal]);

  const downloadPdf = async () => {
    setProcess(true);
    var opt = {
      margin: 10,
      filename: ((('daftar hadir ' + data?.name + ' (' + ruang + ')').toUpperCase()) + '.pdf'),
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

  const printData = () => {
    const opts = {
      pageTitle: (('daftar hadir ' + data?.name + ' (' + ruang + ')').toUpperCase())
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
        Daftar Hadir {data?.name}{ruang ? ' (' + ruang + ')' : ''}
      </Modal.Header>
      <Modal.Body>
        <div className="flex flex-col gap-5">
          <div className="flex justify-center gap-2 items-center">
            <div className="w-48">
              <SearchSelect value={ruang ? { id: ruang, text: ruang } : null} options={ruangs.map(v => { return { id: v, text: v } })} placeholder='Pilih Ruang' onChange={e => {
                setRuang(e.id);
              }} />
            </div>
            <Select value={pengawas} className='w-32' disabled={process} onChange={e => {
              setPengawas(e.target.value);
              let cp = [];
              for (let i = 0; i < e.target.value; i++) {
                cp.push(i + 1);
              }
              setCountPengawas(cp);
            }}>
              {[1, 2, 3, 4, 5, 6].map((v, i) => {
                return <option key={i} value={v}>{`${v} Pengawas`}</option>
              })}
            </Select>
            <Button size='sm' onClick={() => downloadPdf()} disabled={process} className='flex items-center' color={'gray'}><BsFilePdf className='w-4 h-4 text-red-600 mr-1' /> Download PDF</Button>
            <Button size='sm' onClick={() => printData()} disabled={process} className='flex items-center' color={'gray'}><BsPrinter className='w-4 h-4 text-purple-600 mr-1' /> Print</Button>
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
                        <td className='text-center font-bold pt-3 leading-none'>DAFTAR HADIR PESERTA</td>
                      </tr>
                      <tr>
                        <td className='text-center font-bold uppercase leading-none'>{data?.jadwal_kategory?.name}</td>
                      </tr>
                      <tr>
                        <td className='text-center font-bold uppercase leading-none'>{data?.jadwal_kategory?.desc}</td>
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
                  <table className='w-full border-collapse'>
                    <thead>
                      <tr className='bg-gray-100'>
                        <th className={'border border-black ' + (process && 'pt-1 pb-5')}>NO.</th>
                        <th className={'border border-black p-2 ' + (process && 'pt-1 pb-5')}>ID PESERTA</th>
                        <th className={'border border-black p-2 ' + (process && 'pt-1 pb-5')}>NAMA</th>
                        <th className={'border border-black p-2 w-3/12 ' + (process && 'pt-1 pb-5')} colSpan={2}>TTD</th>
                        <th className={'border border-black p-2 w-1/12 ' + (process && 'pt-1 pb-5')}>KETERANGAN</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data?.pesertas?.filter(e => { return e.text === ruang }).map((v, i) => {
                        const ttdBase = 'border border-black p-2 align-top ' + (process && 'pt-1 pb-5');
                        return <tr key={i} className='break-inside-avoid-page'>
                          <td className={'border border-black p-2 px-1 max-w-0 text-center ' + (process && 'pt-1 pb-5')}>{i + 1}.</td>
                          <td className={'border border-black p-2 ' + (process && 'pt-1 pb-5')}>{v.username}</td>
                          <td className={'border border-black p-2 ' + (process && 'pt-1 pb-5')}>{v.name}</td>
                          <td className={ttdBase + ' border-r-0'}>{(i + 1) % 2 !== 0 ? (i + 1) + '.' : ''}</td>
                          <td className={ttdBase + ' border-l-0'}>{(i + 1) % 2 === 0 ? (i + 1) + '.' : ''}</td>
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
                            </tbody>
                          </table>
                        </td>
                      </tr>
                      <tr>
                        <td align="right">
                          <div className={"flex flex-wrap " + (countPengawas.length === 1 ? 'justify-end' : 'justify-between')}>
                            {countPengawas.map((v, i) => {
                              return <table key={i} className={i > 2 ? 'mt-5' : 'mt-3'}>
                                <tbody>
                                  <tr>
                                    <td align="center">Pengawas{countPengawas.length > 1 ? ' ' + v : ' Ujian'},</td>
                                  </tr>
                                  <tr>
                                    <td height="85"></td>
                                  </tr>
                                  <tr>
                                    <td align="left">(....................................................................)</td>
                                  </tr>
                                </tbody>
                              </table>
                            })}
                          </div>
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
