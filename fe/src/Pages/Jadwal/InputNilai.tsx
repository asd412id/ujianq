import axios from 'axios';
import md5 from 'md5';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FaCheck, FaTimes } from 'react-icons/fa';
import { TbCircleDot } from 'react-icons/tb';
import Xarrow, { useXarrow, Xwrapper } from "react-xarrows";
import { generateColor, parseNumber } from '../../utils/Helpers';
import SafeHtml from '../../components/SafeHtml';
import EmptyState from '../../components/EmptyState';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody } from '../../components/ui/dialog';
import { Loader2 } from 'lucide-react';
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '../../components/ui/table';

export default function InputNilai({ open, id, onSubmit, onClose }: any) {
  const [show, setShow] = useState(false);
  const [lId, setLId] = useState(id);
  const [error, setError] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [nilais, setNilais] = useState<any>([]);
  const [title, setTitle] = useState('...');
  const [total, setTotal] = useState(0);
  const [totalBobot, setTotalBobot] = useState(0);
  const [nSoal, setNSoal] = useState<any>({});
  const [disabled, setDisabled] = useState(false);
  const updateXarrow = useXarrow();
  const updateXarrowRef = useRef(updateXarrow);
  const xarrowIntervalRef = useRef(null);

  const lineId = useMemo(() => {
    return `line-${String(lId ?? '')}`;
  }, [lId]);

  useEffect(() => {
    updateXarrowRef.current = updateXarrow;
  }, [updateXarrow]);

  useEffect(() => {
    setShow(open);
    if (open) {
      setLId(id);
    }
    setError(null);
    setLoaded(false);
    setDisabled(false);
    setNSoal({});
    setTotal(0);
  }, [open, id]);

  const getLogin = useCallback(async () => {
    try {
      const res = await axios.get(`/nilais/${lId}`);
      setNilais(res.data);
      setTotalBobot(parseFloat(res.data?.total_bobot) || 0);
      setTitle(`${res.data?.peserta?.name} (${res.data?.peserta?.ruang}) - ${res.data?.jadwal?.name}`);
      setLoaded(true);
    } catch (error) {
      setError(error?.response?.data?.message || error.message);
    }
  }, [lId]);

  useEffect(() => {
    if (lId) {
      getLogin();
    }
  }, [getLogin, lId]);

  useEffect(() => {
    if (nilais?.peserta_tests?.length) {
      const nextNSoal = {};
      const tn = nilais.peserta_tests.map((e) => {
        nextNSoal[e.id] = e.nilai;
        return e.nilai;
      }).reduce((a, b) => a + b);

      setNSoal(nextNSoal);
      setTotal(tn);
    }
  }, [nilais]);

  useEffect(() => {
    if (xarrowIntervalRef.current) {
      clearInterval(xarrowIntervalRef.current);
      xarrowIntervalRef.current = null;
    }

    if (!show) {
      return;
    }

    const hasJodohkan = Array.isArray(nilais?.peserta_tests) && nilais.peserta_tests.some((v) => v?.type === 'JD');
    if (!hasJodohkan) {
      return;
    }

    xarrowIntervalRef.current = setInterval(() => {
      try {
        updateXarrowRef.current?.();
      } catch (e) {
      }
    }, 100);

    return () => {
      if (xarrowIntervalRef.current) {
        clearInterval(xarrowIntervalRef.current);
        xarrowIntervalRef.current = null;
      }
    };
  }, [nilais, show]);

  useEffect(() => {
    if (Object.keys(nSoal).length) {
      setTotal(Object.keys(nSoal).map(k => nSoal[k]).reduce((a, b) => (isNaN(parseFloat(a)) ? 0 : parseFloat(a)) + (isNaN(parseFloat(b)) ? 0 : parseFloat(b))));
    }
  }, [nSoal]);

 

  const handleChange = (e) => {
    setNSoal(prev => ({ ...prev, [e.target.id]: parseNumber(e.target.value) }));
  }

  const handleBlur = (e) => {
    let val = parseFloat(nSoal[e.target.id]);
    if (isNaN(val)) val = 0;
    // Clamp to max allowed for this question when weighted scoring active
    if (totalBobot > 0) {
      const pt = nilais?.peserta_tests?.find(p => String(p.id) === e.target.id);
      if (pt) {
        const maxNilai = parseFloat(((pt.bobot / totalBobot) * 100).toFixed(2));
        val = Math.max(0, Math.min(val, maxNilai));
      }
    }
    setNSoal(prev => ({ ...prev, [e.target.id]: val }));
  }

  const simpanNilai = async (e) => {
    e.preventDefault();
    setDisabled(true);
    try {
      const res = await axios.patch(`/nilais/${lId}`, nSoal);
      setLId(null);
      setNilais([]);
      setLoaded(false);
      setDisabled(false);
      onSubmit(res);
    } catch (error) {
      setError('Tidak dapat menyimpan nilai');
      setDisabled(false);
      setTimeout(() => {
        setError(null);
      }, 3000);
    }
  }

  return (
    <Dialog open={show} onOpenChange={(value) => {
      if (!value) {
        setLId(null);
        setNilais([]);
        setLoaded(false);
        onClose();
      }
    }}>
      <DialogContent className='max-w-[calc(100vw-1rem)] sm:max-w-[calc(100vw-2rem)] xl:max-w-6xl'>
      <DialogHeader>
        <DialogTitle>Periksa Nilai {title}</DialogTitle>
      </DialogHeader>
      <DialogBody className='ck-content'>
        {loaded ?
          nilais?.peserta_tests.length > 0 ?
            <div className="flex flex-col gap-3">
              {error !== null &&
                <div className="flex justify-center">
                  <Alert variant='destructive'><AlertDescription>Terjadi kesalahan. Silakan coba lagi.</AlertDescription></Alert>
                </div>
              }
              <Table>
                <TableHeader>
                  <TableRow>
                  <TableHead className='px-2 py-2 text-center w-12'>No.</TableHead>
                  <TableHead className='px-1'>Teks</TableHead>
                  <TableHead className='px-1'>Jenis</TableHead>
                  <TableHead className='px-1'>Jawaban</TableHead>
                  <TableHead className='px-1'>Jawaban Peserta</TableHead>
                  <TableHead className='px-1 text-center'>Bobot</TableHead>
                  <TableHead className='px-1 text-center'>Maks</TableHead>
                  <TableHead className='px-1'>Nilai</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {nilais?.peserta_tests.map((v, i) => {
                    return <TableRow key={i}>
                      <TableCell className='px-2 py-2 align-top text-center whitespace-nowrap'>{i + 1}.</TableCell>
                      <TableCell className='px-1 py-2 align-top'>
                        <SafeHtml className='leading-snug [&_p]:m-0 [&_h1]:m-0 [&_h2]:m-0 [&_h3]:m-0 [&_h4]:m-0 [&_h5]:m-0 [&_h6]:m-0 [&_ul]:my-0 [&_ol]:my-0 [&_figure]:m-0 [&_img]:inline-block' html={v.text} />
                      </TableCell>
                      <TableCell className='px-1 py-2 align-top'>{v.type}</TableCell>
                      <TableCell className='px-1 py-2 align-top'>
                        {v.type === 'IS' ?
                          <>{v.answer}</>
                          : v.type === 'U' ?
                            <SafeHtml html={v.answer} />
                            : v.type === 'PG' ?
                              <div className="flex flex-col gap-1">
                                {
                                  v.soalItem.options?.map(e => {
                                    return <div key={e.key} className={`flex gap-2 ${v.soalItem.corrects[e.key] && 'font-bold'}`}>
                                      <span>{e.key}.</span>
                                      <SafeHtml html={e.text} />
                                    </div>
                                  })
                                }
                              </div>
                              : v.type === 'PGK' ?
                                <div className="flex flex-col gap-1">
                                  {
                                    v.soalItem.options?.map(e => {
                                      return <div key={e.key} className={`flex gap-2 ${v.soalItem.corrects[e.key] ? 'text-green-600' : 'text-red-600'}`}>
                                        <span className={'pt-1'}>{v.soalItem.corrects[e.key] ? <FaCheck className='w-4 h-4' /> : <FaTimes className='w-4 h-4' />}</span>
                                        <SafeHtml html={e.text} />
                                      </div>
                                    })
                                  }
                                </div>
                                : v.type === 'BS' ?
                                  <div className="w-full max-w-xl overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                    <table className="w-full border-collapse text-sm">
                                      <thead className="bg-slate-50">
                                        <tr>
                                          <th className="p-2 text-left font-semibold text-slate-700">{v.soalItem.labels?.[0] ?? 'Pernyataan'}</th>
                                          <th className="w-28 p-2 text-center font-semibold text-slate-700">{v.soalItem.labels?.[1] ?? 'Benar/Salah'}</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {(v.soalItem.options || []).map((e) => {
                                          const isCorrect = Boolean(v.soalItem.corrects?.[e.key]);
                                          return (
                                            <tr key={e.key} className="border-t border-slate-200">
                                              <td className="p-2 align-top text-slate-600">
                                                <SafeHtml className='leading-snug [&_p]:m-0 [&_ul]:my-0 [&_ol]:my-0 [&_figure]:m-0' html={e.text} />
                                              </td>
                                              <td className="p-2 align-top">
                                                <div className="flex justify-center">
                                                  <Badge color={isCorrect ? 'success' : 'failure'}>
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
                                  : v.type === 'JD' ?
                                    <>
                                      <Table className='w-full'>
<TableHeader>
                                           <TableRow>
                                           <TableHead className='text-center'>{v.soalItem.labels[0]}</TableHead>
                                           <TableHead className='text-center'>{v.soalItem.labels[1]}</TableHead>
                                           </TableRow>
                                         </TableHeader>
                                         <TableBody>
                                           <TableRow>
                                             <TableCell className='align-top w-6/12'>
                                              <div className='flex flex-col gap-5'>
                                                {v.soalItem.options.map(e => {
                                                  return <div key={e.key} className="flex justify-center gap-2 items-center">
                                                    <SafeHtml className="bg-blue-50 p-2 rounded shadow" html={e.text} />
                                                    <span id={`jopt-${v.id}-${e.key}`}>
                                                      <TbCircleDot className='w-7 h-7 text-blue-700' />
                                                    </span>
                                                  </div>
                                                })}
                                              </div>
                                             </TableCell>
                                             <TableCell className='align-top w-6/12'>
                                              <div className='flex flex-col gap-5'>
                                                {v.soalItem.relations.map(e => {
                                                  return <div key={e.key} className="flex justify-center gap-2 items-center">
                                                    <span id={`jrel-${v.id}-${e.key}`}>
                                                      <TbCircleDot className='w-7 h-7 text-red-700' />
                                                    </span>
                                                    <SafeHtml className="flex bg-red-50 p-2 rounded shadow" html={e.text} />
                                                  </div>
                                                })}
                                              </div>
                                             </TableCell>
                                           </TableRow>
                                         </TableBody>
                                       </Table>
                                      <Xwrapper>
                                        {v.soalItem?.corrects !== null && Object.keys(v.soalItem.corrects).map(k => {
                                          return v.soalItem.corrects[k] !== null && <Xarrow key={k + lineId} startAnchor='right' endAnchor='left' start={`jopt-${v.id}-${k}`} end={`jrel-${v.id}-${v.soalItem.corrects[k]}`} headShape='arrow1' headSize={3} showTail={true} tailShape='circle' tailSize={2} color={generateColor(`${md5('7' + k)}`)} />
                                        })}
                                      </Xwrapper>
                                    </>
                                    : null}
                      </TableCell>
                      <TableCell className='px-1 py-2 align-top'>
                        {v.type === 'IS' ?
                          v.jawaban !== null ?
                            <SafeHtml html={v.jawaban?.answer} />
                            : <div className="flex"><Badge variant='destructive'>Soal tidak dijawab</Badge></div>
                          : v.type === 'U' ?
                            v.jawaban !== null ?
                              <SafeHtml html={v.jawaban?.answer} />
                              : <div className="flex"><Badge variant='destructive'>Soal tidak dijawab</Badge></div>
                            : v.type === 'PG' ?
                              v.jawaban !== null ?
                                <div className="flex flex-col gap-1">
                                  {
                                    v.soalItem.options?.map(e => {
                                      return <div key={e.key} className={`flex gap-2 ${v.jawaban?.corrects[e.key] && 'font-bold'}`}>
                                        <span>{e.key}.</span>
                                        <SafeHtml html={e.text} />
                                      </div>
                                    })
                                  }
                                </div>
                                : <div className="flex"><Badge variant='destructive'>Soal tidak dijawab</Badge></div>
                              : v.type === 'PGK' ?
                                v.jawaban !== null ?
                                  <div className="flex flex-col gap-1">
                                    {
                                      v.soalItem.options?.map(e => {
                                        return <div key={e.key} className={`flex gap-2 ${v.jawaban?.corrects[e.key] ? 'text-green-600' : 'text-red-600'}`}>
                                          <span className={'pt-1'}>{v.jawaban?.corrects[e.key] ? <FaCheck className='w-4 h-4' /> : <FaTimes className='w-4 h-4' />}</span>
                                          <SafeHtml html={e.text} />
                                        </div>
                                      })
                                    }
                                  </div>
                                  : <div className="flex"><Badge variant='destructive'>Soal tidak dijawab</Badge></div>
                                : v.type === 'BS' ?
                                  v.jawaban !== null ?
                                    <div className="w-full max-w-xl overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                      <table className="w-full border-collapse text-sm">
                                        <thead className="bg-slate-50">
                                          <tr>
                                            <th className="p-2 text-left font-semibold text-slate-700">{v.soalItem.labels?.[0] ?? 'Pernyataan'}</th>
                                            <th className="w-28 p-2 text-center font-semibold text-slate-700">{v.soalItem.labels?.[1] ?? 'Benar/Salah'}</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {(v.soalItem.options || []).map((e) => {
                                            const isCorrect = Boolean(v.jawaban?.corrects?.[e.key]);
                                            return (
                                              <tr key={e.key} className="border-t border-slate-200">
                                                <td className="p-2 align-top text-slate-600">
                                                  <SafeHtml className='leading-snug [&_p]:m-0 [&_ul]:my-0 [&_ol]:my-0 [&_figure]:m-0' html={e.text} />
                                                </td>
                                                <td className="p-2 align-top">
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
                                    : <div className="flex"><Badge variant='destructive'>Soal tidak dijawab</Badge></div>
                                  : v.type === 'JD' ?
                                    v.jawaban !== null ?
                                      <>
                                        <Table className='w-full'>
                                          <TableHeader>
                                            <TableHead className='text-center'>{v.soalItem.labels[0]}</TableHead>
                                            <TableHead className='text-center'>{v.soalItem.labels[1]}</TableHead>
                                          </TableHeader>
                                          <TableBody>
                                            <TableRow>
                                              <TableCell className='align-top w-6/12'>
                                                <div className='flex flex-col gap-5'>
                                                  {v.soalItem.options.map(e => {
                                                    return <div key={e.key} className="flex justify-center gap-2 items-center">
                                                      <SafeHtml className="bg-blue-50 p-2 rounded shadow" html={e.text} />
                                                      <span id={`popt-${v.id}-${e.key}`}>
                                                        <TbCircleDot className='w-7 h-7 text-blue-700' />
                                                      </span>
                                                    </div>
                                                  })}
                                                </div>
                                              </TableCell>
                                              <TableCell className='align-top w-6/12'>
                                                <div className='flex flex-col gap-5'>
                                                  {v.soalItem.relations.map(e => {
                                                    return <div key={e.key} className="flex justify-center gap-2 items-center">
                                                      <span id={`prel-${v.id}-${e.key}`}>
                                                        <TbCircleDot className='w-7 h-7 text-red-700' />
                                                      </span>
                                                      <SafeHtml className="flex bg-red-50 p-2 rounded shadow" html={e.text} />
                                                    </div>
                                                  })}
                                                </div>
                                              </TableCell>
                                            </TableRow>
                                          </TableBody>
                                        </Table>
                                        <Xwrapper>
                                          {v.jawaban !== null && Object.keys(v.jawaban?.corrects).map(k => {
                                            return v.jawaban?.corrects[k] !== null && <Xarrow key={k + lineId} startAnchor='right' endAnchor='left' start={`popt-${v.id}-${k}`} end={`prel-${v.id}-${v.jawaban?.corrects[k]}`} headShape='arrow1' headSize={3} showTail={true} tailShape='circle' tailSize={2} color={generateColor(`${md5('7' + k)}`)} />
                                          })}
                                        </Xwrapper>
                                      </> : <div className="flex"><Badge variant='destructive'>Soal tidak dijawab</Badge></div>
                                    : null}
                      </TableCell>
                      <TableCell className='px-1 py-2 align-top text-center'>
                        {v.bobot}
                      </TableCell>
                      <TableCell className='px-1 py-2 align-top text-center'>
                        {totalBobot > 0 ? (v.bobot / totalBobot * 100).toFixed(2) : v.bobot}
                      </TableCell>
                      <TableCell className='px-1 py-2 align-top'>
                        <Input type='text' onWheel={(e) => (e.target as HTMLInputElement).blur()} id={v.id} value={nSoal[v.id] ?? ''} onChange={handleChange} onBlur={handleBlur} className='w-16' />
                      </TableCell>
                    </TableRow>
                  })}
                  <TableRow className='text-lg font-bold'>
                    <TableHead colSpan={7} className='text-right'>Total Nilai</TableHead>
                    <TableHead>{total.toFixed(2)}</TableHead>
                  </TableRow>
                </TableBody>
              </Table>
              <div className="flex justify-end">
                <Button type='button' disabled={disabled} onClick={simpanNilai}>Simpan Nilai</Button>
              </div>
            </div>
            : <EmptyState title='Data tidak tersedia' description='Tidak ada data penilaian yang dapat ditampilkan.' compact={true} />
          : <div className='flex justify-center'><Loader2 className='h-8 w-8 animate-spin' /></div>}
      </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
