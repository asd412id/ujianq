import axios from 'axios';
import { Alert, Button, Label, TextInput } from 'flowbite-react'
import React, { useState, useEffect } from 'react'
import logo from '../assets/logo512.png'
import { AiOutlineLogin } from 'react-icons/ai'
import { useSetRecoilState } from 'recoil';
import { userDataAtom } from '../recoil/atom/userAtom';
import PasswordInput from '../components/PasswordInput';

export default function Login() {
  const setUserData = useSetRecoilState(userDataAtom);
  const [formData, setFormData] = useState({
    username: '',
    password: ''
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    document.title = 'Selamat Datang - ' + (process.env.REACT_APP_APPNAME || 'UjianQ');
  }, []);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  }

  const submit = (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    axios.post('/login', formData)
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
      .catch(err => {
        setError(err?.response?.data?.message ?? 'Gagal login');
        setLoading(false);
      })
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-50">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-gradient-to-b from-slate-50 via-slate-50 to-slate-100" />
        <div className="absolute -top-24 -left-24 h-80 w-80 rounded-full bg-sky-500/10 blur-3xl" />
        <div className="absolute top-1/3 -right-32 h-96 w-96 rounded-full bg-violet-500/10 blur-3xl" />
        <div className="absolute -bottom-32 left-1/4 h-[28rem] w-[28rem] rounded-full bg-emerald-500/10 blur-3xl" />
        <div
          className="absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage: 'linear-gradient(to right, rgba(2,6,23,0.30) 1px, transparent 1px), linear-gradient(to bottom, rgba(2,6,23,0.30) 1px, transparent 1px)',
            backgroundSize: '56px 56px'
          }}
        />
      </div>

      <div className="relative mx-auto grid min-h-screen max-w-6xl grid-cols-1 items-center gap-10 px-4 py-10 lg:grid-cols-2 lg:px-8">
        <div className="order-2 hidden lg:order-1 lg:block">
          <div className="inline-flex items-center gap-3">
            <img src={logo} className='h-12 w-12' alt={(process.env.REACT_APP_APPNAME || 'UjianQ')} />
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
              {(process.env.REACT_APP_APPNAME || 'UjianQ')}
            </h1>
          </div>

          {process.env.REACT_APP_APPDESC && (
            <p className='mt-4 max-w-xl text-base font-medium leading-relaxed text-slate-600 sm:text-lg'>
              {process.env.REACT_APP_APPDESC || "Aplikasi Ujian dengan Model Soal AKM"}
            </p>
          )}

          <div className="mt-8 grid gap-3 text-sm text-slate-600 sm:text-base">
            <div className="flex items-start gap-3">
              <div className="mt-1 h-2 w-2 rounded-full bg-sky-400" />
              <div>Dashboard admin yang rapi, cepat, dan mudah dipakai.</div>
            </div>
            <div className="flex items-start gap-3">
              <div className="mt-1 h-2 w-2 rounded-full bg-violet-400" />
              <div>Manajemen soal, peserta, dan jadwal dalam satu tempat.</div>
            </div>
            <div className="flex items-start gap-3">
              <div className="mt-1 h-2 w-2 rounded-full bg-emerald-400" />
              <div>Tampilan modern dengan fokus pada kenyamanan penggunaan.</div>
            </div>
          </div>
        </div>

        <div className="order-1 lg:order-2">
          <div className="mx-auto w-full max-w-md">
            <div className="relative overflow-hidden rounded-3xl border border-slate-200/60 bg-white/70 p-5 shadow-xl shadow-slate-900/10 backdrop-blur-xl sm:p-8">
              <div className="absolute -top-10 -right-10 h-28 w-28 rounded-full bg-sky-500/10 blur-2xl" />
              <div className="absolute -bottom-12 -left-12 h-32 w-32 rounded-full bg-violet-500/10 blur-2xl" />
              <div className="relative">
                <div className='mb-6 flex items-center gap-3 lg:hidden'>
                  <img src={logo} className='h-10 w-10' alt={(process.env.REACT_APP_APPNAME || 'UjianQ')} />
                  <div className='flex flex-col'>
                    <span className='text-lg font-semibold tracking-tight text-slate-900'>{(process.env.REACT_APP_APPNAME || 'UjianQ')}</span>
                    <span className='text-xs text-slate-600'>Silakan masuk untuk melanjutkan</span>
                  </div>
                </div>
                <div className="mb-6">
                  <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Masuk</h2>
                  <p className="mt-1 text-sm text-slate-600">Gunakan email/ID peserta dan password untuk melanjutkan.</p>
                </div>

                <form onSubmit={submit} className="flex flex-col gap-4">
                  {error && <Alert color={`failure`}>{error}</Alert>}
                  <div>
                    <div className="mb-2 block">
                      <Label
                        htmlFor="username"
                        className='text-slate-700'
                        value="Alamat Email/ID Peserta"
                      />
                    </div>
                    <TextInput
                      id="username"
                      type="text"
                      name='username'
                      value={formData.username}
                      placeholder="Masukkan alamat email atau ID Peserta"
                      required={true}
                      onChange={handleChange}
                      disabled={loading}
                    />
                  </div>
                  <div>
                    <div className="mb-2 block">
                      <Label
                        htmlFor="password1"
                        className='text-slate-700'
                        value="Password"
                      />
                    </div>
                    <PasswordInput
                      id="password1"
                      name='password'
                      placeholder='******************'
                      value={formData.password}
                      required={true}
                      onChange={handleChange}
                      disabled={loading}
                      autoComplete='current-password'
                    />
                  </div>
                  <div className="pt-2">
                    <Button type="submit" disabled={loading} className='w-full flex items-center justify-center font-bold'>
                      <AiOutlineLogin className='w-5 h-5 mr-1' />
                      Masuk
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
