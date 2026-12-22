import axios from 'axios';
import React, { useState, useEffect } from 'react';
import { AlertCircle, CheckCircle2, Loader2, LogIn } from 'lucide-react';
import logo from '../assets/logo512.png';
import { useAppStore } from '../store/appStore';
import PasswordInput from '../components/PasswordInput';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Button } from '../components/ui/button';
import { Alert, AlertDescription } from '../components/ui/alert';
import { apiErrorMessage } from '../lib/apiError';

export default function Login() {
  const setUserData = useAppStore((state) => state.setUserData);
  const [formData, setFormData] = useState({
    username: '',
    password: ''
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const appName = process.env.REACT_APP_APPNAME || 'UjianQ';

  useEffect(() => {
    document.title = 'Selamat Datang - ' + appName;
  }, [appName]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const submit = (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    axios
      .post('/login', formData)
      .then(async () => {
        try {
          const res = await axios.get('/check');
          window.history.replaceState({}, '', '/');
          setUserData(res.data);
          setLoading(false);
        } catch (err) {
          setUserData(null);
          setError('Login berhasil, tetapi sesi tidak tersimpan. Pastikan cookie tidak diblokir oleh browser lalu coba lagi.');
          setLoading(false);
        }
      })
      .catch((err) => {
        setError(apiErrorMessage(err, 'Gagal login'));
        setLoading(false);
      });
  };

  const points = [
    'Beranda admin yang rapi, cepat, dan mudah dipakai.',
    'Manajemen soal, peserta, dan jadwal dalam satu tempat.',
    'Tampilan modern yang nyaman di komputer maupun ponsel.'
  ];

  return (
    <div className='app-shell-bg relative min-h-[100dvh] overflow-hidden bg-background'>
      <div className='relative mx-auto grid min-h-[100dvh] max-w-6xl grid-cols-1 items-center gap-10 px-4 py-10 lg:grid-cols-2 lg:px-8'>
        <div className='order-2 hidden lg:order-1 lg:block'>
          <div className='inline-flex items-center gap-3'>
            <img src={logo} className='h-12 w-12 rounded-xl' alt={appName} />
            <h1 className='text-4xl font-extrabold tracking-tight text-foreground'>{appName}</h1>
          </div>

          {process.env.REACT_APP_APPDESC && (
            <p className='mt-4 max-w-xl text-base font-medium leading-relaxed text-muted-foreground'>
              {process.env.REACT_APP_APPDESC}
            </p>
          )}

          <div className='mt-8 grid gap-3 text-sm text-muted-foreground'>
            {points.map((point) => (
              <div key={point} className='flex items-start gap-3'>
                <CheckCircle2 className='mt-0.5 h-4 w-4 shrink-0 text-primary' />
                <span>{point}</span>
              </div>
            ))}
          </div>
        </div>

        <div className='order-1 lg:order-2'>
          <div className='mx-auto w-full max-w-md'>
            <div className='rounded-2xl border border-border bg-card p-6 shadow-card sm:p-8'>
              <div className='mb-6 flex items-center gap-3 lg:hidden'>
                <img src={logo} className='h-10 w-10 rounded-xl' alt={appName} />
                <span className='text-lg font-bold tracking-tight text-foreground'>{appName}</span>
              </div>

              <div className='mb-6'>
                <h2 className='text-2xl font-bold tracking-tight text-foreground'>Masuk</h2>
                <p className='mt-1.5 text-sm text-muted-foreground'>
                  Gunakan email atau nomor peserta beserta kata sandi untuk melanjutkan.
                </p>
              </div>

              <form onSubmit={submit} className='flex flex-col gap-4'>
                {error && (
                  <Alert variant='destructive'>
                    <AlertCircle />
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}
                <div className='flex flex-col gap-1.5'>
                  <Label htmlFor='username'>Email atau Nomor Peserta</Label>
                  <Input
                    id='username'
                    type='text'
                    name='username'
                    value={formData.username}
                    placeholder='Masukkan email atau nomor peserta'
                    required
                    onChange={handleChange}
                    disabled={loading}
                  />
                </div>
                <div className='flex flex-col gap-1.5'>
                  <Label htmlFor='password1'>Kata Sandi</Label>
                  <PasswordInput
                    id='password1'
                    name='password'
                    placeholder='Masukkan kata sandi'
                    value={formData.password}
                    required
                    onChange={handleChange}
                    disabled={loading}
                    autoComplete='current-password'
                  />
                </div>
                <Button type='submit' size='lg' disabled={loading} className='mt-1 w-full'>
                  {loading ? <Loader2 className='h-4 w-4 animate-spin' /> : <LogIn className='h-4 w-4' />}
                  Masuk
                </Button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
