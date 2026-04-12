import axios from 'axios'
import { Dropdown } from 'flowbite-react'
import React, { useCallback, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useRecoilState, useRecoilValue, useSetRecoilState } from 'recoil'
import { DataUjian } from '../recoil/atom/DataUjian'
import { ServerTimeOffset } from '../recoil/atom/ServerTimeOffset'
import { expandSidebar } from '../recoil/atom/navigation'
import { userDataAtom } from '../recoil/atom/userAtom'
import Timer from '../components/Timer'
import { StopUjian } from '../recoil/atom/StopUjian'
import logo from '../assets/logo512.png'
import { MdOutlineSettings } from 'react-icons/md'
import { HiMenu } from 'react-icons/hi'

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

  const endMs = useMemo(() => {
    if (!dataUjian?.start || !dataUjian?.jadwal?.duration) return null;
    const startMs = new Date(dataUjian.start).getTime();
    const durationMs = Number(dataUjian.jadwal.duration) * 60 * 1000;
    return startMs + durationMs;
  }, [dataUjian?.jadwal?.duration, dataUjian?.start]);

  const logout = () => {
    axios.post('/logout')
      .then(() => {
        localStorage.removeItem('userData');
        setUserData(null);
        navigate('/');
      })
      .catch(() => {
        localStorage.removeItem('userData');
        window.location.reload();
      })
  }

  const setEndUjian = () => {
    setStopUjian(true);
  }

  const clearActiveSekolah = () => {
    localStorage.removeItem('activeSekolahId');
    localStorage.removeItem('activeSekolahName');
    window.location.reload();
  };

  return (
    <header className='fixed inset-x-0 top-0 z-40 overflow-visible border-b border-gray-200 bg-white/80 backdrop-blur dark:border-gray-800 dark:bg-gray-900/80'>
      <div className='mx-auto flex h-14 w-full max-w-screen-2xl min-w-0 items-center px-3 sm:px-6 lg:px-10'>
        <div className='flex min-w-0 flex-1 items-center gap-3'>
          <button
            type='button'
            className='inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white/60 p-2 text-slate-700 shadow-sm shadow-slate-900/5 hover:bg-white focus:outline-none focus:ring-2 focus:ring-sky-200 dark:border-gray-800 dark:bg-gray-900/60 dark:text-slate-200'
            onClick={() => {
              setSidebarToggle(!sidebarToggle);
            }}
            aria-label='Toggle sidebar'
          >
            <HiMenu className='h-5 w-5' />
          </button>
          <Link to='/' className='flex min-w-0 items-center gap-2'>
            <img
              src={logo}
              className='h-7 w-7'
              alt={process.env.REACT_APP_APPNAME + ' Logo'}
            />
            <span className='min-w-0 max-w-[140px] truncate whitespace-nowrap text-base font-semibold tracking-tight text-sky-600 sm:max-w-none sm:text-lg dark:text-sky-100'>
              {process.env.REACT_APP_APPNAME}
            </span>
          </Link>
        </div>

        {dataUjian !== null && (
          <>
            <div className='hidden sm:flex justify-center flex-1'>
              <div className='font-bold bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-lg shadow-sm px-3 text-lg'>
                {endMs && <Timer endMs={endMs} onComplete={setEndUjian} now={serverNow} />}
              </div>
            </div>
          </>
        )}
        {dataUjian === null && <div className='flex-1' />}

        <div className='flex shrink-0 flex-1 items-center justify-end gap-2'>
          {dataUjian !== null && (
            <div className='flex sm:hidden'>
              <div className='inline-flex items-center gap-2 rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-sm font-bold tabular-nums text-emerald-700 shadow-sm shadow-slate-900/5'>
                <span className='h-2.5 w-2.5 rounded-full bg-emerald-500' />
                {endMs && <Timer endMs={endMs} onComplete={setEndUjian} now={serverNow} />}
              </div>
            </div>
          )}
          {dataUjian === null && userData?.role === 'SUPERADMIN' && activeSekolahId && (
            <button
              type='button'
              onClick={() => navigate('/superadmin/sekolah')}
              className='hidden sm:inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white/60 px-3 py-1.5 text-sm font-semibold text-slate-700 shadow-sm shadow-slate-900/5 hover:bg-white'
            >
              <span className='h-2 w-2 rounded-full bg-emerald-500' />
              <span className='max-w-[240px] truncate'>
                Sekolah: {activeSekolahName || userData?.sekolah?.name || activeSekolahId}
              </span>
            </button>
          )}
          {dataUjian === null && (
            <Dropdown
              arrowIcon={false}
              inline={true}
              placement='bottom-end'
              label={<MdOutlineSettings className='w-7 h-7 fill-slate-600 hover:fill-sky-600 transition-all duration-200 hover:rotate-90' />}
            >
              <Dropdown.Header>
                <span className='block text-sm'>
                  {userData.name}
                </span>
                {userData.role !== undefined ? (
                  <>
                    <span className='block truncate text-sm font-bold'>
                      {userData.sekolah?.name || 'Superadmin'}
                    </span>
                    <span className='block truncate text-sm font-medium'>
                      {userData.email}
                    </span>
                  </>
                ) : (
                  <>
                    <span className='block truncate text-sm'>
                      ID PESERTA: {userData.username}
                    </span>
                    <span className='block truncate text-sm font-bold'>
                      {userData.sekolah?.name || '-'}
                    </span>
                  </>
                )}
              </Dropdown.Header>
              {userData.role !== undefined && (
                <>
                  {userData.role === 'SUPERADMIN' && (
                    <>
                      <Link to={`/superadmin/sekolah`}>
                        <Dropdown.Item>
                          Pilih Sekolah
                        </Dropdown.Item>
                      </Link>
                      {activeSekolahId && (
                        <Dropdown.Item onClick={clearActiveSekolah}>
                          Keluar dari Sekolah Aktif
                        </Dropdown.Item>
                      )}
                      <Dropdown.Divider />
                    </>
                  )}
                  {userData.role === 'OPERATOR' && (
                    <>
                      <Link to={`/sekolah`}>
                        <Dropdown.Item>
                          Pengaturan Sekolah
                        </Dropdown.Item>
                      </Link>
                      <Dropdown.Divider />
                    </>
                  )}
                  <Link to={`/akun`}>
                    <Dropdown.Item>
                      Pengaturan Akun
                    </Dropdown.Item>
                  </Link>
                  <Dropdown.Divider />
                </>
              )}
              <Dropdown.Item onClick={logout}>
                Keluar
              </Dropdown.Item>
            </Dropdown>
          )}
        </div>
      </div>
    </header>
  )
}
