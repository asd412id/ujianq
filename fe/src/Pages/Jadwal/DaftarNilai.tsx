import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useRecoilValue } from 'recoil';
import { userDataAtom } from '../../recoil/atom/userAtom';
import html2pdf from 'html2pdf.js';

import excel from 'exceljs';
import { BsFileExcel, BsFilePdf, BsPrinter } from 'react-icons/bs';
import axios from 'axios';
import SearchSelect from '../../components/SearchSelect';
import { prepareHtml2PdfElement, printElementInNewWindow } from '../../utils/Helpers';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Loader2 } from 'lucide-react';

export default function DaftarNilai({ jadwal, open, onClose }: any) {
  const [show, setShow] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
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
      setError(null);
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
      setError(null);
      const res = await axios.get(`/nilais/${jadwal?.id}/${encodeURIComponent(ruang)}`);
      setDatas(res.data);
    } catch (error) {
      setError(error?.response?.data?.message ?? error?.message);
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
      jsPDF: { unit: 'mm', format: [215, 330], orientation: 'portrait' }
    };
    try {
      await new Promise((r) => setTimeout(r, 50));
      await prepareHtml2PdfElement(pdf.current);
      await html2pdf().set(opt as any).from(pdf.current).save();
    } finally {
      setProcess(false);
    }
  }

  const downloadExcel = () => {
    setProcess(true);
    const filename = ('daftar nilai ' + data?.name + ' (' + ruang + ')').toUpperCase();
    const wb = new excel.Workbook();
    const sheet = wb.addWorksheet(ruang.toUpperCase());
    sheet.addRow(['NO', 'Nomor Peserta', 'NAMA', 'RUANG/KELAS', 'NILAI', 'KETERANGAN']);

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

  const printData = async () => {
    await printElementInNewWindow(pdf.current, {
      title: (('daftar nilai ' + data?.name + ' (' + ruang + ')').toUpperCase())
    });
  }

  return (
    <Dialog open={show} onOpenChange={(value) => { if (!value) onClose?.(); }}>
      <DialogContent className='max-w-4xl'>
        <DialogHeader>
          <DialogTitle>Daftar Nilai {data?.name}{ruang ? ' (' + ruang + ')' : ''}</DialogTitle>
        </DialogHeader>
        <DialogBody>
        <div className="relative">
          {(fetching || process) && (
            <div className="absolute inset-0 z-50 flex items-center justify-center bg-white/70">
              <Loader2 className='h-8 w-8 animate-spin text-primary' />
            </div>
          )}
          <div className={"flex flex-col gap-5 " + ((fetching || process) ? 'pointer-events-none select-none opacity-60' : '')}>
          {error && <Alert variant='destructive'><AlertDescription>Terjadi kesalahan. Silakan coba lagi.</AlertDescription></Alert>}
          <div className="flex justify-center gap-2 items-center">
            <div className="w-48">
              <SearchSelect value={ruang ? { id: ruang, text: ruang } : null} options={ruangs.map(v => { return { id: v, text: v } })} placeholder='Pilih Ruang' onChange={e => {
                setRuang(e.id);
              }} />
            </div>
            <Button size='sm' variant='outline' onClick={() => downloadPdf()} disabled={process || fetching} className='flex items-center'><BsFilePdf className='w-4 h-4 text-red-600 mr-1' /> Unduh PDF</Button>
            <Button size='sm' variant='outline' onClick={() => downloadExcel()} disabled={process || fetching} className='flex items-center'><BsFileExcel className='w-4 h-4 text-green-600 mr-1' /> Unduh Excel</Button>
            <Button size='sm' variant='outline' onClick={() => printData()} disabled={process || fetching} className='flex items-center'><BsPrinter className='w-4 h-4 text-purple-600 mr-1' /> Cetak</Button>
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
                        <td align="left">{Number(datas?.[0]?.peserta_logins?.[0]?.peserta_tests?.[0]?.total_soal ?? data?.soal_count ?? 0)} Nomor</td>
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
                        <th className={'border border-black p-2 ' + (process && 'pt-1 pb-5')}>NOMOR PESERTA</th>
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
        </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
