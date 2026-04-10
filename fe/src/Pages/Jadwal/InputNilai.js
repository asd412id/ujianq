import axios from 'axios';
import { Alert, Badge, Button, Modal, Spinner, Table, TextInput } from 'flowbite-react'
import md5 from 'md5';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FaCheck, FaTimes } from 'react-icons/fa';
import { TbCircleDot } from 'react-icons/tb';
import Xarrow, { useXarrow, Xwrapper } from "react-xarrows";
import { generateColor, parseNumber } from '../../utils/Helpers';
import SafeHtml from '../../components/SafeHtml';
import EmptyState from '../../components/EmptyState';

export default function InputNilai({ open, id, onSubmit, onClose }) {
  const [show, setShow] = useState(false);
  const [lId, setLId] = useState(id);
  const [error, setError] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [nilais, setNilais] = useState([]);
  const [title, setTitle] = useState('...');
  const [total, setTotal] = useState(0);
  const [totalBobot, setTotalBobot] = useState(0);
  const [nSoal, setNSoal] = useState({});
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
    nSoal[e.target.id] = parseNumber(e.target.value);
    setNSoal({ ...nSoal });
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
    nSoal[e.target.id] = val;
    setNSoal({ ...nSoal });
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
    <Modal
      show={show}
      position='top-center'
      size={'screen-xl'}
      onClose={() => {
        setLId(null);
        setNilais([]);
        setLoaded(false);
        onClose();
      }}
    >
      <Modal.Header className='px-3 py-2'>
        Periksa Nilai {title}
      </Modal.Header>
      <Modal.Body className='ck-content'>
        {loaded ?
          nilais?.peserta_tests.length > 0 ?
            <div className="flex flex-col gap-3">
              {error !== null &&
                <div className="flex justify-center">
                  <Alert color={'failure'}>{error}</Alert>
                </div>
              }
              <Table striped={true} cellPadding={0} cellSpacing={0}>
                <Table.Head>
                  <Table.HeadCell className='px-2 py-2 text-center w-12'>NO.</Table.HeadCell>
                  <Table.HeadCell className='px-1'>TEKS</Table.HeadCell>
                  <Table.HeadCell className='px-1'>JENIS</Table.HeadCell>
                  <Table.HeadCell className='px-1'>JAWABAN</Table.HeadCell>
                  <Table.HeadCell className='px-1'>JAWABAN PESERTA</Table.HeadCell>
                  <Table.HeadCell className='px-1 text-center'>BOBOT</Table.HeadCell>
                  <Table.HeadCell className='px-1 text-center'>MAKS</Table.HeadCell>
                  <Table.HeadCell className='px-1'>NILAI</Table.HeadCell>
                </Table.Head>
                <Table.Body>
                  {nilais?.peserta_tests.map((v, i) => {
                    return <Table.Row key={i} valign='top'>
                      <Table.Cell className='px-2 py-2 align-top text-center whitespace-nowrap'>{i + 1}.</Table.Cell>
                      <Table.Cell className='px-1 py-2 align-top'>
                        <SafeHtml className='leading-snug [&_p]:m-0 [&_h1]:m-0 [&_h2]:m-0 [&_h3]:m-0 [&_h4]:m-0 [&_h5]:m-0 [&_h6]:m-0 [&_ul]:my-0 [&_ol]:my-0 [&_figure]:m-0 [&_img]:inline-block' html={v.text} />
                      </Table.Cell>
                      <Table.Cell className='px-1 py-2 align-top'>{v.type}</Table.Cell>
                      <Table.Cell className='px-1 py-2 align-top'>
                        {v.type === 'IS' ?
                          <>{v.answer}</>
                          : v.type === 'U' ?
                            <SafeHtml html={v.answer} />
                            : v.type === 'PG' ?
                              <div className="flex flex-col gap-1">
                                {
                                  v.soal_item.options?.map(e => {
                                    return <div key={e.key} className={`flex gap-2 ${v.soal_item.corrects[e.key] && 'font-bold'}`}>
                                      <span>{e.key}.</span>
                                      <SafeHtml html={e.text} />
                                    </div>
                                  })
                                }
                              </div>
                              : v.type === 'PGK' ?
                                <div className="flex flex-col gap-1">
                                  {
                                    v.soal_item.options?.map(e => {
                                      return <div key={e.key} className={`flex gap-2 ${v.soal_item.corrects[e.key] ? 'text-green-600' : 'text-red-600'}`}>
                                        <span className={'pt-1'}>{v.soal_item.corrects[e.key] ? <FaCheck className='w-4 h-4' /> : <FaTimes className='w-4 h-4' />}</span>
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
                                          <th className="p-2 text-left font-semibold text-slate-700">{v.soal_item.labels?.[0] ?? 'Pernyataan'}</th>
                                          <th className="w-28 p-2 text-center font-semibold text-slate-700">{v.soal_item.labels?.[1] ?? 'Benar/Salah'}</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {(v.soal_item.options || []).map((e) => {
                                          const isCorrect = Boolean(v.soal_item.corrects?.[e.key]);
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
                                        <Table.Head>
                                          <Table.HeadCell className='text-center'>{v.soal_item.labels[0]}</Table.HeadCell>
                                          <Table.HeadCell className='text-center'>{v.soal_item.labels[1]}</Table.HeadCell>
                                        </Table.Head>
                                        <Table.Body>
                                          <Table.Row>
                                            <Table.Cell className='align-top w-6/12'>
                                              <div className='flex flex-col gap-5'>
                                                {v.soal_item.options.map(e => {
                                                  return <div key={e.key} className="flex justify-center gap-2 items-center">
                                                    <SafeHtml className="bg-blue-50 p-2 rounded shadow" html={e.text} />
                                                    <span id={`jopt-${v.id}-${e.key}`}>
                                                      <TbCircleDot className='w-7 h-7 text-blue-700' />
                                                    </span>
                                                  </div>
                                                })}
                                              </div>
                                            </Table.Cell>
                                            <Table.Cell className='align-top w-6/12'>
                                              <div className='flex flex-col gap-5'>
                                                {v.soal_item.relations.map(e => {
                                                  return <div key={e.key} className="flex justify-center gap-2 items-center">
                                                    <span id={`jrel-${v.id}-${e.key}`}>
                                                      <TbCircleDot className='w-7 h-7 text-red-700' />
                                                    </span>
                                                    <SafeHtml className="flex bg-red-50 p-2 rounded shadow" html={e.text} />
                                                  </div>
                                                })}
                                              </div>
                                            </Table.Cell>
                                          </Table.Row>
                                        </Table.Body>
                                      </Table>
                                      <Xwrapper>
                                        {v.soal_item?.corrects !== null && Object.keys(v.soal_item.corrects).map(k => {
                                          return v.soal_item.corrects[k] !== null && <Xarrow key={k + lineId} startAnchor='right' endAnchor='left' start={`jopt-${v.id}-${k}`} end={`jrel-${v.id}-${v.soal_item.corrects[k]}`} headShape='arrow1' headSize={3} showTail={true} tailShape='circle' tailSize={2} color={generateColor(`${md5('7' + k)}`)} />
                                        })}
                                      </Xwrapper>
                                    </>
                                    : null}
                      </Table.Cell>
                      <Table.Cell className='px-1 py-2 align-top'>
                        {v.type === 'IS' ?
                          v.jawaban !== null ?
                            <SafeHtml html={v.jawaban?.answer} />
                            : <div className="flex"><Badge color={'failure'}>SOAL TIDAK DIJAWAB</Badge></div>
                          : v.type === 'U' ?
                            v.jawaban !== null ?
                              <SafeHtml html={v.jawaban?.answer} />
                              : <div className="flex"><Badge color={'failure'}>SOAL TIDAK DIJAWAB</Badge></div>
                            : v.type === 'PG' ?
                              v.jawaban !== null ?
                                <div className="flex flex-col gap-1">
                                  {
                                    v.soal_item.options?.map(e => {
                                      return <div key={e.key} className={`flex gap-2 ${v.jawaban?.corrects[e.key] && 'font-bold'}`}>
                                        <span>{e.key}.</span>
                                        <SafeHtml html={e.text} />
                                      </div>
                                    })
                                  }
                                </div>
                                : <div className="flex"><Badge color={'failure'}>SOAL TIDAK DIJAWAB</Badge></div>
                              : v.type === 'PGK' ?
                                v.jawaban !== null ?
                                  <div className="flex flex-col gap-1">
                                    {
                                      v.soal_item.options?.map(e => {
                                        return <div key={e.key} className={`flex gap-2 ${v.jawaban?.corrects[e.key] ? 'text-green-600' : 'text-red-600'}`}>
                                          <span className={'pt-1'}>{v.jawaban?.corrects[e.key] ? <FaCheck className='w-4 h-4' /> : <FaTimes className='w-4 h-4' />}</span>
                                          <SafeHtml html={e.text} />
                                        </div>
                                      })
                                    }
                                  </div>
                                  : <div className="flex"><Badge color={'failure'}>SOAL TIDAK DIJAWAB</Badge></div>
                                : v.type === 'BS' ?
                                  v.jawaban !== null ?
                                    <div className="w-full max-w-xl overflow-x-auto rounded-lg border border-slate-200 bg-white">
                                      <table className="w-full border-collapse text-sm">
                                        <thead className="bg-slate-50">
                                          <tr>
                                            <th className="p-2 text-left font-semibold text-slate-700">{v.soal_item.labels?.[0] ?? 'Pernyataan'}</th>
                                            <th className="w-28 p-2 text-center font-semibold text-slate-700">{v.soal_item.labels?.[1] ?? 'Benar/Salah'}</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {(v.soal_item.options || []).map((e) => {
                                            const isCorrect = Boolean(v.jawaban?.corrects?.[e.key]);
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
                                    : <div className="flex"><Badge color={'failure'}>SOAL TIDAK DIJAWAB</Badge></div>
                                  : v.type === 'JD' ?
                                    v.jawaban !== null ?
                                      <>
                                        <Table className='w-full'>
                                          <Table.Head>
                                            <Table.HeadCell className='text-center'>{v.soal_item.labels[0]}</Table.HeadCell>
                                            <Table.HeadCell className='text-center'>{v.soal_item.labels[1]}</Table.HeadCell>
                                          </Table.Head>
                                          <Table.Body>
                                            <Table.Row>
                                              <Table.Cell className='align-top w-6/12'>
                                                <div className='flex flex-col gap-5'>
                                                  {v.soal_item.options.map(e => {
                                                    return <div key={e.key} className="flex justify-center gap-2 items-center">
                                                      <SafeHtml className="bg-blue-50 p-2 rounded shadow" html={e.text} />
                                                      <span id={`popt-${v.id}-${e.key}`}>
                                                        <TbCircleDot className='w-7 h-7 text-blue-700' />
                                                      </span>
                                                    </div>
                                                  })}
                                                </div>
                                              </Table.Cell>
                                              <Table.Cell className='align-top w-6/12'>
                                                <div className='flex flex-col gap-5'>
                                                  {v.soal_item.relations.map(e => {
                                                    return <div key={e.key} className="flex justify-center gap-2 items-center">
                                                      <span id={`prel-${v.id}-${e.key}`}>
                                                        <TbCircleDot className='w-7 h-7 text-red-700' />
                                                      </span>
                                                      <SafeHtml className="flex bg-red-50 p-2 rounded shadow" html={e.text} />
                                                    </div>
                                                  })}
                                                </div>
                                              </Table.Cell>
                                            </Table.Row>
                                          </Table.Body>
                                        </Table>
                                        <Xwrapper>
                                          {v.jawaban !== null && Object.keys(v.jawaban?.corrects).map(k => {
                                            return v.jawaban?.corrects[k] !== null && <Xarrow key={k + lineId} startAnchor='right' endAnchor='left' start={`popt-${v.id}-${k}`} end={`prel-${v.id}-${v.jawaban?.corrects[k]}`} headShape='arrow1' headSize={3} showTail={true} tailShape='circle' tailSize={2} color={generateColor(`${md5('7' + k)}`)} />
                                          })}
                                        </Xwrapper>
                                      </> : <div className="flex"><Badge color={'failure'}>SOAL TIDAK DIJAWAB</Badge></div>
                                    : null}
                      </Table.Cell>
                      <Table.Cell className='px-1 py-2 align-top text-center'>
                        {v.bobot}
                      </Table.Cell>
                      <Table.Cell className='px-1 py-2 align-top text-center'>
                        {totalBobot > 0 ? (v.bobot / totalBobot * 100).toFixed(2) : v.bobot}
                      </Table.Cell>
                      <Table.Cell className='px-1 py-2 align-top'>
                        <TextInput type={'text'} onWheel={(e) => e.target.blur()} id={v.id} value={nSoal[v.id]} onChange={handleChange} onBlur={handleBlur} className='w-16' />
                      </Table.Cell>
                    </Table.Row>
                  })}
                  <Table.Row className='text-lg font-bold'>
                    <Table.HeadCell colSpan={7} align='right'>TOTAL NILAI</Table.HeadCell>
                    <Table.HeadCell>{total.toFixed(2)}</Table.HeadCell>
                  </Table.Row>
                </Table.Body>
              </Table>
              <div className="flex justify-end">
                <Button type='button' disabled={disabled} onClick={simpanNilai}>SIMPAN NILAI</Button>
              </div>
            </div>
            : <EmptyState title='Data tidak tersedia' description='Tidak ada data penilaian yang dapat ditampilkan.' compact={true} />
          : <div className='flex justify-center'><Spinner size={'xl'} /></div>}
      </Modal.Body>
    </Modal>
  )
}
