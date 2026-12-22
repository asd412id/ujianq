import React from 'react';
import { render, screen } from '../testUtils';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { resetAppStore, useAppStore } from '../store/appStore';
import AuthGuard from './AuthGuard';

function renderGuard(userData: any, allow: string) {
  useAppStore.setState({ userData });
  return render(
    <MemoryRouter
      initialEntries={['/protected']}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <Routes>
        <Route path='/protected' element={<AuthGuard allow={allow}><div>halaman khusus</div></AuthGuard>} />
        <Route path='/' element={<div>beranda</div>} />
        <Route path='/ujian' element={<div>halaman ujian</div>} />
        <Route path='/superadmin/sekolah' element={<div>pilih sekolah</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('AuthGuard', () => {
  beforeEach(() => {
    localStorage.clear();
    resetAppStore();
  });

  it('mengarahkan peserta dari halaman admin ke /ujian', () => {
    renderGuard({ role: 'PESERTA', isPeserta: true }, 'admin');
    expect(screen.getByText('halaman ujian')).toBeInTheDocument();
  });

  it('mengizinkan peserta di halaman peserta', () => {
    renderGuard({ role: 'PESERTA', isPeserta: true }, 'peserta');
    expect(screen.getByText('halaman khusus')).toBeInTheDocument();
  });

  it('mengizinkan operator di halaman operator dan admin', () => {
    const { unmount } = renderGuard({ role: 'OPERATOR' }, 'operator');
    expect(screen.getByText('halaman khusus')).toBeInTheDocument();
    unmount();
    renderGuard({ role: 'OPERATOR' }, 'admin');
    expect(screen.getByText('halaman khusus')).toBeInTheDocument();
  });

  it('menolak operator dari halaman superadmin', () => {
    renderGuard({ role: 'OPERATOR' }, 'superadmin');
    expect(screen.getByText('beranda')).toBeInTheDocument();
  });

  it('mengizinkan penilai di halaman admin tetapi bukan operator', () => {
    const { unmount } = renderGuard({ role: 'PENILAI' }, 'admin');
    expect(screen.getByText('halaman khusus')).toBeInTheDocument();
    unmount();
    renderGuard({ role: 'PENILAI' }, 'operator');
    expect(screen.getByText('beranda')).toBeInTheDocument();
  });

  it('mengarahkan superadmin tanpa sekolah aktif ke pemilihan sekolah', () => {
    renderGuard({ role: 'SUPERADMIN' }, 'admin');
    expect(screen.getByText('pilih sekolah')).toBeInTheDocument();
  });

  it('mengizinkan superadmin dengan sekolah aktif di halaman operator', () => {
    localStorage.setItem('activeSekolahId', '11111111-1111-4111-8111-111111111111');
    renderGuard({ role: 'SUPERADMIN' }, 'operator');
    expect(screen.getByText('halaman khusus')).toBeInTheDocument();
  });
});
