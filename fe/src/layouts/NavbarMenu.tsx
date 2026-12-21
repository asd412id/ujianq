import axios from 'axios';
import React, { useCallback, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useRecoilState, useRecoilValue, useSetRecoilState } from 'recoil';
import { ChevronDown, LogOut, Menu, Settings, UserRound } from 'lucide-react';
import { DataUjian } from '../recoil/atom/DataUjian';
import { ServerTimeOffset } from '../recoil/atom/ServerTimeOffset';
import { expandSidebar } from '../recoil/atom/navigation';
import { userDataAtom } from '../recoil/atom/userAtom';
import Timer from '../components/Timer';
import { StopUjian } from '../recoil/atom/StopUjian';
import logo from '../assets/logo512.png';
import { Button } from '../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';

export default function NavbarMenu() {
  const [userData, setUserData] = useRecoilState(userDataAtom);
  const [sidebarToggle, setSidebarToggle] = useRecoilState(expandSidebar);
  const dataUjian = useRecoilValue(DataUjian);
  const serverTimeOffset = useRecoilValue(ServerTimeOffset);
  const serverNow = useCallback(() => Date.now() + serverTimeOffset, [serverTimeOffset]);
  const setStopUjian = useSetRecoilState(StopUjian);
  const navigate = useNavigate();
  const activeSekolahId = localStorage.getItem('activeSekolahId');
  const activeSekolahName = localStorage.getItem('activeSekolahName');
  const isPeserta = userData?.isPeserta === true || userData?.role === 'PESERTA';

  const endMs = useMemo(() => {
    if (!dataUjian?.start || !dataUjian?.jadwal?.duration) return null;
    const startMs = new Date(dataUjian.start).getTime();
    const durationMs = Number(dataUjian.jadwal.duration) * 60 * 1000;
    return startMs + durationMs;
  }, [dataUjian?.jadwal?.duration, dataUjian?.start]);

  const logout = () => {
    axios
      .post('/logout')
      .then(() => {
        localStorage.removeItem('userData');
        setUserData(null);
        navigate('/');
      })
      .catch(() => {
        localStorage.removeItem('userData');
        window.location.reload();
      });
  };

  const setEndUjian = () => {
    setStopUjian(true);
  };

  const clearActiveSekolah = () => {
    localStorage.removeItem('activeSekolahId');
    localStorage.removeItem('activeSekolahName');
    window.location.reload();
  };

  const initials = String(userData?.name || userData?.username || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part: string) => part[0]?.toUpperCase())
    .join('');

  return (
    <header className='fixed inset-x-0 top-0 z-40 h-14 border-b border-border bg-card/85 backdrop-blur'>
      <div className='mx-auto flex h-14 w-full max-w-[1440px] items-center gap-3 px-3 sm:px-6 lg:px-8'>
        <div className='flex min-w-0 flex-1 items-center gap-2 sm:gap-3'>
          <Button
            variant='ghost'
            size='icon'
            className='shrink-0'
            onClick={() => setSidebarToggle(!sidebarToggle)}
            aria-label='Buka menu'
          >
            <Menu className='h-5 w-5' />
          </Button>
          <Link to='/' className='flex min-w-0 items-center gap-2'>
            <img src={logo} className='h-8 w-8 rounded-lg' alt={process.env.REACT_APP_APPNAME + ' Logo'} />
            <span className='truncate text-[15px] font-bold tracking-tight text-foreground'>
              {process.env.REACT_APP_APPNAME}
            </span>
          </Link>
        </div>

        {dataUjian !== null ? (
          <div className='hidden justify-center sm:flex sm:flex-1'>
            <div className='inline-flex items-center gap-2 rounded-full border border-success/25 bg-success/10 px-4 py-1.5 text-base font-bold tabular-nums text-success'>
              {endMs && <Timer endMs={endMs} onComplete={setEndUjian} now={serverNow} />}
            </div>
          </div>
        ) : (
          <div className='flex-1' />
        )}

        <div className='flex shrink-0 items-center justify-end gap-2'>
          {dataUjian !== null && (
            <div className='inline-flex items-center gap-2 rounded-full border border-success/25 bg-success/10 px-3 py-1.5 text-sm font-bold tabular-nums text-success sm:hidden'>
              {endMs && <Timer endMs={endMs} onComplete={setEndUjian} now={serverNow} />}
            </div>
          )}

          {dataUjian === null && userData?.role === 'SUPERADMIN' && activeSekolahId && (
            <Button
              variant='outline'
              size='sm'
              onClick={() => navigate('/superadmin/sekolah')}
              className='hidden max-w-[280px] sm:inline-flex'
            >
              <span className='h-2 w-2 shrink-0 rounded-full bg-success' />
              <span className='truncate'>{activeSekolahName || userData?.sekolah?.name || 'Sekolah aktif'}</span>
            </Button>
          )}

          {dataUjian === null && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type='button'
                  className='inline-flex items-center gap-2 rounded-full border border-border bg-card py-1 pl-1 pr-2 text-left transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                >
                  <span className='flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary'>
                    {initials || <UserRound className='h-4 w-4' />}
                  </span>
                  <span className='hidden max-w-[160px] truncate text-[13px] font-semibold text-foreground sm:block'>
                    {userData?.name || userData?.username || 'Akun'}
                  </span>
                  <ChevronDown className='h-4 w-4 text-muted-foreground' />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end' className='w-60'>
                <DropdownMenuLabel className='space-y-0.5'>
                  <span className='block truncate text-sm font-semibold text-foreground'>{userData?.name || userData?.username}</span>
                  {isPeserta ? (
                    <>
                      <span className='block truncate text-xs font-medium text-muted-foreground'>Peserta Ujian</span>
                      <span className='block truncate text-xs text-muted-foreground'>Nomor Peserta: {userData?.username}</span>
                    </>
                  ) : (
                    <>
                      <span className='block truncate text-xs font-medium text-muted-foreground'>
                        {userData?.sekolah?.name || (userData?.role === 'SUPERADMIN' ? 'Semua Sekolah' : '-')}
                      </span>
                      {userData?.email && (
                        <span className='block truncate text-xs text-muted-foreground'>{userData?.email}</span>
                      )}
                    </>
                  )}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {userData?.role === 'SUPERADMIN' && (
                  <>
                    <DropdownMenuItem onClick={() => navigate('/superadmin/sekolah')}>Pilih Sekolah</DropdownMenuItem>
                    {activeSekolahId && (
                      <DropdownMenuItem onClick={clearActiveSekolah}>Keluar dari Sekolah Aktif</DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                  </>
                )}
                {userData?.role === 'OPERATOR' && (
                  <>
                    <DropdownMenuItem onClick={() => navigate('/sekolah')}>Pengaturan Sekolah</DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                {userData?.role !== undefined && !isPeserta && (
                  <>
                    <DropdownMenuItem onClick={() => navigate('/akun')}>
                      <Settings className='h-4 w-4' />
                      Pengaturan Akun
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem onClick={logout} className='text-destructive focus:bg-destructive/10'>
                  <LogOut className='h-4 w-4' />
                  Keluar
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    </header>
  );
}
