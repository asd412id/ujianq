import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAppStore } from '../store/appStore';

export default function AuthGuard({ allow, children }: any) {
  const userData = useAppStore((state) => state.userData);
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
