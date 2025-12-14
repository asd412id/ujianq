import React from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useRecoilValue } from 'recoil'
import Akun from '../Pages/Akun'
import PengaturanSekolah from '../Pages/PengaturanSekolah'
import Dashboard from '../Pages/Dashboard'
import IndexMapel from '../Pages/Mapel/Index'
import IndexPenilai from '../Pages/Penilai/Index'
import IndexPeserta from '../Pages/Peserta/Index'
import IndexJadwalKategori from '../Pages/JadwalKategori/Index';
import IndexSoalKategori from '../Pages/SoalKategori/Index';
import IndexSoal from '../Pages/Soal/Index';
import IndexSoalItem from '../Pages/SoalItem/Index';
import IndexJadwal from '../Pages/Jadwal/Index';
import Jadwal from '../Pages/Jadwal/Index';
import Ujian from '../Pages/Ujian/Index';
import PageNotFound from '../Pages/PageNotFound';
import SuperadminSekolah from '../Pages/SuperadminSekolah/Index';
import SuperadminUsers from '../Pages/SuperadminUsers/Index';
import Tes from '../Pages/Ujian/Tes'
import Monitor from '../Pages/Jadwal/Monitor'
import Penilaian from '../Pages/Jadwal/Penilaian'
import { userDataAtom } from '../recoil/atom/userAtom'

export default function WebRoutes() {
  const userData = useRecoilValue(userDataAtom);
  const isPeserta = userData?.role === undefined;

  return (
    <BrowserRouter>
      <Routes>
        <Route exact path='/' element={isPeserta ? <Navigate to='/ujian' replace /> : <Dashboard />} />

        <Route path='/akun' element={<Akun />} />
        <Route path='/sekolah' element={<PengaturanSekolah />} />
        <Route path='/mapel' element={<IndexMapel />} />
        <Route path='/penilai' element={<IndexPenilai />} />
        <Route path='/peserta' element={<IndexPeserta />} />
        <Route exact path='/soal' element={<IndexSoalKategori />} />
        <Route path='/soal/:katid' element={<IndexSoal />} />
        <Route path='/soal/:katid/:soalid' element={<IndexSoalItem />} />
        <Route exact path='/jadwal' element={<IndexJadwalKategori />} />
        <Route path='/jadwal/:jid' element={<IndexJadwal />} />
        <Route path='/jadwal/:jid/:id/monitor' element={<Monitor />} />
        <Route path='/jadwal/:jid/:id/penilaian' element={<Penilaian />} />
        <Route path='/jadwal' element={<Jadwal />} />
        <Route path='/jadwal/:id' element={<Jadwal />} />
        <Route path='/ujian/*' element={<Ujian />} />
        <Route path='/superadmin/sekolah' element={<SuperadminSekolah />} />
        <Route path='/superadmin/users' element={<SuperadminUsers />} />
        <Route path='/ujian/tes' element={<Tes />} />

        <Route path='*' element={<PageNotFound />} />
      </Routes>
    </BrowserRouter >
  )
}
