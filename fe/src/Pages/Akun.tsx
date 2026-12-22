import axios from 'axios'
import React, { useEffect, useState } from 'react'
import Auth from '../layouts/Auth';
import { useAppStore } from '../store/appStore';
import PasswordInput from '../components/PasswordInput';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card, CardContent } from '../components/ui/card';
import { Loader2 } from 'lucide-react';
import { apiErrorMessage } from '../lib/apiError';

export default function Akun() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true);
  const [notifSuccess, setNotifSuccess] = useState(null);
  const [loaded, setLoaded] = useState(false)
  const setUserData = useAppStore((state) => state.setUserData);

  useEffect(() => {
    axios.get('/check')
      .then(res => {
        setData(res.data);
        setLoading(false);
        setLoaded(true);
      })
      .catch(err => {
        setError(apiErrorMessage(err, 'Gagal memuat data'))
        setLoading(false);
      })
  }, [])

  const handleChange = (e) => {
    const key = e.target.name;
    const value = e.target.value;
    setData((prev) => ({
      ...(prev || {}),
      [key]: value
    }));
  }

  const submit = (e) => {
    e.preventDefault();
    setLoading(true);
    axios.put('/account', data)
      .then(res => {
        setNotifSuccess(res.data.message);
        setUserData(res.data.data);
        try {
          localStorage.setItem('userData', JSON.stringify(res.data.data));
        } catch (e) {
        }
        setData((prev) => ({
          ...(prev || {}),
          password: '',
          confirm_password: ''
        }));
        setTimeout(() => {
          setNotifSuccess(null);
        }, 3000);
        setLoading(false);
      })
      .catch(err => {
        setLoading(false);
        setError(apiErrorMessage(err, 'Gagal menyimpan data'))
        setTimeout(() => {
          setError(null);
        }, 3000);
      })
  }

  return (
    <Auth title={`Pengaturan Akun`} success={notifSuccess} error={error}>
      {!loaded && <div className="flex inset-0 justify-center h-60 items-center">
        <Loader2 className='h-10 w-10 animate-spin text-muted-foreground' />
      </div>}
      {loaded && <form onSubmit={submit}>
        <Card>
          <CardContent className='flex flex-col gap-4 p-5 sm:p-6'>
        <div className="flex flex-col gap-1">
          <Label htmlFor='account-name'>Nama</Label>
          <Input id='account-name' type='text' value={data?.name} name='name' onChange={handleChange} disabled={loading} required />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor='account-email'>Alamat Email</Label>
          <Input id='account-email' type='email' value={data?.email} name='email' onChange={handleChange} disabled={loading} required />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor='account-current-password'>Password Saat Ini</Label>
          <PasswordInput id='account-current-password' value={data?.current_password} name='current_password' onChange={handleChange} disabled={loading} autoComplete='current-password' />
          <p className="text-xs text-muted-foreground">Wajib diisi untuk mengubah data akun</p>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor='account-new-password'>Password Baru</Label>
          <PasswordInput id='account-new-password' value={data?.password} name='password' onChange={handleChange} disabled={loading} autoComplete='new-password' />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor='account-confirm-password'>Ulang Password</Label>
          <PasswordInput id='account-confirm-password' value={data?.confirm_password} name='confirm_password' onChange={handleChange} disabled={loading} autoComplete='new-password' />
        </div>
        <div className="flex flex-col gap-1">
          <Button type='submit' disabled={loading}>{loading ? <><Loader2 className='h-4 w-4 animate-spin' /> Memproses</> : 'Simpan'}</Button>
        </div>
          </CardContent>
        </Card>
      </form>}
    </Auth>
  )
}
