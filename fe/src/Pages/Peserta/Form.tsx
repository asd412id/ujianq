import axios from 'axios';
import React, { useEffect, useState } from 'react'
import PasswordInput from '../../components/PasswordInput';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody, DialogFooter } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { NativeSelect } from '../../components/ui/native-select';
import FormField from '../../components/FormField';
import { apiErrorMessage } from '../../lib/apiError';

export default function Form({ open = false, data = {}, title = 'Data Baru', onSubmit, onClose }: any) {
  const [form, setForm] = useState(data);
  const [status, setStatus] = useState<any>({
    show: open,
    title: title,
    disabled: false,
    error: false
  })

  useEffect(() => {
    setStatus((s) => ({
      ...s,
      show: open,
      title: title,
      disabled: false,
      error: false
    }));
    setForm(data);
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
        res = await axios.put(`/pesertas/${form.id}`, form);
      } else {
        res = await axios.post(`/pesertas`, form);
      }
      onSubmit(res);
    } catch (error) {
      setStatus(prev => ({ ...prev, error: apiErrorMessage(error), disabled: false }));
    }
  }
  return (
    <Dialog open={status.show} onOpenChange={(value) => { if (!value) onClose?.(); }}>
      <DialogContent className='max-w-lg'>
        <DialogHeader><DialogTitle>{status.title}</DialogTitle></DialogHeader>
        <form onSubmit={submit}>
          <DialogBody className='flex flex-col gap-4'>
            {status.error && <Alert variant='destructive'><AlertDescription>{status.error}</AlertDescription></Alert>}
            <FormField label='Nama' htmlFor='peserta-name' required>
              <Input id='peserta-name' name='name' value={form?.name} onChange={handleChange} disabled={status.disabled} required />
            </FormField>
            <FormField label='Nomor Peserta' htmlFor='peserta-username' required>
              <Input id='peserta-username' type='text' name='username' value={form?.username} onChange={handleChange} disabled={status.disabled} required />
            </FormField>
            <FormField label='Password' htmlFor='peserta-password' required={form?.id === null}>
              <PasswordInput id='peserta-password' name='password' value={form?.password} onChange={handleChange} disabled={status.disabled} required={form?.id === null} autoComplete='new-password' />
            </FormField>
            <FormField label='Jenis Kelamin' htmlFor='peserta-jk'>
              <NativeSelect id='peserta-jk' name='jk' value={form?.jk} onChange={handleChange} disabled={status.disabled}>
                <option value="L">Laki-Laki</option>
                <option value="P">Perempuan</option>
              </NativeSelect>
            </FormField>
            <FormField label='Ruang' htmlFor='peserta-ruang'>
              <Input id='peserta-ruang' type='text' name='ruang' value={form?.ruang} onChange={handleChange} disabled={status.disabled} />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button type='button' variant='outline' onClick={onClose} disabled={status.disabled}>Batal</Button>
            <Button type='submit' disabled={status.disabled}>Simpan</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
