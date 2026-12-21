import React from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useRecoilValue } from 'recoil'
import { userDataAtom } from '../recoil/atom/userAtom'

import Akun from '../Pages/Akun';
import PengaturanSekolah from '../Pages/PengaturanSekolah';
import Dashboard from '../Pages/Dashboard';
import IndexMapel from '../Pages/Mapel/Index';
import IndexPenilai from '../Pages/Penilai/Index';
import IndexPeserta from '../Pages/Peserta/Index';
import IndexJadwalKategori from '../Pages/JadwalKategori/Index';
import IndexSoalKategori from '../Pages/SoalKategori/Index';
import IndexSoal from '../Pages/Soal/Index';
import IndexSoalItem from '../Pages/SoalItem/Index';
import IndexJadwal from '../Pages/Jadwal/Index';
import Ujian from '../Pages/Ujian/Index';
import PageNotFound from '../Pages/PageNotFound';
import SuperadminSekolah from '../Pages/SuperadminSekolah/Index';
import SuperadminUsers from '../Pages/SuperadminUsers/Index';
import Tes from '../Pages/Ujian/Tes';
import Monitor from '../Pages/Jadwal/Monitor';
import Penilaian from '../Pages/Jadwal/Penilaian';

function AuthGuard({ allow, children }) {
  const userData = useRecoilValue(userDataAtom);
  const isPeserta = userData?.isPeserta === true || userData?.role === 'PESERTA';
  const role = userData?.role;
  const hasActiveSekolah = Boolean(localStorage.getItem('activeSekolahId'));

  if (allow === 'peserta') return isPeserta ? children : <Navigate to='/' replace />;
  if (isPeserta) return <Navigate to='/ujian' replace />;
  if (allow === 'superadmin' && role !== 'SUPERADMIN') return <Navigate to='/' replace />;
  if (allow === 'akun') return children;

  // Halaman manajemen sekolah (mapel, penilai, peserta, pengaturan sekolah)
  if (allow === 'operator') {
    if (role === 'OPERATOR' || (role === 'SUPERADMIN' && hasActiveSekolah)) return children;
    return <Navigate to={role === 'SUPERADMIN' ? '/superadmin/sekolah' : '/'} replace />;
  }

  // Halaman ujian (bank soal, jadwal, monitor, penilaian)
  if (allow === 'admin') {
    if (role === 'OPERATOR' || role === 'PENILAI' || (role === 'SUPERADMIN' && hasActiveSekolah)) return children;
    return <Navigate to={role === 'SUPERADMIN' ? '/superadmin/sekolah' : '/'} replace />;
  }

  return children;
}

export default function WebRoutes() {
  const userData = useRecoilValue(userDataAtom);
  const isPeserta = userData?.isPeserta === true || userData?.role === 'PESERTA';

  return (
    <BrowserRouter>
      <Routes>
        <Route path='/' element={isPeserta ? <Navigate to='/ujian' replace /> : <Dashboard />} />

        <Route path='/akun' element={<AuthGuard allow='akun'><Akun /></AuthGuard>} />
        <Route path='/sekolah' element={<AuthGuard allow='operator'><PengaturanSekolah /></AuthGuard>} />
        <Route path='/mapel' element={<AuthGuard allow='operator'><IndexMapel /></AuthGuard>} />
        <Route path='/penilai' element={<AuthGuard allow='operator'><IndexPenilai /></AuthGuard>} />
        <Route path='/peserta' element={<AuthGuard allow='operator'><IndexPeserta /></AuthGuard>} />
        <Route path='/soal' element={<AuthGuard allow='admin'><IndexSoalKategori /></AuthGuard>} />
        <Route path='/soal/:katid' element={<AuthGuard allow='admin'><IndexSoal /></AuthGuard>} />
        <Route path='/soal/:katid/:soalid' element={<AuthGuard allow='admin'><IndexSoalItem /></AuthGuard>} />
        <Route path='/jadwal' element={<AuthGuard allow='admin'><IndexJadwalKategori /></AuthGuard>} />
        <Route path='/jadwal/:jid' element={<AuthGuard allow='admin'><IndexJadwal /></AuthGuard>} />
        <Route path='/jadwal/:jid/:id/monitor' element={<AuthGuard allow='admin'><Monitor /></AuthGuard>} />
        <Route path='/jadwal/:jid/:id/penilaian' element={<AuthGuard allow='admin'><Penilaian /></AuthGuard>} />
        <Route path='/ujian/tes' element={<AuthGuard allow='peserta'><Tes /></AuthGuard>} />
        <Route path='/ujian/*' element={<AuthGuard allow='peserta'><Ujian /></AuthGuard>} />
        <Route path='/superadmin/sekolah' element={<AuthGuard allow='superadmin'><SuperadminSekolah /></AuthGuard>} />
        <Route path='/superadmin/users' element={<AuthGuard allow='superadmin'><SuperadminUsers /></AuthGuard>} />

        <Route path='*' element={<PageNotFound />} />
      </Routes>
    </BrowserRouter >
  )
}
