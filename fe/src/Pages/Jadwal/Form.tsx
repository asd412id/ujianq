import axios from 'axios';
import { Alert, Button, Label, Modal, Textarea, TextInput, ToggleSwitch } from 'flowbite-react'
import React, { useEffect, useState } from 'react'
import { useRecoilValue } from 'recoil';
import DateTimePicker from '../../components/DateTimePicker';
import { userDataAtom } from '../../recoil/atom/userAtom';
import SearchSelect from '../../components/SearchSelect';

export default function Form({ open = false, data = {}, title = 'Data Baru', onSubmit, onClose }: any) {
  const dataUser = useRecoilValue(userDataAtom);
  const operatorLike = dataUser?.role === 'OPERATOR' || (dataUser?.role === 'SUPERADMIN' && Boolean(localStorage.getItem('activeSekolahId')));
  const [form, setForm] = useState(data);
  const [status, setStatus] = useState({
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
      setStatus(prev => ({ ...prev, error: error?.response?.data?.message || error.message, disabled: false }));
    }
  }
  return (
    <Modal
      show={status.show}
      onClose={onClose}
      position='top-center'
      size='5xl'
    >
      <Modal.Header className='px-3 py-2'>
        {status.title}
      </Modal.Header>
      <form onSubmit={submit}>
        <Modal.Body className='flex flex-col gap-2'>
          {status.error && <Alert color={`failure`}>{status.error}</Alert>}
          <div className="flex flex-col md:flex-row gap-2 md:gap-5">
            <div className="flex w-full flex-col gap-2">
              <div className="flex flex-col">
                <Label htmlFor='name'>Nama Ujian</Label>
                <TextInput id='name' name='name' value={form.name} onChange={handleChange} disabled={status.disabled} />
              </div>
              <div className="flex flex-col">
                <Label htmlFor='desc'>Deskripsi</Label>
                <Textarea rows={3} id='desc' name='desc' value={form.desc} onChange={handleChange} disabled={status.disabled} />
              </div>
              <div className="flex flex-col">
                <Label htmlFor='start'>Mulai</Label>
                <DateTimePicker
                  id={'start'}
                  value={form.start}
                  onChange={v => {
                    setForm(prev => ({ ...prev, start: v }));
                  }}
                  showTime={true}
                  disabled={status.disabled} />
              </div>
              <div className="flex flex-col">
                <Label htmlFor='end'>Selesai</Label>
                <DateTimePicker
                  id={'end'}
                  value={form.end}
                  onChange={v => {
                    setForm(prev => ({ ...prev, end: v }));
                  }}
                  showTime={true}
                  disabled={status.disabled} />
              </div>
              <div className="flex flex-col">
                <Label htmlFor='duration'>Durasi (Menit)</Label>
                <TextInput id='duration' type={'number'} name='duration' value={form.duration} onChange={handleChange} disabled={status.disabled} />
              </div>
            </div>
            <div className="flex w-full flex-col gap-2">
              <div className="flex flex-col">
                <Label htmlFor='soals'>Pilih Soal</Label>
              <SearchSelect url={'/search/soal/' + form.jid} placeholder='Pilih Soal' multiple value={form.soals} onChange={e => {
                  setForm(prev => ({ ...prev, soals: e }));
                }} />
              </div>
              <div className="flex flex-col">
                <Label htmlFor='soal_count'>Jumlah Soal</Label>
                <TextInput id='soal_count' type={'number'} name='soal_count' value={form.soal_count} onChange={handleChange} disabled={status.disabled} />
              </div>
              <div className="flex flex-col">
                <Label htmlFor='ruangs'>Pilih Ruang</Label>
              <SearchSelect value={form.ruangs} multiple placeholder='Pilih Ruang' onChange={e => {
                  setForm(prev => ({ ...prev, ruangs: e }));
                }} url='/search/ruang' />
              </div>
              {operatorLike &&
                <div className="flex flex-col">
                  <Label htmlFor='ruangs'>Pilih Penilai</Label>
                  <SearchSelect multiple value={form.penilais} placeholder='Pilih Penilai' onChange={e => {
                    setForm(prev => ({ ...prev, penilais: e }));
                  }} url='/search/penilai' />
                </div>
              }
              <ToggleSwitch name='shuffle' label='Acak  Soal' checked={form.shuffle} onChange={(e) => {
                setForm(prev => ({ ...prev, shuffle: e }));
              }} />
              <ToggleSwitch name='show_score' label='Tampilkan Nilai' checked={form.show_score} onChange={(e) => {
                setForm(prev => ({ ...prev, show_score: e }));
              }} />
              <ToggleSwitch name='partial_scoring' label='Nilai Parsial (PGK/BS/JD)' checked={form.partial_scoring !== false} onChange={(e) => {
                setForm(prev => ({ ...prev, partial_scoring: e }));
              }} />
              <div className='py-0.5'>
                <ToggleSwitch name='strict_page' label='Kunci Halaman' checked={Boolean(form.strict_page)} onChange={(e) => {
                  setForm(prev => ({ ...prev, strict_page: e }));
                }} />
              </div>
              <ToggleSwitch name='active' label='Aktifkan Jadwal' checked={form.active} onChange={(e) => {
                setForm(prev => ({ ...prev, active: e }));
              }} />
            </div>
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
