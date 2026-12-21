import axios from 'axios';
import { Alert, Button, Label, Modal, Select, TextInput } from 'flowbite-react';
import React, { useEffect, useState } from 'react';
import SearchSelect from '../../components/SearchSelect';
import PasswordInput from '../../components/PasswordInput';

export default function Form({ open = false, data = {}, title = 'Edit User', onSubmit, onClose }: any) {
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
      status.error = error?.response?.data?.message ?? 'Gagal menyimpan data';
      status.disabled = false;
      setStatus({ ...status });
    }
  };

  return (
    <Modal
      show={status.show}
      onClose={onClose}
      size='md'
    >
      <Modal.Header className='px-3 py-2'>
        {status.title}
      </Modal.Header>
      <form onSubmit={submit}>
        <Modal.Body className='flex flex-col gap-2'>
          {status.error && <Alert color='failure'>{status.error}</Alert>}

          <div className='flex flex-col'>
            <Label>Nama</Label>
            <TextInput name='name' value={form?.name || ''} onChange={handleChange} disabled={status.disabled} required />
          </div>

          <div className='flex flex-col'>
            <Label>Email</Label>
            <TextInput type='email' name='email' value={form?.email || ''} onChange={handleChange} disabled={status.disabled} required />
          </div>

          <div className='flex flex-col'>
            <Label>Role</Label>
            <Select name='role' value={form?.role || 'OPERATOR'} onChange={handleChange} disabled={status.disabled}>
              <option value='OPERATOR'>OPERATOR</option>
              <option value='PENILAI'>PENILAI</option>
            </Select>
          </div>

          <div className='flex flex-col'>
            <Label>Sekolah</Label>
            <SearchSelect
              value={form?.sekolahId ? { id: form.sekolahId, text: form?.sekolah?.name || form.sekolahId } : null}
              placeholder='Pilih sekolah (opsional)'
              onChange={(e) => {
                form.sekolahId = e?.id || null;
                form.sekolah = e ? { id: e.id, name: e.text } : null;
                setForm({ ...form });
              }}
              url='/superadmin/sekolahs/select'
            />
            <div className='mt-1 text-[11px] font-semibold text-slate-500'>
              Kosongkan untuk melepas user dari sekolah.
            </div>
          </div>

          <div className='flex flex-col'>
            <Label>{form?.id ? 'Password Baru (opsional)' : 'Password'}</Label>
            <PasswordInput name='password' value={form?.password || ''} onChange={handleChange} disabled={status.disabled} autoComplete='new-password' required={!form?.id} />
          </div>

          <div className='flex flex-col'>
            <Label>{form?.id ? 'Ulang Password Baru' : 'Ulang Password'}</Label>
            <PasswordInput name='confirm_password' value={form?.confirm_password || ''} onChange={handleChange} disabled={status.disabled} autoComplete='new-password' required={!form?.id} />
          </div>
        </Modal.Body>
        <Modal.Footer className='flex justify-end px-3 py-2'>
          <Button type='submit' disabled={status.disabled}>
            SIMPAN
          </Button>
          <Button color='gray' type='button' onClick={onClose} disabled={status.disabled}>
            BATAL
          </Button>
        </Modal.Footer>
      </form>
    </Modal>
  );
}
