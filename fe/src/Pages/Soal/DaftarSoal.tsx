import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Loader2 } from 'lucide-react';
import { useAppStore } from '../../store/appStore';
import html2pdf from 'html2pdf.js';

import { BsFilePdf, BsPrinter } from 'react-icons/bs';
import axios from 'axios';
import { FaCheck, FaTimes } from 'react-icons/fa';
import { TbCircleDot } from 'react-icons/tb';
import Xarrow, { useXarrow, Xwrapper } from 'react-xarrows';
import { generateColor, prepareHtml2PdfElement, printElementInNewWindow } from '../../utils/Helpers';
import md5 from 'md5';
import SafeHtml from '../../components/SafeHtml';
import { apiErrorMessage } from '../../lib/apiError';

const JdPdfOverlay = ({ containerRef, s }: any) => {
  const [lines, setLines] = useState([]);

  useEffect(() => {
    const root = containerRef?.current;
    if (!root) return;

    const compute = () => {
      const box = root.getBoundingClientRect();
      const next = [];

      Object.keys(s?.corrects || {}).forEach((k) => {
        const relKey = s?.corrects?.[k];
        if (!relKey) return;
        const startWrap = root.querySelector(`#opt-${s.num}-${k}`);
        const endWrap = root.querySelector(`#rel-${s.num}-${relKey}`);
        const startEl = startWrap?.querySelector?.('svg') || startWrap;
        const endEl = endWrap?.querySelector?.('svg') || endWrap;
        if (!startEl || !endEl) return;

        const a = startEl.getBoundingClientRect();
        const b = endEl.getBoundingClientRect();

        const cx1 = a.left + a.width / 2 - box.left;
        const cy1 = a.top + a.height / 2 - box.top;
        const cx2 = b.left + b.width / 2 - box.left;
        const cy2 = b.top + b.height / 2 - box.top;

        const dx = cx2 - cx1;
        const dy = cy2 - cy1;
        const len = Math.sqrt(dx * dx + dy * dy) || 1;
        const ux = dx / len;
        const uy = dy / len;

        const pad = 2;
        const r1 = Math.max(0, Math.min(a.width, a.height) / 2 - pad);
        const r2 = Math.max(0, Math.min(b.width, b.height) / 2 - pad);

        const x1 = cx1 + ux * r1;
        const y1 = cy1 + uy * r1;

        const tipInset = 3;
        const x2 = cx2 - ux * r2 + ux * tipInset;
        const y2 = cy2 - uy * r2 + uy * tipInset;

        next.push({ k, x1, y1, x2, y2 });
      });

      setLines(next);
    };

    compute();
    const tm = setTimeout(compute, 150);
    return () => clearTimeout(tm);
  }, [containerRef, s]);

  return (
    <div className='pointer-events-none absolute inset-0' style={{ zIndex: 50 }}>
      {lines.map((l) => {
        const dx = l.x2 - l.x1;
        const dy = l.y2 - l.y1;
        const len = Math.sqrt(dx * dx + dy * dy) || 1;
        const angle = Math.atan2(dy, dx);
        const color = generateColor(`${md5('7' + l.k)}`);

        const arrow = Math.max(9, Math.min(13, len * 0.16));
        const head1 = angle + Math.PI - Math.PI / 6;
        const head2 = angle + Math.PI + Math.PI / 6;

        return (
          <div key={l.k} style={{ position: 'absolute', left: 0, top: 0 }}>
            <div
              style={{
                position: 'absolute',
                left: l.x1,
                top: l.y1 - 1,
                width: len,
                height: 2,
                backgroundColor: color,
                borderRadius: 999,
                transformOrigin: '0 50%',
                transform: `rotate(${angle}rad)`
              }}
            />
            <div
              style={{
                position: 'absolute',
                left: l.x2,
                top: l.y2 - 1,
                width: arrow,
                height: 2,
                backgroundColor: color,
                borderRadius: 999,
                transformOrigin: '0 50%',
                transform: `rotate(${head1}rad)`
              }}
            />
            <div
              style={{
                position: 'absolute',
                left: l.x2,
                top: l.y2 - 1,
                width: arrow,
                height: 2,
                backgroundColor: color,
                borderRadius: 999,
                transformOrigin: '0 50%',
                transform: `rotate(${head2}rad)`
              }}
            />
          </div>
        );
      })}
    </div>
  );
};

