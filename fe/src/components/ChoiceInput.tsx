import React, { useEffect, useState } from 'react'
import { alphabetRange } from '../utils/Helpers';
import Editor from './Editor';
import SafeHtml from './SafeHtml';
import { Button } from './ui/button';
import { Label } from './ui/label';
import { Switch } from './ui/switch';

export default function ChoiceInput({ options = [], corrects = [], onChange, multiple = false }: any) {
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

  const handleToggle = (key, value) => {
    let newCrts: any;
    if (multiple) {
      newCrts = { ...crts, [key]: value };
    } else {
      newCrts = {};
      opts.forEach((vv) => {
        newCrts[vv.key] = key === vv.key;
      });
    }
    setCrts(newCrts);
    onChange(opts, newCrts);
  };

  const gridClass = multiple
    ? "grid grid-flow-row md:grid-cols-2 gap-4"
    : "grid grid-cols-2 gap-4";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex">
        <Button size='sm' disabled={opts.length >= 26} onClick={() => {
          if (opts.length >= 26) return;
          const k = alphabetRange('A', 'Z')[opts.length];
          const newOpts = [...opts, { key: k, text: null }];
          const newCrts = { ...crts, [k]: false };
          setCrts(newCrts);
          setOpts(newOpts);
          onChange(newOpts, newCrts);
        }}>Tambah Pilihan</Button>
      </div>
      <div className={gridClass}>
        {opts.map((v, i) => {
          return <div key={v.key} className='flex flex-col w-full gap-1'>
            <div className="flex justify-between">
              <Label className="flex gap-2 items-center">
                <Switch checked={crts[v.key]} onCheckedChange={e => {
                  handleToggle(v.key, multiple ? e : true);
                }} />
                Pilihan Benar
              </Label>
              <div className="flex gap-1">
                 <Button size='sm' variant='secondary' onClick={() => showElement(i)}>{hideElement[i]?.hide ? 'Edit' : 'Selesai'}</Button>
                 <Button size='sm' variant='destructive' onClick={() => {
                  const newOpts = opts.filter((_, idx) => idx !== i).map((v, idx) => ({
                    ...v,
                    key: alphabetRange('A', 'Z')[idx]
                  }));
                  const oldKeys = opts.filter((_, idx) => idx !== i).map(v => v.key);
                  const newCrts: any = {};
                  newOpts.forEach((v, idx) => {
                    newCrts[v.key] = crts[oldKeys[idx]] || false;
                  });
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
