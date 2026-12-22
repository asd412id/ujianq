import axios from 'axios';
import React, { useEffect, useState } from 'react'
import DateTimePicker from '../../components/DateTimePicker';
import { useAppStore } from '../../store/appStore';
import SearchSelect from '../../components/SearchSelect';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Switch } from '../../components/ui/switch';
import FormField from '../../components/FormField';
import { apiErrorMessage } from '../../lib/apiError';

export default function Form({ open = false, data = {}, title = 'Data Baru', onSubmit, onClose }: any) {
  const dataUser = useAppStore((state) => state.userData);
  const operatorLike = dataUser?.role === 'OPERATOR' || (dataUser?.role === 'SUPERADMIN' && Boolean(localStorage.getItem('activeSekolahId')));
  const [form, setForm] = useState(data);
  const [status, setStatus] = useState<any>({
    show: open,
    title: title,
    disabled: false,
    error: false
  })

  useEffect(() => {
    const r = [];
    const rs = [];
    data.ruangs?.forEach((v) => {
      if (!r.includes(v.text)) {
        r.push(v.text);
        rs.push(v);
      }
    });
    setStatus((s) => ({
      ...s,
      show: open,
      title: title,
      disabled: false,
      error: false
    }));
    setForm({ ...data, ruangs: [...rs] });
  }, [open, title, data]);

  const handleChange = (e) => {
    const name = e.target.name;
    const value = e.target.value;
    setForm(prev => ({ ...prev, [name]: value }));
  }

  const submit = async (e) => {
    e.preventDefault();
    setStatus(prev => ({ ...prev, disabled: true, error: null }));
    try {
      let res;
      if (form.id) {
        res = await axios.put(`/jadwals/${form.jid}/${form.id}`, form);
      } else {
        res = await axios.post(`/jadwals/${form.jid}`, form);
      }
      onSubmit(res);
    } catch (error) {
      setStatus(prev => ({ ...prev, error: apiErrorMessage(error), disabled: false }));
    }
  }
  return (
    <Dialog open={status.show} onOpenChange={(value) => { if (!value) onClose?.(); }}>
      <DialogContent className='max-w-4xl'>
        <DialogHeader>
          <DialogTitle>{status.title}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit}>
          <DialogBody className='flex flex-col gap-4'>
          {status.error && <Alert variant='destructive'><AlertDescription>{status.error}</AlertDescription></Alert>}
          <div className="flex flex-col md:flex-row gap-2 md:gap-5">
            <div className="flex w-full flex-col gap-2">
              <FormField label='Nama Ujian' htmlFor='name'>
                <Input id='name' name='name' value={form.name} onChange={handleChange} disabled={status.disabled} />
              </FormField>
              <FormField label='Deskripsi' htmlFor='desc'>
                <Textarea rows={3} id='desc' name='desc' value={form.desc} onChange={handleChange} disabled={status.disabled} />
              </FormField>
              <FormField label='Mulai' htmlFor='start'>
                <DateTimePicker
                  id={'start'}
                  value={form.start}
                  onChange={v => {
                    setForm(prev => ({ ...prev, start: v }));
                  }}
                  showTime={true}
                  disabled={status.disabled} />
              </FormField>
              <FormField label='Selesai' htmlFor='end'>
                <DateTimePicker
                  id={'end'}
                  value={form.end}
                  onChange={v => {
                    setForm(prev => ({ ...prev, end: v }));
                  }}
                  showTime={true}
                  disabled={status.disabled} />
              </FormField>
              <FormField label='Durasi (Menit)' htmlFor='duration'>
                <Input id='duration' type='number' name='duration' value={form.duration} onChange={handleChange} disabled={status.disabled} />
              </FormField>
            </div>
            <div className="flex w-full flex-col gap-2">
              <FormField label='Pilih Soal' htmlFor='soals'>
                <SearchSelect id='soals' url={'/search/soal/' + form.jid} placeholder='Pilih Soal' multiple value={form.soals} onChange={e => {
                  setForm(prev => ({ ...prev, soals: e }));
                }} />
              </FormField>
              <FormField label='Jumlah Soal' htmlFor='soal_count'>
                <Input id='soal_count' type='number' name='soal_count' value={form.soal_count} onChange={handleChange} disabled={status.disabled} />
              </FormField>
              <FormField label='Pilih Ruang' htmlFor='ruangs'>
                <SearchSelect id='ruangs' value={form.ruangs} multiple placeholder='Pilih Ruang' onChange={e => {
                  setForm(prev => ({ ...prev, ruangs: e }));
                }} url='/search/ruang' />
              </FormField>
              {operatorLike &&
                <FormField label='Pilih Penilai' htmlFor='penilais'>
                  <SearchSelect id='penilais' multiple value={form.penilais} placeholder='Pilih Penilai' onChange={e => {
                    setForm(prev => ({ ...prev, penilais: e }));
                  }} url='/search/penilai' />
                </FormField>
              }
              <div className='flex items-center justify-between gap-3'><span className='text-sm font-medium'>Acak Soal</span><Switch checked={Boolean(form.shuffle)} onCheckedChange={(e) => setForm(prev => ({ ...prev, shuffle: e }))} /></div>
              <div className='flex items-center justify-between gap-3'><span className='text-sm font-medium'>Tampilkan Nilai</span><Switch checked={Boolean(form.show_score)} onCheckedChange={(e) => setForm(prev => ({ ...prev, show_score: e }))} /></div>
              <div className='flex items-center justify-between gap-3'><span className='text-sm font-medium'>Nilai Parsial (PGK/BS/JD)</span><Switch checked={form.partial_scoring !== false} onCheckedChange={(e) => setForm(prev => ({ ...prev, partial_scoring: e }))} /></div>
              <div className='flex items-center justify-between gap-3 py-0.5'><span className='text-sm font-medium'>Kunci Halaman</span><Switch checked={Boolean(form.strict_page)} onCheckedChange={(e) => setForm(prev => ({ ...prev, strict_page: e }))} /></div>
              <div className='flex items-center justify-between gap-3'><span className='text-sm font-medium'>Aktifkan Jadwal</span><Switch checked={Boolean(form.active)} onCheckedChange={(e) => setForm(prev => ({ ...prev, active: e }))} /></div>
            </div>
          </div>
          </DialogBody>
          <DialogFooter>
            <Button type='submit' disabled={status.disabled}>Simpan</Button>
            <Button variant='outline' type='button' onClick={onClose} disabled={status.disabled}>Batal</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
