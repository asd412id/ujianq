import React from 'react';
import { BookOpen, Building2, CalendarDays, GraduationCap, LayoutDashboard, Library, Users } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useRecoilValue } from 'recoil';
import { userDataAtom } from '../recoil/atom/userAtom';
import { expandSidebar } from '../recoil/atom/navigation';
import { DataUjian } from '../recoil/atom/DataUjian';
import SoalNumber from '../components/SoalNumber';
import { cn } from '../lib/utils';

function NavItem({ to, icon: Icon, label, active }: any) {
  return (
    <Link
      to={to}
      className={cn(
        'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
        active
          ? 'bg-primary/10 text-primary'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      )}
    >
      {active && <span className='absolute inset-y-2 left-0 w-0.5 rounded-full bg-primary' />}
      <Icon className='h-4 w-4 shrink-0' />
      <span className='truncate'>{label}</span>
    </Link>
  );
}

function SectionLabel({ children }: any) {
  return <p className='px-3 pb-1 pt-4 text-[11px] font-bold uppercase tracking-widest text-muted-foreground'>{children}</p>;
}

export default function SidebarMenu() {
  const userData = useRecoilValue(userDataAtom);
  const sidebarToggle = useRecoilValue(expandSidebar);
  const dataUjian = useRecoilValue(DataUjian);
  const location = useLocation();
  const activeSekolahId = localStorage.getItem('activeSekolahId');
  const activeSekolahName = localStorage.getItem('activeSekolahName');
  const superadminScoped = userData?.role === 'SUPERADMIN' && Boolean(activeSekolahId);
  const isPeserta = userData?.isPeserta === true || userData?.role === 'PESERTA';

  const roleLabel =
    userData?.role === 'SUPERADMIN'
      ? 'Superadmin'
      : userData?.role === 'OPERATOR'
        ? 'Operator Sekolah'
        : userData?.role === 'PENILAI'
          ? 'Penilai'
          : isPeserta
            ? 'Peserta Ujian'
            : '';

  const sekolahLabel = activeSekolahName || userData?.sekolah?.name;

  return (
    <aside
      aria-label='Menu utama'
      className={cn(
        'fixed bottom-0 left-0 top-14 z-30 w-[264px] border-r border-border bg-card/95 backdrop-blur transition-transform duration-200 ease-out',
        sidebarToggle ? 'translate-x-0' : '-translate-x-full'
      )}
    >
      <div className='flex h-full flex-col overflow-y-auto px-3 pb-6 pt-4'>
        {isPeserta && (
          <div className='rounded-xl border border-border bg-muted/40 px-3 py-3'>
            <p className='text-[11px] font-bold uppercase tracking-widest text-muted-foreground'>{roleLabel}</p>
            <p className='mt-1 truncate text-sm font-semibold text-foreground'>{userData?.name || userData?.username}</p>
            {userData?.ruang && (
              <p className='mt-1 truncate text-xs font-medium text-muted-foreground'>Ruang {userData.ruang}</p>
            )}
          </div>
        )}

        {userData?.role !== undefined && !isPeserta && (
          <>
            <div className='rounded-xl border border-border bg-muted/40 px-3 py-3'>
              <div className='flex items-start justify-between gap-3'>
                <div className='min-w-0'>
                  <p className='text-[11px] font-bold uppercase tracking-widest text-muted-foreground'>{roleLabel}</p>
                  <p className='mt-1 truncate text-sm font-semibold text-foreground'>
                    {sekolahLabel || (userData?.role === 'SUPERADMIN' ? 'Semua Sekolah' : '-')}
                  </p>
                </div>
                <span
                  className={cn(
                    'mt-1 h-2 w-2 shrink-0 rounded-full',
                    superadminScoped || userData?.role !== 'SUPERADMIN' ? 'bg-success' : 'bg-warning'
                  )}
                />
              </div>
              {userData?.role === 'SUPERADMIN' && !superadminScoped && (
                <div className='mt-2 rounded-lg bg-warning/10 px-2.5 py-2 text-[11px] font-medium text-warning'>
                  Pilih sekolah terlebih dahulu untuk mulai mengelola data.
                </div>
              )}
            </div>

            <SectionLabel>Menu</SectionLabel>
            <div className='flex flex-col gap-0.5'>
              <NavItem to='/' icon={LayoutDashboard} label='Beranda' active={location.pathname === '/'} />
              {userData.role === 'SUPERADMIN' && (
                <NavItem
                  to='/superadmin/sekolah'
                  icon={Building2}
                  label='Sekolah'
                  active={location.pathname === '/superadmin/sekolah'}
                />
              )}
              {userData.role === 'SUPERADMIN' && (
                <NavItem
                  to='/superadmin/users'
                  icon={Users}
                  label='Pengguna Sekolah'
                  active={location.pathname === '/superadmin/users'}
                />
              )}
            </div>

            {(userData.role === 'OPERATOR' || superadminScoped) && (
              <>
                <SectionLabel>Manajemen</SectionLabel>
                <div className='flex flex-col gap-0.5'>
                  <NavItem to='/mapel' icon={BookOpen} label='Mata Pelajaran' active={location.pathname === '/mapel'} />
                  <NavItem to='/penilai' icon={GraduationCap} label='Penilai' active={location.pathname === '/penilai'} />
                  <NavItem to='/peserta' icon={Users} label='Peserta' active={location.pathname === '/peserta'} />
                </div>
              </>
            )}

            {(userData.role !== 'SUPERADMIN' || superadminScoped) && (
              <>
                <SectionLabel>Ujian</SectionLabel>
                <div className='flex flex-col gap-0.5'>
                  <NavItem to='/soal' icon={Library} label='Bank Soal' active={location.pathname.startsWith('/soal')} />
                  <NavItem to='/jadwal' icon={CalendarDays} label='Jadwal Ujian' active={location.pathname.startsWith('/jadwal')} />
                </div>
              </>
            )}
          </>
        )}

        {isPeserta && userData.username &&
          (dataUjian?.peserta_tests?.length > 0 ? (
            <SoalNumber />
          ) : (
            <div className='mt-4 rounded-xl border border-border bg-muted/40 p-3'>
              <p className='text-[13px] font-semibold text-foreground'>Panduan singkat</p>
              <div className='mt-2 space-y-2 text-xs leading-relaxed text-muted-foreground'>
                <div className='flex gap-2'>
                  <span className='mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-success' />
                  <p>Pastikan biodata sudah benar.</p>
                </div>
                <div className='flex gap-2'>
                  <span className='mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary' />
                  <p>Pilih ujian yang tersedia, lalu konfirmasi untuk mulai.</p>
                </div>
                <div className='flex gap-2'>
                  <span className='mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-warning' />
                  <p>Riwayat ujian yang sudah dikerjakan tampil di bawah.</p>
                </div>
                <div className='rounded-lg bg-warning/10 p-2 text-[11px] font-medium text-warning'>
                  Waktu mulai berjalan setelah konfirmasi. Ujian selesai otomatis saat waktu habis.
                </div>
              </div>
            </div>
          ))}
      </div>
    </aside>
  );
}
