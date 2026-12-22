import React, { useEffect, useState } from 'react'
import { Badge } from '../../components/ui/badge';
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Button } from '../../components/ui/button';
import { Loader2 } from 'lucide-react';
import { TbCircleDot } from 'react-icons/tb';
import { FaCheck, FaTimes } from 'react-icons/fa';
import { generateColor } from '../../utils/Helpers';
import Xarrow, { useXarrow, Xwrapper } from "react-xarrows";
import md5 from 'md5';
import { useAppStore } from '../../store/appStore';
import SafeHtml from '../../components/SafeHtml';

export default function View({ open = false, data = {}, loading = false, onClose }: any) {
  const [dta, setDta] = useState(data);
  const [show, setShow] = useState(open);
  const lint = useAppStore((state) => state.lineInterval);
  const setLint = useAppStore((state) => state.setLineInterval);
  const lineId = useAppStore((state) => state.lineId);
  const setLineId = useAppStore((state) => state.setLineId);
  const intervalRef = React.useRef(null);
  const updateXarrow = useXarrow();

  useEffect(() => {
    setShow(open);
    setDta(data);
  }, [open, data]);

  useEffect(() => {
    const shouldRun = show && dta?.type === 'JD';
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

    // Use a slower interval to reduce CPU usage (was 100ms, now 500ms)
    if (!intervalRef.current) {
      intervalRef.current = setInterval(() => updateXarrow(), 500);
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
  }, [show, dta?.type, updateXarrow, lint, lineId, setLineId, setLint]);

  return (
    <Dialog open={show} onOpenChange={(value) => {
      if (!value) {
        if (lint) {
          clearInterval(lint);
          setLint(null);
        }
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
        setLineId(null);
        onClose();
      }
    }}>
      <DialogContent className='max-w-4xl max-h-[90vh]'>
        <DialogHeader><DialogTitle>Soal Nomor {loading ? '...' : (dta.num ?? '')}</DialogTitle></DialogHeader>
        <DialogBody>
        {loading && (
          <div className="flex justify-center py-10">
            <Loader2 className='h-6 w-6 animate-spin' />
          </div>
        )}
        {!loading && (
          <div className="flex gap-2 ck-content">
            <div className="flex">{dta.num}.</div>
            <div className="flex flex-col gap-3 w-full">
              <SafeHtml className='relative' html={dta.text} />
              {dta.type === 'U' ?
                <div className="flex flex-col">
                  <div className="italic">Jawaban:</div>
                  <SafeHtml html={dta.answer} />
                </div>
                : dta.type === 'IS' ?
                  <div className="flex flex-col">
                    <div className="italic">Jawaban: {dta.answer}</div>
                  </div>
                  : dta.type === 'PG' ?
                    <div className="flex flex-col gap-1">
                      {(dta.options || []).map(v => {
                        return <div key={v.key} className={`flex gap-2 ${dta.corrects?.[v.key] && 'font-bold'}`}>
                          <span>{v.key}.</span>
                          <SafeHtml html={v.text} />
                        </div>
                      })}
                    </div>
                    : dta.type === 'PGK' ?
                      <div className="flex flex-col gap-1">
                        {(dta.options || []).map(v => {
                          const isCorrect = Boolean(dta.corrects?.[v.key]);
                          return <div key={v.key} className={`flex gap-2 ${isCorrect ? 'text-green-700' : 'text-red-700'}`}>
                            <span className={isCorrect ? 'pt-1' : 'pt-1.5'}>{isCorrect ? <FaCheck className='w-4 h-4' /> : <FaTimes className='w-4 h-4' />}</span>
                            <SafeHtml html={v.text} />
                          </div>
                        })}
                      </div>
                      : dta.type === 'BS' ?
                        <div className="w-full max-w-xl overflow-x-auto rounded-lg border border-slate-200 bg-white">
                          <table className="w-full border-collapse text-sm">
                            <thead className="bg-slate-50">
                              <tr>
                                <th className="p-3 text-left font-semibold text-slate-700">{dta.labels?.[0] ?? 'Pernyataan'}</th>
                                <th className="w-28 p-3 text-center font-semibold text-slate-700">{dta.labels?.[1] ?? 'Benar/Salah'}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(dta.options || []).map((v) => {
                                const isCorrect = Boolean(dta.corrects?.[v.key]);
                                return (
                                  <tr key={v.key} className="border-t border-slate-200">
                                    <td className="p-3 align-top text-slate-600">
                                      <SafeHtml html={v.text} />
                                    </td>
                                    <td className="p-3 align-top">
                                      <div className="flex justify-center">
                                         <Badge variant={isCorrect ? 'success' : 'destructive'}>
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
                        : dta.type === 'JD' ?
                          <>
                            <Table>
                              <TableHeader><TableRow>
                                <TableHead className='text-center'>{dta.labels?.[0] ?? ''}</TableHead>
                                <TableHead className='text-center'>{dta.labels?.[1] ?? ''}</TableHead>
                              </TableRow></TableHeader>
                              <TableBody>
                                <TableRow>
                                  <TableCell className='align-top w-6/12'>
                                    <div className='flex flex-col gap-5'>
                                      {(dta.options || []).map(v => {
                                        return <div key={v.key} className="flex justify-center gap-2 items-center">
                                          <SafeHtml className="bg-blue-50 p-2 rounded shadow" html={v.text} />
                                          <span id={`opt-${v.key}`}>
                                            <TbCircleDot className='w-7 h-7 text-blue-700' />
                                          </span>
                                        </div>
                                      })}
                                    </div>
                                  </TableCell>
                                  <TableCell className='align-top w-6/12'>
                                    <div className='flex flex-col gap-5'>
                                      {(dta.relations || []).map(v => {
                                        return <div key={v.key} className="flex justify-center gap-2 items-center">
                                          <span id={`rel-${v.key}`}>
                                            <TbCircleDot className='w-7 h-7 text-red-700' />
                                          </span>
                                          <SafeHtml className="flex bg-red-50 p-2 rounded shadow" html={v.text} />
                                        </div>
                                      })}
                                    </div>
                                  </TableCell>
                                </TableRow>
                              </TableBody>
                            </Table>
                            <Xwrapper>
                              {Object.keys(dta.corrects || {}).map(k => {
                                return dta.corrects?.[k] !== null && <Xarrow key={k + lineId} startAnchor='right' endAnchor='left' start={`opt-${k}`} end={`rel-${dta.corrects?.[k]}`} headShape='arrow1' headSize={3} showTail={true} tailShape='circle' tailSize={2} color={generateColor(md5('7' + k))} />
                              })}
                            </Xwrapper>
                          </>
                          : null
              }
            </div>
          </div>
        )}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild><Button variant='outline' onClick={() => onClose?.()}>Tutup</Button></DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
