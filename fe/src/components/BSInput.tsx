import { Button, Table, TextInput, ToggleSwitch } from 'flowbite-react';
import React, { useEffect, useState } from 'react'
import { alphabetRange } from '../utils/Helpers';
import Editor from './Editor';
import SafeHtml from './SafeHtml';

export default function BSInput({ options = [], corrects = [], labels = ['Pernyataan', 'Benar/Salah'], onChange }: any) {
  const [opts, setOpts] = useState(options);
  const [crts, setCrts] = useState(corrects);
  const [lbls, setLbls] = useState(labels);
  const [hideElement, setHideElement] = useState([]);

  useEffect(() => {
    setOpts(options);
    setCrts(corrects);
    setLbls(labels.length ? labels : ['Pernyataan', 'Benar/Salah']);
    setHideElement((prev) => options.map((_, i) => ({ hide: prev[i]?.hide ?? true })));
  }, [options, corrects, labels]);

  const showElement = (i) => {
    setHideElement((prev) => {
      const next = [...prev];
      next[i] = { hide: !next[i]?.hide };
      return next;
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex">
        <Button size={`xs`} disabled={opts.length >= 26} onClick={() => {
          if (opts.length >= 26) return;
          const k = alphabetRange('A', 'Z')[opts.length];
          const newOpts = [...opts, { key: k, text: null }];
          const newCrts = { ...crts, [k]: false };
          setCrts(newCrts);
          setOpts(newOpts);
          onChange(newOpts, newCrts, lbls);
        }}>Tambah Pilihan</Button>
      </div>
      <Table className='!text-base'>
        <Table.Head>
          <Table.HeadCell>
            <TextInput value={lbls[0]} onChange={e => {
              const newLbls = [...lbls];
              newLbls[0] = e.target.value;
              setLbls(newLbls);
              onChange(opts, crts, newLbls);
            }} placeholder='Label Pernyataan' />
          </Table.HeadCell>
          <Table.HeadCell colSpan={2}>
            <TextInput value={lbls[1]} onChange={e => {
              const newLbls = [...lbls];
              newLbls[1] = e.target.value;
              setLbls(newLbls);
              onChange(opts, crts, newLbls);
            }} placeholder='Label Pernyataan Benar/Salah' />
          </Table.HeadCell>
        </Table.Head>
        <Table.Body className="divide-y">
          {opts.map((v, i) => {
            return <Table.Row key={v.key} className="bg-white dark:border-gray-700 dark:bg-gray-800">
              <Table.Cell className="text-gray-900 dark:text-white w-6/12">
                <Button size={'xs'} color='dark' pill={true} className='mb-1' onClick={() => showElement(i)}>{hideElement[i]?.hide ? 'Edit' : 'Selesai'}</Button>
                {(hideElement.length > 0 && hideElement[i]?.hide === true) || hideElement[i] === undefined ?
                  <SafeHtml onDoubleClick={() => showElement(i)} className='p-3 w-full border-2 border-dashed rounded border-gray-300' html={v.text ?? '<p><i>Pilihan belum diisi</i></p>'} />
                  :
                  <Editor value={v.text} onChange={e => {
                    const newOpts = opts.map((o, idx) => idx === i ? { ...o, text: e } : o);
                    setOpts(newOpts);
                    onChange(newOpts, crts, lbls);
                  }} />
                }
              </Table.Cell>
              <Table.Cell className="text-gray-900 dark:text-white">
                <div className="flex justify-center">
                  <ToggleSwitch label={crts[v.key] ? 'Benar' : 'Salah'} checked={crts[v.key]} onChange={e => {
                    const newCrts = { ...crts, [v.key]: e };
                    setCrts(newCrts);
                    onChange(opts, newCrts, lbls);
                  }} />
                </div>
              </Table.Cell>
              <Table.Cell className="text-gray-900 dark:text-white">
                <div className="flex justify-center">
                  <Button size={'xs'} color='failure' pill={true} onClick={() => {
                    const newOpts = opts.filter((_, idx) => idx !== i).map((v, idx) => ({
                      ...v,
                      key: alphabetRange('A', 'Z')[idx]
                    }));
                    // Preserve existing correct/incorrect values for remaining options
                    const newCrts: any = {};
                    newOpts.forEach((v, idx) => {
                      const origOpt = opts.filter((_, oi) => oi !== i)[idx];
                      newCrts[v.key] = origOpt ? (crts[origOpt.key] ?? false) : false;
                    });
                    const newHide = hideElement.filter((_, idx) => idx !== i);
                    setHideElement(newHide);
                    setOpts(newOpts);
                    setCrts(newCrts);
                    onChange(newOpts, newCrts, lbls);
                  }}>Hapus</Button>
                </div>
              </Table.Cell>
            </Table.Row>
          })}
        </Table.Body>
      </Table>
    </div>
  )
}