const JdBlock = ({ s, process, print, lineId }: any) => {
  const containerRef = useRef(null);
  return (
    <div ref={containerRef} className='relative'>
      <Table>
        <TableHeader><TableRow>
          <TableHead className='text-center'>{s.labels[0]}</TableHead>
          <TableHead className='text-center'>{s.labels[1]}</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          <TableRow>
            <TableCell className='align-top w-6/12'>
              <div className='flex flex-col gap-5'>
                {s.options.map(v => {
                  return <div key={v.key} className="flex justify-center gap-2 items-center">
                    <SafeHtml className={"bg-blue-50 p-2 rounded shadow " + (process && 'pt-0 pb-4')} html={v.text} />
                    <span id={`opt-${s.num}-${v.key}`}>
                      <TbCircleDot className='w-7 h-7 text-blue-700' />
                    </span>
                  </div>
                })}
              </div>
            </TableCell>
            <TableCell className='align-top w-6/12'>
              <div className='flex flex-col gap-5'>
                {s.relations.map(v => {
                  return <div key={v.key} className="flex justify-center gap-2 items-center">
                    <span id={`rel-${s.num}-${v.key}`}>
                      <TbCircleDot className='w-7 h-7 text-red-700' />
                    </span>
                    <SafeHtml className={"flex bg-red-50 p-2 rounded shadow " + (process && 'pt-0 pb-4')} html={v.text} />
                  </div>
                })}
              </div>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
      {process && <JdPdfOverlay containerRef={containerRef} s={s} />}
      <Xwrapper>
        {Object.keys(s.corrects).map(k => {
          return s.corrects[k] !== null && <Xarrow key={k + (lineId || '')} startAnchor='right' endAnchor='left' start={`opt-${s.num}-${k}`} end={`rel-${s.num}-${s.corrects[k]}`} headShape='arrow1' headSize={3} showTail={true} tailShape='circle' tailSize={2} color={generateColor(`${md5('7' + k)}`)} />
        })}
      </Xwrapper>
    </div>
  );
};

