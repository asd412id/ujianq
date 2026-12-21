import axios from 'axios';
import React, { useEffect, useState } from 'react';
import PasswordInput from '../../components/PasswordInput';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import FormField from '../../components/FormField';

export default function Form({ open = false, data = {}, title = 'Sekolah Baru', onSubmit, onClose }: any) {
  const [form, setForm] = useState(data);
  const [status, setStatus] = useState({
    show: open,
    title: title,
    disabled: false,
    error: false
  });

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
  };

  const submit = async (e) => {
    e.preventDefault();
    status.disabled = true;
    status.error = null;
    setStatus({ ...status });

    try {
      const payload: any = {
        name: String(form.name || '').trim(),
        maxStorageBytes: Math.max(0, Number(form.maxStorageMb) || 0) * 1024 * 1024
      };

      if (!form.id) {
        if (form.operatorName && form.operatorEmail && form.operatorPassword) {
          payload.operatorName = form.operatorName;
          payload.operatorEmail = form.operatorEmail;
          payload.operatorPassword = form.operatorPassword;
        }
      }

      let res;
      if (form.id) {
        res = await axios.put(`/superadmin/sekolahs/${form.id}`, payload);
      } else {
        res = await axios.post(`/superadmin/sekolahs`, payload);
      }

      onSubmit(res);
    } catch (error) {
      status.error = error.response?.data?.message ?? 'Gagal menyimpan data';
      status.disabled = false;
      setStatus({ ...status });
    }
  };

  const isEdit = Boolean(form?.id);

  return (
    <Dialog open={status.show} onOpenChange={(v) => { if (!v) onClose?.(); }}>
      <DialogContent className='max-w-2xl'>
        <DialogHeader><DialogTitle>{status.title}</DialogTitle></DialogHeader>
      <form onSubmit={submit}>
        <DialogBody className='flex flex-col gap-3'>
          {status.error && <Alert variant='destructive'><AlertDescription>{status.error}</AlertDescription></Alert>}

          <FormField label='Nama Sekolah' htmlFor='name' required>
            <Input id='name' name='name' value={form?.name ?? ''} onChange={handleChange} disabled={status.disabled} required />
          </FormField>

          <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
            <FormField label='Kapasitas penyimpanan (MB)' htmlFor='maxStorageMb' hint='0 = tidak dibatasi'>
              <Input id='maxStorageMb' name='maxStorageMb' type='number' value={form?.maxStorageMb ?? 0} onChange={handleChange} disabled={status.disabled} min={0} />
              <div className='text-xs text-slate-500 mt-1'>0 = tidak dibatasi</div>
            </FormField>
          </div>

          {!isEdit && (
            <div className='mt-2 rounded-xl border border-slate-200/60 bg-white/60 p-3'>
              <div className='text-sm font-semibold text-slate-700 mb-2'>Operator Sekolah (opsional)</div>
              <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                <FormField label='Nama Operator' htmlFor='operatorName'>
                  <Input id='operatorName' name='operatorName' value={form?.operatorName ?? ''} onChange={handleChange} disabled={status.disabled} />
                </FormField>
                <FormField label='Email Operator' htmlFor='operatorEmail'>
                  <Input id='operatorEmail' name='operatorEmail' type='email' value={form?.operatorEmail ?? ''} onChange={handleChange} disabled={status.disabled} />
                </FormField>
                <FormField label='Password Operator' htmlFor='operatorPassword' className='sm:col-span-2'>
                  <PasswordInput name='operatorPassword' value={form?.operatorPassword ?? ''} onChange={handleChange} disabled={status.disabled} autoComplete='new-password' />
                </FormField>
              </div>
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant='outline' type='button' onClick={onClose} disabled={status.disabled}>Batal</Button>
          <Button type='submit' disabled={status.disabled}>Simpan</Button>
        </DialogFooter>
      </form>
      </DialogContent>
    </Dialog>
  );
}
