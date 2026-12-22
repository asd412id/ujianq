import axios from 'axios';
import React, { useEffect, useState } from 'react'
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import FormField from '../../components/FormField';
import { Input } from '../../components/ui/input';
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
    status.disabled = true;
    status.error = null;
    setStatus({ ...status });
    try {
      let res;
      if (form.id) {
        res = await axios.put(`/soal-kategories/${form.id}`, form);
      } else {
        res = await axios.post(`/soal-kategories`, form);
      }
      onSubmit(res);
    } catch (error) {
      status.error = apiErrorMessage(error);
      status.disabled = false;
      setStatus({ ...status });
    }
  }
  return (
    <Dialog open={status.show} onOpenChange={(value) => { if (!value) onClose?.(); }}>
      <DialogContent className='max-w-lg'>
        <DialogHeader><DialogTitle>{status.title}</DialogTitle></DialogHeader>
        <form onSubmit={submit}>
          <DialogBody className='flex flex-col gap-3'>
            {status.error && <Alert variant='destructive'><AlertDescription>{status.error}</AlertDescription></Alert>}
            <FormField label='Kategori Soal' htmlFor='name' required>
              <Input id='name' name='name' value={form?.name} onChange={handleChange} disabled={status.disabled} required />
            </FormField>
            <FormField label='Deskripsi' htmlFor='desc'>
              <Input id='desc' name='desc' value={form?.desc} onChange={handleChange} disabled={status.disabled} />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild><Button type='button' variant='outline' onClick={onClose} disabled={status.disabled}>Batal</Button></DialogClose>
            <Button type='submit' disabled={status.disabled}>Simpan</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