export default function DaftarSoal({ data, open, onClose }: any) {
  const [show, setShow] = useState(false);
  const [soal, setSoal] = useState(null);
  const [error, setError] = useState(null);
  const lint = useAppStore((state) => state.lineInterval);
  const setLint = useAppStore((state) => state.setLineInterval);
  const lineId = useAppStore((state) => state.lineId);
  const setLineId = useAppStore((state) => state.setLineId);
  const userData = useAppStore((state) => state.userData);
  const [process, setProcess] = useState(false);
  const [print, setPrint] = useState(false);
  const [loading, setLoading] = useState(false);
  const pdf = useRef(null);
  const intervalRef = useRef(null);
  const updateXarrow = useXarrow();

  useEffect(() => {
    setShow(open);
    if (!open) {
      setSoal(null);
      setLoading(false);
      setError(null);
    }
  }, [open, data]);

  const getSoal = useCallback(async () => {
    try {
      setError(null);
      setLoading(true);
      const res = await axios.get(`/soals/${data.soalKategoryId}/${data.id}`);
      setSoal(res.data);
    } catch (error) {
      setError(apiErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [data?.id, data?.soalKategoryId]);

  useEffect(() => {
    if (show && data !== null) {
      setSoal(null);
      getSoal();
    }
  }, [show, data, getSoal]);

  useEffect(() => {
    const hasJD = (soal?.soal_items?.some(v => v.type === 'JD')) ?? false;
    const shouldRun = show && hasJD;

    if (!shouldRun) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      if (lint) {
        clearInterval(lint);
        setLint(null);
      }
      if (lineId) {
        setLineId(null);
      }
      return;
    }

    if (!lineId) {
      setLineId('line');
    }

    if (!intervalRef.current) {
      intervalRef.current = setInterval(() => updateXarrow(), 100);
      if (!lint) {
        setLint(intervalRef.current);
      }
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [show, process, print, soal, updateXarrow, lint, lineId, setLineId, setLint]);

  const downloadPdf = async () => {
    setProcess(true);
    var opt = {
      margin: 10,
      filename: (('soal ' + data?.name + (data?.desc ? ' (' + data?.desc + ')' : '')).toUpperCase()) + '.pdf',
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true, imageTimeout: 15000 },
      jsPDF: { unit: 'mm', format: [215, 330], orientation: 'portrait' }
    };
    try {
      await new Promise((r) => setTimeout(r, 200));
      await prepareHtml2PdfElement(pdf.current);
      updateXarrow();
      await new Promise((r) => setTimeout(r, 250));
      await html2pdf().set(opt as any).from(pdf.current).save();
    } finally {
      setProcess(false);
    }
  }

  const printData = async () => {
    setPrint(true);
    try {
      updateXarrow();
      await printElementInNewWindow(pdf.current, {
        title: (('soal ' + data?.name + (data?.desc ? ' (' + data?.desc + ')' : '')).toUpperCase())
      });
    } finally {
      setPrint(false);
    }
  }

  return (
    <Dialog open={show} onOpenChange={(value) => { if (!value) onClose?.(); }}>
      <DialogContent className='max-w-6xl max-h-[90vh]'>
        <DialogHeader><DialogTitle>Soal {data?.name + (data?.desc ? ' (' + data?.desc + ')' : '')}</DialogTitle></DialogHeader>
        <DialogBody>
        {error && (
          <div className="mb-3">
            <Alert variant='destructive'><AlertDescription>{error}</AlertDescription></Alert>
          </div>
        )}
        {loading && (
          <div className="flex justify-center py-10">
            <Loader2 className='h-6 w-6 animate-spin' />
          </div>
        )}
        {!loading && (
          <div className="flex flex-col gap-5 !w-full">
            <div className="flex justify-center gap-2 items-center">
               <Button size='sm' variant='outline' onClick={() => downloadPdf()} disabled={process || loading} className='flex items-center'><BsFilePdf className='w-4 h-4 text-red-600 mr-1' /> Download PDF</Button>
               <Button size='sm' variant='outline' onClick={() => printData()} disabled={process || loading} className='flex items-center'><BsPrinter className='w-4 h-4 text-purple-600 mr-1' /> Print</Button>
            </div>
          <table ref={pdf} className='!w-full' style={{ lineHeight: '0.95em', position: 'relative' }}>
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
                        <td className='text-center font-bold uppercase leading-none pt-3'>DAFTAR SOAL</td>
                      </tr>
                      <tr>
                        <td className='text-center font-bold uppercase leading-none'>{(soal?.soal_kategory?.name)?.toUpperCase()}</td>
                      </tr>
                      <tr>
                        <td className='text-center font-bold uppercase leading-none'>{(soal?.soal_kategory?.desc)?.toUpperCase()}</td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
              <tr>
                <td valign='top' className='pt-5 pb-3 font-bold'>
                  <table>
                    <tbody>
                      <tr>
                        <td>SOAL</td>
                        <td className='pl-2'>:</td>
                        <td>{(data?.name + (data?.desc ? ' (' + data?.desc + ')' : ''))?.toUpperCase()}</td>
                      </tr>
                      <tr>
                        <td>MATA PELAJARAN</td>
                        <td className='pl-2'>:</td>
                        <td>{data?.mapel?.name?.toUpperCase()}</td>
                      </tr>
                    </tbody>
                  </table>
                </td>
                <td valign='top' align="right" className='pt-5 pb-3 font-bold'>
                  <table>
                    <tbody>
                      <tr>
                        <td align="left">JUMLAH SOAL</td>
                        <td className='pl-2'>:</td>
                        <td align="left">{soal?.soal_items.length} NOMOR</td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
              <tr>
                <td colSpan={2} className={'pt-1 w-full ' + (process && 'pt-4')}>
                  {soal?.soal_items.length > 0 &&
                    <div className="flex flex-col gap-5 ck-content">
                      {soal?.soal_items.map((s, i) => {
                        return <div key={i} className={'flex gap-2 items-start !leading-snug ' + (!(process || print) ? '!break-inside-avoid' : '')}>
                          <span>{s.num}</span>
                          <div className='flex flex-col gap-2'>
                            <SafeHtml html={s.text} />
                            {s.type === 'U' ?
                              <div className="flex flex-col">
                                <div className="italic">Jawaban:</div>
                                <SafeHtml html={s.answer} />
                              </div>
                              : s.type === 'IS' ?
                                <div className="flex flex-col">
                                  <div className="italic">Jawaban: {s.answer}</div>
                                </div>
                                : s.type === 'PG' ?
                                  <div className="flex flex-col gap-1">
                                    {s.options.map(v => {
                                      return <div key={v.key} className={`flex gap-2 ${s.corrects[v.key] && 'font-bold'}`}>
                                        <span>{v.key}.</span>
                                        <SafeHtml html={v.text} />
                                      </div>
                                    })}
                                  </div>
                                  : s.type === 'PGK' ?
                                    <div className="flex flex-col gap-1">
                                      {s.options.map(v => {
                                        return <div key={v.key} className={`flex gap-2 ${s.corrects[v.key] ? 'text-green-700' : 'text-red-700'}`}>
                                          <span className={(s.corrects[v.key] ? 'pt-1 ' : 'pt-1 ') + (process && '!pt-3')}>{s.corrects[v.key] ? <FaCheck className='w-4 h-4' /> : <FaTimes className='w-4 h-4' />}</span>
                                          <SafeHtml html={v.text} />
                                        </div>
                                      })}
                                    </div>
                                    : s.type === 'BS' ?
                                      <div className={'w-full max-w-xl overflow-x-auto rounded-lg border border-slate-200 bg-white ' + (!(process || print) ? '!break-inside-avoid' : '')}>
                                        <table className="w-full border-collapse text-sm">
                                          <thead className="bg-slate-50">
                                            <tr>
                                              <th className="p-3 text-left font-semibold text-slate-700">{s.labels?.[0] ?? 'Pernyataan'}</th>
                                              <th className="w-28 p-3 text-center font-semibold text-slate-700">{s.labels?.[1] ?? 'Benar/Salah'}</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {s.options.map((v) => {
                                              const isCorrect = Boolean(s.corrects?.[v.key]);
                                              return (
                                                <tr key={v.key} className="border-t border-slate-200">
                                                  <td className="p-3 align-top text-slate-600">
                                                    <SafeHtml html={v.text} />
                                                  </td>
                                                  <td className="p-3 align-top">
                                                    <div className="flex justify-center">
                                                         <Badge variant={isCorrect ? 'success' : 'destructive'} className={process && 'pt-0 pb-4'}>
                                                        {isCorrect ? 'Benar' : 'Salah'}
                                                      </Badge>
                                                    </div>
                                                  </td>
                                                </tr>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </div>
                                      : s.type === 'JD' ?
                                        <JdBlock s={s} process={process} print={print} lineId={lineId} />
                                        : null
                            }
                          </div>
                        </div>
                      })}
                    </div>
                  }
                </td>
              </tr>
              <tr>
                <td colSpan={2} className='pb-10'>
                  <table className="w-full !break-inside-avoid">
                    <tbody>
                      <tr>
                        <td align="right">
                          <table>
                            <tbody>
                              <tr>
                                <td className="pt-5">......................, ................................... {(new Date()).getFullYear()}</td>
                              </tr>
                              <tr>
                                <td align="left" className='pt-3'>Guru Mata Pelajaran,</td>
                              </tr>
                              <tr>
                                <td height="100"></td>
                              </tr>
                              <tr>
                                <td align="left">(........................................................)</td>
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
        )}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild><Button variant='outline' onClick={onClose}>Tutup</Button></DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
