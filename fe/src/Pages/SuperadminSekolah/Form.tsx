import axios from 'axios';
import { Alert, Button, Label, Modal, TextInput } from 'flowbite-react';
import React, { useEffect, useState } from 'react';
import PasswordInput from '../../components/PasswordInput';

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
    <Modal show={status.show} onClose={onClose} size='lg'>
      <Modal.Header className='px-3 py-2'>
        {status.title}
      </Modal.Header>
      <form onSubmit={submit}>
        <Modal.Body className='flex flex-col gap-3'>
          {status.error && <Alert color='failure'>{status.error}</Alert>}

          <div className='flex flex-col'>
            <Label>Nama Sekolah</Label>
            <TextInput name='name' value={form?.name ?? ''} onChange={handleChange} disabled={status.disabled} required />
          </div>

          <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
            <div className='flex flex-col'>
              <Label>Max Storage (MB)</Label>
              <TextInput name='maxStorageMb' type='number' value={form?.maxStorageMb ?? 0} onChange={handleChange} disabled={status.disabled} min={0} />
              <div className='text-xs text-slate-500 mt-1'>0 = tidak dibatasi</div>
            </div>
          </div>

          {!isEdit && (
            <div className='mt-2 rounded-xl border border-slate-200/60 bg-white/60 p-3'>
              <div className='text-sm font-semibold text-slate-700 mb-2'>Operator Sekolah (opsional)</div>
              <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                <div className='flex flex-col'>
                  <Label>Nama Operator</Label>
                  <TextInput name='operatorName' value={form?.operatorName ?? ''} onChange={handleChange} disabled={status.disabled} />
                </div>
                <div className='flex flex-col'>
                  <Label>Email Operator</Label>
                  <TextInput name='operatorEmail' type='email' value={form?.operatorEmail ?? ''} onChange={handleChange} disabled={status.disabled} />
                </div>
                <div className='flex flex-col sm:col-span-2'>
                  <Label>Password Operator</Label>
                  <PasswordInput name='operatorPassword' value={form?.operatorPassword ?? ''} onChange={handleChange} disabled={status.disabled} autoComplete='new-password' />
                </div>
              </div>
            </div>
          )}
        </Modal.Body>
        <Modal.Footer className='flex justify-end px-3 py-2'>
          <Button type='submit' disabled={status.disabled}>SIMPAN</Button>
          <Button color='gray' type='button' onClick={onClose} disabled={status.disabled}>BATAL</Button>
        </Modal.Footer>
      </form>
    </Modal>
  );
}
