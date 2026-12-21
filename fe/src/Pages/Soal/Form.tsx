import axios from 'axios';
import React, { useEffect, useState } from 'react'
import { useRecoilValue } from 'recoil';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Button } from '../../components/ui/button';
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import FormField from '../../components/FormField';
import { Input } from '../../components/ui/input';
import { userDataAtom } from '../../recoil/atom/userAtom';
import SearchSelect from '../../components/SearchSelect';

export default function Form({ open = false, data = {}, title = 'Data Baru', onSubmit, onClose }: any) {
  const dataUser = useRecoilValue(userDataAtom);
  const operatorLike = dataUser?.role === 'OPERATOR' || (dataUser?.role === 'SUPERADMIN' && Boolean(localStorage.getItem('activeSekolahId')));
  const [form, setForm] = useState(data);
  const [mapels, setMapels] = useState([]);
  const [penilais, setPenilais] = useState([]);
  const [fetchError, setFetchError] = useState(null);
  const [status, setStatus] = useState<any>({
    show: open,
    title: title,
    disabled: false,
    error: false
  })

  useEffect(() => {
    if (!open) return;
    const getMapels = async () => {
      try {
        setFetchError(null);
        const res = await axios.get(`/mapels?search=&page=0&size=1000`);
        setMapels(res.data.datas);
      } catch (error) {
        setFetchError('Terjadi kesalahan. Silakan coba lagi.');
      }
    }
    getMapels();

    const getPenilais = async () => {
      try {
        setFetchError(null);
        const res = await axios.get(`/penilais?search=&page=0&size=1000`);
        setPenilais(res.data.datas);
      } catch (error) {
        setFetchError('Terjadi kesalahan. Silakan coba lagi.');
      }
    }
    if (operatorLike) {
      getPenilais();
    }
  }, [open, operatorLike]);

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
        res = await axios.put(`/soals/${form.katid}/${form.id}`, form);
      } else {
        res = await axios.post(`/soals/${form.katid}`, form);
      }
      onSubmit(res);
    } catch (error) {
      setStatus(prev => ({ ...prev, error: 'Terjadi kesalahan. Silakan coba lagi.', disabled: false }));
    }
  }
  return (
    <Dialog open={status.show} onOpenChange={(value) => { if (!value) onClose?.(); }}>
      <DialogContent className='max-w-lg'>
        <DialogHeader><DialogTitle>{status.title}</DialogTitle></DialogHeader>
        <form onSubmit={submit}>
          <DialogBody className='flex flex-col gap-3'>
            {fetchError && <Alert variant='destructive'><AlertDescription>{fetchError}</AlertDescription></Alert>}
            {status.error && <Alert variant='destructive'><AlertDescription>{status.error}</AlertDescription></Alert>}
            <FormField label='Mata Pelajaran' htmlFor='mapelId'>
              <SearchSelect value={form?.mapelId ? { id: form?.mapelId, name: mapels.filter(v => v.id === form?.mapelId).map(v => v.name) } : null} labelText='name' options={mapels} labelValue='id' placeholder='Pilih Mata Pelajaran' onChange={e => {
                form.mapelId = e.id;
                setForm({ ...form });
              }} />
            </FormField>
            <FormField label='Nama Soal' htmlFor='name' required>
              <Input id='name' name='name' value={form?.name} onChange={handleChange} disabled={status.disabled} required />
            </FormField>
            <FormField label='Deskripsi' htmlFor='desc'>
              <Input id='desc' name='desc' value={form?.desc} onChange={handleChange} disabled={status.disabled} />
            </FormField>
            {operatorLike &&
              <FormField label='Penilai' htmlFor='penilai'>
                <SearchSelect value={form?.userId ? { id: form?.userId, name: penilais.filter(v => v.id === form?.userId).map(v => v.name) } : null} labelText='name' options={penilais} labelValue='id' placeholder='Pilih Penilai' onChange={e => {
                  form.userId = e.id;
                  setForm({ ...form });
                }} />
              </FormField>
            }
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
