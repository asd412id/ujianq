import axios from 'axios';
import React, { useEffect, useState } from 'react'
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import FormField from '../../components/FormField';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect } from '../../components/ui/native-select';
import { Switch } from '../../components/ui/switch';
import { cloneDeep } from 'lodash';
import Editor from '../../components/Editor';
import { base64Extension, getBuffer, imgSrcs } from '../../utils/Helpers';
import md5 from 'md5';
import isBase64 from 'is-base64';
import PGInput from '../../components/PGInput';
import PGKInput from '../../components/PGKInput';
import BSInput from '../../components/BSInput';
import JDInput from '../../components/JDInput';
import { useAppStore } from '../../store/appStore';
import SafeHtml from '../../components/SafeHtml';
import { apiErrorMessage } from '../../lib/apiError';

export default function Form({ open = false, data = {}, title = 'Data Baru', onSubmit, onClose }: any) {
  const [ftemp, setFtemp] = useState(data);
  const [status, setStatus] = useState<any>({
    show: open,
    title: title,
    disabled: false,
    error: false
  });
  const lint = useAppStore((state) => state.lineInterval);
  const setLint = useAppStore((state) => state.setLineInterval);
  const setLineId = useAppStore((state) => state.setLineId);
  const [hideElementA, setHideElementA] = useState(true);
  const [hideElementB, setHideElementB] = useState(true);

  useEffect(() => {
    setStatus((s) => ({
      ...s,
      show: open,
      title: title,
      disabled: false,
      error: false
    }));
    setFtemp(data);
    setHideElementA(true);
    setHideElementB(true);
  }, [open, title, data]);

  const handleChange = (e) => {
    const name = e.target.name;
    const value = e.target.value;
    setFtemp((prev) => ({ ...prev, [name]: value }));
  }

  const submit = async (e) => {
    e.preventDefault();
    setStatus(prev => ({ ...prev, disabled: true, error: null }));

    if (!ftemp.type || !ftemp.num || !ftemp.text) {
      setStatus(prev => ({ ...prev, error: "Data soal belum lengkap!", disabled: false }));
      return;
    }

    const form = cloneDeep(ftemp);
    form.assets = [];

    const { text, assets } = handleImages(ftemp.text);
    form.text = text;
    if (assets.length) {
      form.assets = [...assets, ...form.assets];
    }

    if (ftemp.type === 'U') {
      const asst = handleImages(ftemp.answer);
      form.answer = asst.text;
      if (asst.assets.length) {
        form.assets = [...form.assets, ...asst.assets];
      }
    }

    if (ftemp.type === 'IS') {
      form.answer = ftemp.answer;
    }

    if (ftemp.type !== 'IS' && ftemp.type !== 'U') {
      form.answer = '';
    }

    if (ftemp.type === 'PG' || ftemp.type === 'PGK' || ftemp.type === 'BS' || ftemp.type === 'JD') {
      form.shuffle = ftemp.shuffle;
      ftemp.options.forEach((v, i) => {
        const { text, assets } = handleImages(v.text);
        form.options[i].text = text;
        if (assets.length) {
          form.assets = [...assets, ...form.assets];
        }
      });
    } else {
      form.options = [];
      form.corrects = [];
      form.shuffle = false;
    }

    if (ftemp.type === 'BS' || ftemp.type === 'JD') {
      form.labels = ftemp.labels;
    } else {
      form.labels = [];
    }

    if (ftemp.type === 'JD') {
      ftemp.relations.forEach((v, i) => {
        const { text, assets } = handleImages(v.text);
        form.relations[i].text = text;
        if (assets.length) {
          form.assets = [...assets, ...form.assets];
        }
      });
    } else {
      form.relations = [];
    }

    try {
      let res;
      if (form.id) {
        res = await axios.put(`/soal-items/${form.soalId}/${form.id}`, form);
      } else {
        res = await axios.post(`/soal-items/${form.soalId}`, form);
      }
      if (lint) {
        clearInterval(lint);
        setLint(null);
      }
      setLineId(null);
      onSubmit(res);
    } catch (error) {
      setStatus(prev => ({ ...prev, error: apiErrorMessage(error), disabled: false }));
    }
  }

  const handleImages = (val) => {
    let text = val;
    const assets = [];
    const imgs = imgSrcs(val);

    imgs?.forEach(v => {
      if (isBase64(v, { allowMime: true })) {
        const extensionRaw = String(base64Extension(v) || 'png').toLowerCase();
        const extension = extensionRaw.includes('+') ? extensionRaw.split('+')[0] : extensionRaw;
        const fileName = `/assets/${ftemp.soalId}/${md5(v + Date.now() + Math.random())}.${extension}`;
        assets.push({
          filename: fileName,
          base64Data: getBuffer(v)
        });
        text = text.replace(v, fileName);
      } else if (typeof v === 'string' && v.startsWith(`/assets/${ftemp.soalId}/`)) {
        // Keep already-uploaded managed assets.
        assets.push({ filename: v });
      }
      // External URLs/blob are left in HTML content and not tracked as managed assets.
    });

    return { text, assets };
  }

  const closeForm = () => {
    if (lint) {
      clearInterval(lint);
      setLint(null);
    }
    setLineId(null);
    onClose();
  }

  return (
    <Dialog open={status.show} onOpenChange={(value) => { if (!value) closeForm(); }}>
      <DialogContent className='max-w-6xl max-h-[90vh]'>
        <DialogHeader><DialogTitle>{status.title}</DialogTitle></DialogHeader>
        <form onSubmit={submit}>
        <DialogBody className='flex flex-col gap-3 relative ck-content'>
          {status.error && <Alert variant='destructive'><AlertDescription>{status.error}</AlertDescription></Alert>}
          <div className="flex flex-col gap-3 sm:flex-row">
            <FormField label='Nomor Soal' htmlFor='num' required>
              <Input id='num' type='number' name='num' value={ftemp?.num} onChange={handleChange} disabled={status.disabled} required />
            </FormField>
            <FormField label='Tipe Soal' htmlFor='type' required>
                <NativeSelect id='type' name='type' value={ftemp?.type} onChange={handleChange} disabled={status.disabled} required>
                  <option value="PG">Pilihan Ganda</option>
                  <option value="PGK">Pilihan Ganda Kompleks</option>
                  <option value="IS">Isian Singkat</option>
                  <option value="BS">Benar/Salah</option>
                  <option value="JD">Menjodohkan</option>
                  <option value="U">Uraian</option>
                </NativeSelect>
            </FormField>
            <FormField label='Bobot' htmlFor='bobot' required>
              <div className="flex gap-3 items-center">
                <Input id='bobot' type='number' name='bobot' value={ftemp?.bobot} onChange={handleChange} disabled={status.disabled} required />
                {(ftemp.type !== 'U' && ftemp.type !== 'IS') && <div className='flex items-center gap-2 whitespace-nowrap'><Switch checked={ftemp?.shuffle} onCheckedChange={(value) => setFtemp((prev) => ({ ...prev, shuffle: value }))} /><span className='text-sm'>{ftemp.shuffle ? 'Acak Pilihan' : 'Pilihan Tidak Diacak'}</span></div>}
              </div>
            </FormField>
          </div>
          <div className="flex flex-col mb-4">
            <div className="flex gap-1 items-center justify-between mb-1">
              <Label>Teks Soal</Label>
              <Button size='sm' onClick={() => setHideElementA(!hideElementA)}>{hideElementA ? 'Edit' : 'Selesai'}</Button>
            </div>
            {hideElementA === true ?
              <SafeHtml onDoubleClick={() => setHideElementA(!hideElementA)} className='p-3 w-full border-2 border-dashed rounded border-gray-300' html={ftemp?.text ? ftemp?.text : '<p><i>Belum ada teks soal</i></p>'} />
              :
              <Editor
                theme='snow'
                value={ftemp?.text}
                disabled={status.disabled}
                onChange={e => {
                  setFtemp((prev) => ({ ...prev, text: e }));
                }}
              />
            }
          </div>
          {ftemp.type === 'JD' ?
            <div className="flex flex-col">
              <Label>Pilihan</Label>
              <JDInput options={ftemp.options} corrects={ftemp.corrects} labels={ftemp.labels} relations={ftemp.relations} onChange={(options, relations, corrects, labels) => {
                setFtemp((prev) => ({ ...prev, options, corrects, labels, relations }));
              }} />
            </div>
            : ftemp.type === 'U' ?
              <div className="flex flex-col">
                <div className="flex gap-1 items-center justify-between mb-1">
                  <Label>Jawaban</Label>
                  <Button size='sm' onClick={() => setHideElementB(!hideElementB)}>{hideElementB ? 'Edit' : 'Selesai'}</Button>
                </div>
                {hideElementB === true ?
                  <SafeHtml onDoubleClick={() => setHideElementB(!hideElementB)} className='p-3 w-full border-2 border-dashed rounded border-gray-300' html={ftemp?.answer ? ftemp?.answer : '<p><i>Jawaban belum diisi</i></p>'} />
                  :
                  <Editor value={ftemp?.answer} onChange={e => {
                    setFtemp((prev) => ({ ...prev, answer: e }));
                  }} />
                }
              </div>
              : ftemp.type === 'PG' ?
                <div className="flex flex-col">
                  <Label>Pilihan</Label>
                  <PGInput options={ftemp.options} corrects={ftemp.corrects} onChange={(options, corrects) => {
                    setFtemp((prev) => ({ ...prev, options, corrects }));
                  }} />
                </div>
                : ftemp.type === 'PGK' ?
                  <div className="flex flex-col">
                    <Label>Pilihan</Label>
                    <PGKInput options={ftemp.options} corrects={ftemp.corrects} onChange={(options, corrects) => {
                      setFtemp((prev) => ({ ...prev, options, corrects }));
                    }} />
                  </div>
                  : ftemp.type === 'BS' ?
                    <div className="flex flex-col">
                      <Label>Pilihan</Label>
                      <BSInput options={ftemp.options} corrects={ftemp.corrects} labels={ftemp.labels} onChange={(options, corrects, labels) => {
                        setFtemp((prev) => ({ ...prev, options, corrects, labels }));
                      }} />
                    </div>
                    : <div className="flex flex-col">
                      <Label>Jawaban</Label>
                      <Input name='answer' value={ftemp?.answer} onChange={handleChange} disabled={status.disabled} />
                    </div>}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild><Button type='button' variant='outline' onClick={closeForm} disabled={status.disabled}>Batal</Button></DialogClose>
          <Button type='submit' disabled={status.disabled}>Simpan</Button>
        </DialogFooter>
      </form>
      </DialogContent>
    </Dialog>
  )
}
