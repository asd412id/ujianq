import React, { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useRecoilValue } from 'recoil'
import { userDataAtom } from '../recoil/atom/userAtom'

const Akun = lazy(() => import('../Pages/Akun'));
const PengaturanSekolah = lazy(() => import('../Pages/PengaturanSekolah'));
const Dashboard = lazy(() => import('../Pages/Dashboard'));
const IndexMapel = lazy(() => import('../Pages/Mapel/Index'));
const IndexPenilai = lazy(() => import('../Pages/Penilai/Index'));
const IndexPeserta = lazy(() => import('../Pages/Peserta/Index'));
const IndexJadwalKategori = lazy(() => import('../Pages/JadwalKategori/Index'));
const IndexSoalKategori = lazy(() => import('../Pages/SoalKategori/Index'));
const IndexSoal = lazy(() => import('../Pages/Soal/Index'));
const IndexSoalItem = lazy(() => import('../Pages/SoalItem/Index'));
const IndexJadwal = lazy(() => import('../Pages/Jadwal/Index'));
const Ujian = lazy(() => import('../Pages/Ujian/Index'));
const PageNotFound = lazy(() => import('../Pages/PageNotFound'));
const SuperadminSekolah = lazy(() => import('../Pages/SuperadminSekolah/Index'));
const SuperadminUsers = lazy(() => import('../Pages/SuperadminUsers/Index'));
const Tes = lazy(() => import('../Pages/Ujian/Tes'));
const Monitor = lazy(() => import('../Pages/Jadwal/Monitor'));
const Penilaian = lazy(() => import('../Pages/Jadwal/Penilaian'));

function AuthGuard({ allow, children }) {
  const userData = useRecoilValue(userDataAtom);
  const isPeserta = userData?.isPeserta === true;

  if (allow === 'admin' && isPeserta) return <Navigate to='/ujian' replace />;
  if (allow === 'peserta' && !isPeserta) return <Navigate to='/' replace />;
  if (allow === 'superadmin' && userData?.role !== 'SUPERADMIN') return <Navigate to='/' replace />;
  return children;
}

const Loading = () => (
  <div className="flex items-center justify-center h-screen">
    <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600" />
  </div>
);

export default function WebRoutes() {
  const userData = useRecoilValue(userDataAtom);
  const isPeserta = userData?.isPeserta === true;

  return (
    <BrowserRouter>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path='/' element={isPeserta ? <Navigate to='/ujian' replace /> : <Dashboard />} />

          <Route path='/akun' element={<Akun />} />
          <Route path='/sekolah' element={<AuthGuard allow='admin'><PengaturanSekolah /></AuthGuard>} />
          <Route path='/mapel' element={<AuthGuard allow='admin'><IndexMapel /></AuthGuard>} />
          <Route path='/penilai' element={<AuthGuard allow='admin'><IndexPenilai /></AuthGuard>} />
          <Route path='/peserta' element={<AuthGuard allow='admin'><IndexPeserta /></AuthGuard>} />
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
      </Suspense>
    </BrowserRouter >
  )
}
