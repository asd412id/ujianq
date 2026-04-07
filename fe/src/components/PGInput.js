import { Button, Label, ToggleSwitch } from 'flowbite-react';
import React, { useEffect, useState } from 'react'
import { alphabetRange } from '../utils/Helpers';
import Editor from './Editor';
import SafeHtml from './SafeHtml';

export default function PGInput({ options = [], corrects = [], onChange }) {
  const [opts, setOpts] = useState(options);
  const [crts, setCrts] = useState(corrects);
  const [hideElement, setHideElement] = useState([]);

  useEffect(() => {
    setOpts(options);
    setCrts(corrects);
    setHideElement((prev) => options.map((_, i) => ({ hide: prev[i]?.hide ?? true })));
  }, [options, corrects]);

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
        <Button size={`xs`} onClick={() => {
          const k = alphabetRange('A', 'Z')[opts.length];
          const newOpts = [...opts, { key: k, text: null }];
          const newCrts = { ...crts, [k]: false };
          setCrts(newCrts);
          setOpts(newOpts);
          onChange(newOpts, newCrts);
        }}>Tambah Pilihan</Button>
      </div>
      <div className="grid grid-cols-2 gap-4">
        {opts.map((v, i) => {
          return <div key={v.key} className='flex flex-col w-full gap-1'>
            <div className="flex justify-between">
              <Label className="flex gap-2 items-center">
                <ToggleSwitch checked={crts[v.key]} onChange={() => {
                  const newCrts = {};
                  opts.forEach((vv) => {
                    newCrts[vv.key] = v.key === vv.key;
                  });
                  setCrts(newCrts);
                  onChange(opts, newCrts);
                }} />
                Pilihan Benar
              </Label>
              <div className="flex gap-1">
                <Button size={'xs'} color='dark' pill={true} onClick={() => showElement(i)}>{hideElement[i]?.hide ? 'Edit' : 'Selesai'}</Button>
                <Button size={'xs'} color='failure' pill={true} onClick={() => {
                  const newOpts = opts.filter((_, idx) => idx !== i).map((v, idx) => ({
                    ...v,
                    key: alphabetRange('A', 'Z')[idx]
                  }));
                  const newCrts = {};
                  newOpts.forEach((v) => { newCrts[v.key] = false; });
                  const newHide = hideElement.filter((_, idx) => idx !== i);
                  setHideElement(newHide);
                  setOpts(newOpts);
                  setCrts(newCrts);
                  onChange(newOpts, newCrts);
                }}>Hapus</Button>
              </div>
            </div>
            {(hideElement.length > 0 && hideElement[i]?.hide === true) || hideElement[i] === undefined ?
              <SafeHtml onDoubleClick={() => showElement(i)} className='p-3 w-full border-2 border-dashed rounded border-gray-300' html={v.text ?? '<p><i>Pilihan belum diisi</i></p>'} />
              :
              <Editor value={v.text} onChange={e => {
                const newOpts = opts.map((o, idx) => idx === i ? { ...o, text: e } : o);
                setOpts(newOpts);
                onChange(newOpts, crts);
              }} />
            }
          </div>
        })}
      </div>
    </div>
  )
}
