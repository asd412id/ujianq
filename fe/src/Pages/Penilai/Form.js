import axios from 'axios';
import { Alert, Button, Label, Modal, TextInput } from 'flowbite-react'
import React, { useEffect, useState } from 'react'
import SearchSelect from '../../components/SearchSelect';
import PasswordInput from '../../components/PasswordInput';

export default function Form({ open = false, data = {}, title = 'Data Baru', onSubmit, onClose }) {
  const [form, setForm] = useState(data);
  const [status, setStatus] = useState({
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
    form[name] = value;
    setForm({ ...form });
  }

  const submit = async (e) => {
    e.preventDefault();
    status.disabled = true;
    status.error = null;
    setStatus({ ...status });
    try {
      let res;
      if (form.id) {
        res = await axios.put(`/penilais/${form.id}`, form);
      } else {
        res = await axios.post(`/penilais`, form);
      }
      onSubmit(res);
    } catch (error) {
      status.error = error?.response?.data?.message || error.message;
      status.disabled = false;
      setStatus({ ...status });
    }
  }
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
          {status.error && <Alert color={`failure`}>{status.error}</Alert>}
          <div className="flex flex-col">
            <Label>Nama</Label>
            <TextInput name='name' value={form?.name} onChange={handleChange} disabled={status.disabled} required />
          </div>
          <div className="flex flex-col">
            <Label>Email</Label>
            <TextInput type='email' name='email' value={form?.email} onChange={handleChange} disabled={status.disabled} required />
          </div>
          <div className="flex flex-col">
            <Label>Password</Label>
            <PasswordInput name='password' value={form?.password} onChange={handleChange} disabled={status.disabled} required={form?.id === null} autoComplete='new-password' />
          </div>
          <div className="flex flex-col">
            <Label>Ulang Password</Label>
            <PasswordInput name='confirm_password' value={form?.confirm_password} onChange={handleChange} disabled={status.disabled} required={form?.id === null} autoComplete='new-password' />
          </div>
          <div className="flex flex-col">
            <Label>Mata Pelajaran</Label>
            <SearchSelect multiple value={form.mapels} placeholder='Pilih Mata Pelajaran' onChange={e => {
              form.mapels = e;
              setForm({ ...form });
            }} url='/search/mapel' />
          </div>
        </Modal.Body>
        <Modal.Footer className='flex justify-end px-3 py-2'>
          <Button
            type='submit' disabled={status.disabled}>
            SIMPAN
          </Button>
          <Button
            color="gray"
            type='button'
            onClick={onClose}
            disabled={status.disabled}
          >
            BATAL
          </Button>
        </Modal.Footer>
      </form>
    </Modal>
  )
}
