import React, { useCallback, useEffect, useRef, useState } from 'react'
import html2pdf from 'html2pdf.js';

import { BsFilePdf, BsPrinter } from 'react-icons/bs';
import axios from 'axios';
import dateFormat from 'dateformat';
import { i18n } from 'dateformat';
import SearchSelect from '../../components/SearchSelect';
import EmptyState from '../../components/EmptyState';
import { prepareHtml2PdfElement, printElementInNewWindow } from '../../utils/Helpers';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody } from '../../components/ui/dialog';
import FormField from '../../components/FormField';
import { apiErrorMessage } from '../../lib/apiError';
i18n.monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

export default function KartuPeserta({ open, onClose }: any) {
  const [show, setShow] = useState(false);
  const [data, setData] = useState(null);
  const [process, setProcess] = useState(false);
  const [error, setError] = useState(null);
  const [ruangs, setRuangs] = useState([]);
  const [ruang, setRuang] = useState('');
  const pdf = useRef(null);

  const fetchRuang = useCallback(async () => {
    try {
      setError(null);
      const res = await axios.get('/pesertas/ruangs');
      setRuangs(res.data);
      if (res.data.length) {
        setRuang(res.data[0]);
      }
    } catch (error) {
      setError(apiErrorMessage(error));
    }
  }, []);

  const fetchPeserta = useCallback(async () => {
    try {
      setError(null);
      const res = await axios.get('/pesertas/ruangs/' + ruang);
      setData(res.data);
    } catch (error) {
      setError(apiErrorMessage(error));
    }
  }, [ruang]);

  useEffect(() => {
    setShow(open);
    if (open) {
      fetchRuang();
    } else {
      setError(null);
    }
  }, [fetchRuang, open]);

  useEffect(() => {
    if (ruang !== '') {
      fetchPeserta();
    }
  }, [fetchPeserta, ruang]);

  const downloadPdf = async () => {
    setProcess(true);
    var opt = {
      margin: 3,
      filename: (('Kartu Peserta (' + ruang + ')').toUpperCase()) + '.pdf',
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

  const printData = async () => {
    await printElementInNewWindow(pdf.current, {
      title: (('Kartu Peserta (' + ruang + ')').toUpperCase())
    });
  }

  return (
    <Dialog open={show} onOpenChange={(value) => { if (!value) onClose?.(); }}>
      <DialogContent className='max-w-4xl'>
        <DialogHeader>
          <DialogTitle>Kartu Peserta Ujian {ruang ?? '...'}</DialogTitle>
        </DialogHeader>
        <DialogBody>
        <div className="flex flex-col gap-5">
          {error && <Alert variant='destructive'><AlertDescription>{error}</AlertDescription></Alert>}
          <div className="flex justify-center gap-2 items-center">
            <FormField label='Ruang' className='w-48'>
              <SearchSelect value={ruang ? { id: ruang, text: ruang } : null} options={ruangs.map(v => { return { id: v, text: v } })} placeholder='Pilih Ruang' onChange={e => {
                setRuang(e.id);
              }} />
            </FormField>
            <Button size='sm' variant='outline' onClick={() => downloadPdf()} disabled={process} className='flex items-center'><BsFilePdf className='w-4 h-4 text-red-600 mr-1' /> Download PDF</Button>
            <Button size='sm' variant='outline' onClick={() => printData()} disabled={process} className='flex items-center'><BsPrinter className='w-4 h-4 text-purple-600 mr-1' /> Print</Button>
          </div>
          <div className={"w-full gap-1 " + (data?.length ? 'grid grid-cols-2' : '')} ref={pdf}>
            {data?.length ? data?.map((v, i) => {
              return <div key={v?.id ?? v?.username ?? i}>
                <div className={'border border-black px-3 py-2 break-inside-avoid-page ' + ((i + 1) % 10 === 0 && 'break-after-page')}>
                  <table className="card w-full">
                    <tbody>
                      <tr>
                        <td colSpan={3} className='w-full'>
                          <table className="w-full">
                            <tbody>
                              <tr>
                                <td colSpan={3} className={"text-center font-bold " + (process && 'pt-0 pb-2')}>
                                  KARTU PESERTA UJIAN
                                </td>
                              </tr>
                              <tr>
                                <td colSpan={3} className="border-t-2 border-black pb-2"></td>
                              </tr>
                              <tr className="text-sm" {...({ valign: 'top' } as any)}>
                                <td className='w-4/12'>Nomor Peserta</td>
                                <td className='w-1'>:</td>
                                <td className='font-semibold'>{v?.username}</td>
                              </tr>
                              <tr className="text-sm" {...({ valign: 'top' } as any)}>
                                <td className='w-4/12'>NAMA</td>
                                <td className='w-1'>:</td>
                                <td className='font-semibold'>{v?.name?.toUpperCase()}</td>
                              </tr>
                              <tr className="text-sm" {...({ valign: 'top' } as any)}>
                                <td className='w-4/12'>KELAS/RUANG</td>
                                <td className='w-1'>:</td>
                                <td className='font-semibold'>{v?.ruang?.toUpperCase()}</td>
                              </tr>
                              <tr className='text-sm' {...({ valign: 'top' } as any)}>
                                <td className='w-4/12'>PASSWORD</td>
                                <td className='w-1'>:</td>
                                <td className='font-semibold'>{v?.password_plain || '-'}</td>
                              </tr>
                              <tr className='text-sm'>
                                <td className="text-right pt-2" colSpan={3}>
                                  {dateFormat(new Date(), 'dd mmmm yyyy')}
                                  <br />
                                  <br />
                                  <br />
                                  Panitia Ujian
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
            }) : <EmptyState title='Data tidak tersedia' description='Tidak ada data peserta yang dapat ditampilkan.' compact={true} />}
          </div>
        </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
