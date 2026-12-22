import axios from 'axios';
import React, { useEffect, useState } from 'react'
import SearchSelect from '../../components/SearchSelect';
import PasswordInput from '../../components/PasswordInput';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody, DialogFooter } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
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
    setStatus((s) => ({ ...s, disabled: true, error: null }));
    try {
      let res;
      if (form.id) {
        res = await axios.put(`/penilais/${form.id}`, form);
      } else {
        res = await axios.post(`/penilais`, form);
      }
      onSubmit(res);
    } catch (error) {
      setStatus((s) => ({
        ...s,
        error: apiErrorMessage(error),
        disabled: false
      }));
    }
  }
  return (
    <Dialog open={status.show} onOpenChange={(value) => { if (!value) onClose?.(); }}>
      <DialogContent className='max-w-lg'>
        <DialogHeader><DialogTitle>{status.title}</DialogTitle></DialogHeader>
        <form onSubmit={submit}>
          <DialogBody className='flex flex-col gap-4'>
            {status.error && <Alert variant='destructive'><AlertDescription>{status.error}</AlertDescription></Alert>}
            <FormField label='Nama' htmlFor='penilai-name' required>
              <Input id='penilai-name' name='name' value={form?.name} onChange={handleChange} disabled={status.disabled} required />
            </FormField>
            <FormField label='Email' htmlFor='penilai-email' required>
              <Input id='penilai-email' type='email' name='email' value={form?.email} onChange={handleChange} disabled={status.disabled} required />
            </FormField>
            <FormField label='Password' htmlFor='penilai-password' required={form?.id === null}>
              <PasswordInput id='penilai-password' name='password' value={form?.password} onChange={handleChange} disabled={status.disabled} required={form?.id === null} autoComplete='new-password' />
            </FormField>
            <FormField label='Ulang Password' htmlFor='penilai-confirm-password' required={form?.id === null}>
              <PasswordInput id='penilai-confirm-password' name='confirm_password' value={form?.confirm_password} onChange={handleChange} disabled={status.disabled} required={form?.id === null} autoComplete='new-password' />
            </FormField>
            <FormField label='Mata Pelajaran' htmlFor='penilai-mapels' required>
              <SearchSelect id='penilai-mapels' multiple value={form.mapels} placeholder='Pilih Mata Pelajaran' onChange={e => setForm((prev) => ({ ...prev, mapels: e }))} url='/search/mapel' />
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
