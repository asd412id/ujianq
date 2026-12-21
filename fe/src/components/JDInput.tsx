import { Button, Table, TextInput } from 'flowbite-react';
import React, { useEffect, useRef, useState } from 'react'
import { TbCircleDot } from 'react-icons/tb';
import Editor from './Editor';
import { alphabetRange, generateColor } from '../utils/Helpers';
import Xarrow, { useXarrow } from "react-xarrows";
import md5 from 'md5';
import SafeHtml from './SafeHtml';

export default function JDInput({ options = [], corrects = [], relations = [], labels = ['', ''], onChange }: any) {
  const [opts, setOpts] = useState(options);
  const [crts, setCrts] = useState(corrects);
  const [rlts, setRlts] = useState(relations);
  const [lbls, setLbls] = useState(labels)
  const [ready, setReady] = useState(null);
  const updateXarrow = useXarrow();
  const updateXarrowRef = useRef(updateXarrow);

  const containerRef = useRef(null);
  const lineIdRef = useRef('line-' + Math.random().toString(36).slice(2, 10));
  const [hideElementA, setHideElementA] = useState([]);
  const [hideElementB, setHideElementB] = useState([]);

  useEffect(() => {
    updateXarrowRef.current = updateXarrow;
  }, [updateXarrow]);

  useEffect(() => {
    setOpts(options);
    setCrts(corrects);
    setRlts(relations);
    setLbls(labels.length ? labels : ['', '']);
    setHideElementA((prev) => options.map((_, i) => ({ hide: prev[i]?.hide ?? true })));
    setHideElementB((prev) => relations.map((_, i) => ({ hide: prev[i]?.hide ?? true })));
  }, [options, corrects, labels, relations]);

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      requestAnimationFrame(() => updateXarrowRef.current?.());
    });
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    updateXarrowRef.current?.();
  }, [crts, hideElementA, hideElementB, opts, rlts]);

  const showElement = (i, type) => {
    if (type === 'A') {
      setHideElementA((prev) => {
        const next = [...prev];
        next[i] = { hide: !next[i]?.hide };
        return next;
      });
    } else {
      setHideElementB((prev) => {
        const next = [...prev];
        next[i] = { hide: !next[i]?.hide };
        return next;
      });
    }
  }

  return (
    <div ref={containerRef} className="flex flex-col gap-2">
      <Table className='!text-base'>
        <Table.Head>
          <Table.HeadCell className='w-6/12'>
            <TextInput value={lbls[0]} onChange={e => {
              const newLbls = [...lbls];
              newLbls[0] = e.target.value;
              setLbls(newLbls);
              onChange(opts, rlts, crts, newLbls);
            }} placeholder='Label Pernyataan Pilihan Kiri' />
          </Table.HeadCell>
          <Table.HeadCell className='w-6/12'>
            <TextInput value={lbls[1]} onChange={e => {
              const newLbls = [...lbls];
              newLbls[1] = e.target.value;
              setLbls(newLbls);
              onChange(opts, rlts, crts, newLbls);
            }} placeholder='Label Pernyataan Pilihan Kanan' />
          </Table.HeadCell>
        </Table.Head>
        <Table.Body className="divide-y">
          <Table.Row className="bg-white dark:border-gray-700 dark:bg-gray-800">
            <Table.Cell className="text-gray-900 dark:text-white md:pr-16 pr-5  items-start align-top">
              <div className="flex flex-col gap-4">
                <div className="flex">
                  <div className="flex">
                    <Button size={`xs`} disabled={opts.length >= 26} onClick={() => {
                      if (opts.length >= 26) return;
                      const k = alphabetRange('A', 'Z')[opts.length];
                      const newOpts = [...opts, { key: k, text: null }];
                      const newCrts = { ...crts, [k]: null };
                      setCrts(newCrts);
                      setOpts(newOpts);
                      onChange(newOpts, rlts, newCrts, lbls);
                    }}>Tambah Pilihan</Button>
                  </div>
                </div>
                {opts.map((v, i) => {
                  return <div key={i} className='flex flex-col w-full gap-1'>
                    <div className="flex">
                      <div className="flex gap-1">
                        <Button size={'xs'} color='dark' pill={true} onClick={() => showElement(i, 'A')}>{hideElementA[i]?.hide ? 'Edit' : 'Selesai'}</Button>
                        <Button size={'xs'} color='failure' pill={true} onClick={() => {
                          const newOpts = opts.filter((_, idx) => idx !== i).map((v, idx) => ({
                            ...v,
                            key: alphabetRange('A', 'Z')[idx]
                          }));
                          const newCrts: any = {};
                          newOpts.forEach((v) => { newCrts[v.key] = null; });
                          const newHide = hideElementA.filter((_, idx) => idx !== i);
                          setHideElementA(newHide);
                          setOpts(newOpts);
                          setCrts(newCrts);
                          onChange(newOpts, rlts, newCrts, lbls);
                        }}>Hapus</Button>
                      </div>
                    </div>
                    <div className="flex gap-2 items-center">
                      {(hideElementA.length > 0 && hideElementA[i]?.hide === true) || hideElementA[i] === undefined ?
                        <SafeHtml onDoubleClick={() => showElement(i, 'A')} className='p-3 w-full border-2 border-dashed rounded border-gray-300' html={v.text ?? '<p><i>Pilihan belum diisi</i></p>'} />
                        :
                        <Editor value={v.text} onChange={e => {
                          const newOpts = opts.map((o, idx) => idx === i ? { ...o, text: e } : o);
                          setOpts(newOpts);
                          onChange(newOpts, rlts, crts, lbls);
                        }} />
                      }
                      <span id={`opt-${v.key}`} className={`cursor-pointer ` + (v.key === ready && 'ring-2 rounded-full ring-yellow-300 bg-yellow-200')} onClick={() => {
                        const newCrts = { ...crts, [v.key]: null };
                        setCrts(newCrts);
                        setReady(v.key);
                        onChange(opts, rlts, newCrts, lbls);
                      }}>
                        <TbCircleDot className='w-7 h-7 text-blue-700' />
                      </span>
                    </div>
                  </div>
                })}
              </div>
            </Table.Cell>
            <Table.Cell className="text-gray-900 dark:text-white md:pl-16 pl-5  items-start align-top">
              <div className="flex flex-col gap-4">
                <div className="flex justify-end">
                  <div className="flex">
                    <Button size={`xs`} onClick={() => {
                      if (rlts.length >= 26) return;
                      const k = alphabetRange('A', 'Z')[rlts.length];
                      const newRlts = [...rlts, { key: k, text: null }];
                      setRlts(newRlts);
                      onChange(opts, newRlts, crts, lbls);
                    }}>Tambah Pilihan</Button>
                  </div>
                </div>
                {rlts.map((v, i) => {
                  return <div key={i} className='flex flex-col w-full gap-1'>
                    <div className="flex justify-end">
                      <div className="flex gap-1">
                        <Button size={'xs'} color='dark' pill={true} onClick={() => showElement(i, 'B')}>{hideElementB[i]?.hide ? 'Edit' : 'Selesai'}</Button>
                        <Button size={'xs'} color='failure' pill={true} onClick={() => {
                          const newRlts = rlts.filter((_, idx) => idx !== i);
                          const newCrts: any = {};
                          opts.forEach((v) => { newCrts[v.key] = null; });
                          const newHide = hideElementB.filter((_, idx) => idx !== i);
                          setHideElementB(newHide);
                          setRlts(newRlts);
                          setCrts(newCrts);
                          onChange(opts, newRlts, newCrts, lbls);
                        }}>Hapus</Button>
                      </div>
                    </div>
                    <div className="flex gap-2 items-center">
                      <span id={`rel-${v.key}`} className='cursor-pointer' onClick={() => {
                        if (ready !== null) {
                          const newCrts = { ...crts, [ready]: v.key };
                          setCrts(newCrts);
                          setReady(null);
                          onChange(opts, rlts, newCrts, lbls);
                        }
                      }}>
                        <TbCircleDot className='w-7 h-7 text-red-700' />
                      </span>
                      {(hideElementB.length > 0 && hideElementB[i]?.hide === true) || hideElementB[i] === undefined ?
                        <SafeHtml onDoubleClick={() => showElement(i, 'B')} className='p-3 w-full border-2 border-dashed rounded border-gray-300' html={v.text ?? '<p><i>Pilihan belum diisi</i></p>'} />
                        :
                        <Editor value={v.text} onChange={e => {
                          const newRlts = rlts.map((o, idx) => idx === i ? { ...o, text: e } : o);
                          setRlts(newRlts);
                          onChange(opts, newRlts, crts, lbls);
                        }} />
                      }
                    </div>
                  </div>
                })}
              </div>
            </Table.Cell>
          </Table.Row>
        </Table.Body>
      </Table>
      {Object.keys(crts).map(k => {
        return crts[k] !== null && <Xarrow key={k + lineIdRef.current} startAnchor='right' endAnchor='left' start={`opt-${k}`} end={`rel-${crts[k]}`} headShape='arrow1' headSize={3} showTail={true} tailShape='circle' tailSize={2} color={generateColor(`${md5('7' + k)}`)} />
      })}
    </div>
  )
}
