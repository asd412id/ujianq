import axios from 'axios';
import React, { useEffect, useState } from 'react';
import SearchSelect from '../../components/SearchSelect';
import PasswordInput from '../../components/PasswordInput';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { NativeSelect } from '../../components/ui/native-select';
import FormField from '../../components/FormField';
import { apiErrorMessage } from '../../lib/apiError';

export default function Form({ open = false, data = {}, title = 'Ubah Pengguna', onSubmit, onClose }: any) {
  const [form, setForm] = useState(data);
  const [status, setStatus] = useState({
    show: open,
    title,
    disabled: false,
    error: null
  });

  useEffect(() => {
    setStatus((s) => ({
      ...s,
      show: open,
      title,
      disabled: false,
      error: null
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
      const isCreate = !form?.id;
      const payload = {
        name: form.name,
        email: form.email,
        role: form.role,
        sekolahId: form.sekolahId || null,
        password: form.password || '',
        confirm_password: form.confirm_password || ''
      };

      let res;
      if (isCreate) {
        res = await axios.post(`/superadmin/users`, payload);
      } else {
        res = await axios.put(`/superadmin/users/${form.id}`, payload);
      }
      onSubmit(res);
    } catch (error) {
      status.error = apiErrorMessage(error, 'Gagal menyimpan data');
      status.disabled = false;
      setStatus({ ...status });
    }
  };

  return (
    <Dialog open={status.show} onOpenChange={(v) => { if (!v) onClose?.(); }}>
      <DialogContent className='max-w-lg'>
        <DialogHeader><DialogTitle>{status.title}</DialogTitle></DialogHeader>
      <form onSubmit={submit}>
        <DialogBody className='flex flex-col gap-2'>
          {status.error && <Alert variant='destructive'><AlertDescription>{status.error}</AlertDescription></Alert>}

          <FormField label='Nama' htmlFor='name' required>
            <Input id='name' name='name' value={form?.name || ''} onChange={handleChange} disabled={status.disabled} required />
          </FormField>

          <FormField label='Email' htmlFor='email' required>
            <Input id='email' type='email' name='email' value={form?.email || ''} onChange={handleChange} disabled={status.disabled} required />
          </FormField>

          <FormField label='Peran' htmlFor='role'>
            <NativeSelect id='role' name='role' value={form?.role || 'OPERATOR'} onChange={handleChange} disabled={status.disabled}>
              <option value='OPERATOR'>OPERATOR</option>
              <option value='PENILAI'>PENILAI</option>
            </NativeSelect>
          </FormField>

          <FormField label='Sekolah' htmlFor='sekolahId' hint='Kosongkan untuk melepas user dari sekolah.'>
            <SearchSelect
              id='sekolahId'
              value={form?.sekolahId ? { id: form.sekolahId, text: form?.sekolah?.name || form.sekolahId } : null}
              placeholder='Pilih sekolah (opsional)'
              onChange={(e) => {
                form.sekolahId = e?.id || null;
                form.sekolah = e ? { id: e.id, name: e.text } : null;
                setForm({ ...form });
              }}
              url='/superadmin/sekolahs/select'
            />
          </FormField>

          <FormField label={form?.id ? 'Password Baru (opsional)' : 'Password'} htmlFor='password'>
            <PasswordInput id='password' name='password' value={form?.password || ''} onChange={handleChange} disabled={status.disabled} autoComplete='new-password' required={!form?.id} />
          </FormField>

          <FormField label={form?.id ? 'Ulang Password Baru' : 'Ulang Password'} htmlFor='confirm_password'>
            <PasswordInput id='confirm_password' name='confirm_password' value={form?.confirm_password || ''} onChange={handleChange} disabled={status.disabled} autoComplete='new-password' required={!form?.id} />
          </FormField>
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
