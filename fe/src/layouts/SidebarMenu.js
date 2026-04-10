import React from 'react'
import { Sidebar } from 'flowbite-react';
import { HiChartPie, HiOfficeBuilding, HiUserGroup } from 'react-icons/hi'
import { MdLibraryBooks, MdSchedule } from 'react-icons/md'
import { ImBooks } from 'react-icons/im'
import { GiGraduateCap } from 'react-icons/gi'
import { Link, useLocation } from 'react-router-dom';
import { useRecoilValue } from 'recoil';
import { userDataAtom } from '../recoil/atom/userAtom';
import { expandSidebar } from '../recoil/atom/navigation';
import { DataUjian } from '../recoil/atom/DataUjian';
import SoalNumber from '../components/SoalNumber';

export default function SidebarMenu() {
  const userData = useRecoilValue(userDataAtom);
  const sidebarToggle = useRecoilValue(expandSidebar);
  const dataUjian = useRecoilValue(DataUjian);
  const location = useLocation();
  const activeSekolahId = localStorage.getItem('activeSekolahId');
  const activeSekolahName = localStorage.getItem('activeSekolahName');
  const superadminScoped = userData?.role === 'SUPERADMIN' && Boolean(activeSekolahId);

  const roleLabel = userData?.role === 'SUPERADMIN'
    ? 'Superadmin'
    : userData?.role === 'OPERATOR'
      ? 'Operator Sekolah'
      : userData?.role === 'PENILAI'
        ? 'Penilai'
        : '';

  const sekolahLabel = activeSekolahName || userData?.sekolah?.name;

  const itemClassName =
    'group rounded-xl px-3 py-2 text-[13px] font-semibold tracking-tight text-slate-700 hover:bg-slate-900/5 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-white/5 dark:hover:text-white';

  return (
    <div className="w-fit">
      <Sidebar aria-label="Sidebar with logo branding example"
        className={'w-72 left-0 bottom-0 fixed z-30 top-14 border-r border-gray-200 bg-white/80 backdrop-blur shadow-xl shadow-slate-900/5 transition-transform duration-200 ease-out dark:border-gray-800 dark:bg-gray-900/80 ' + (sidebarToggle ? 'translate-x-0' : '-translate-x-full')}>
        <Sidebar.Items>
          <Sidebar.ItemGroup className='list-none ml-0 space-y-1 px-2 pb-3'>
            {userData.role !== undefined &&
              <>
                <div className='mb-2 rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white/80 via-white/70 to-slate-50/60 px-3 py-3 shadow-sm shadow-slate-900/5 dark:border-gray-800 dark:from-gray-900/70 dark:via-gray-900/60 dark:to-gray-900/40'>
                  <div className='flex items-start justify-between gap-3'>
                    <div className='min-w-0'>
                      <p className='text-xs font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400'>
                        {roleLabel}
                      </p>
                      <p className='mt-1 min-w-0 truncate text-sm font-bold tracking-tight text-slate-900 dark:text-white'>
                        {sekolahLabel || (userData?.role === 'SUPERADMIN' ? 'Global' : '-')}
                      </p>
                    </div>
                    <span className={'mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full ' + (superadminScoped || userData?.role !== 'SUPERADMIN' ? 'bg-emerald-500' : 'bg-amber-500')} />
                  </div>
                  {userData?.role === 'SUPERADMIN' && !superadminScoped && (
                    <div className='mt-2 rounded-xl bg-amber-50 px-2.5 py-2 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200'>
                      Pilih sekolah untuk mengelola data.
                    </div>
                  )}
                </div>

                <p className='px-3 pt-1 text-[11px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500'>Menu</p>
                <Sidebar.Item
                  to='/'
                  as={Link}
                  icon={HiChartPie}
                  active={location.pathname === '/'}
                  className={itemClassName}
                >
                  Beranda
                </Sidebar.Item>
                {userData.role === 'SUPERADMIN' &&
                  <Sidebar.Item
                    to='/superadmin/sekolah'
                    as={Link}
                    icon={HiOfficeBuilding}
                    active={location.pathname === '/superadmin/sekolah'}
                    className={itemClassName}
                  >
                    Sekolah
                  </Sidebar.Item>
                }
                {userData.role === 'SUPERADMIN' &&
                  <Sidebar.Item
                    to='/superadmin/users'
                    as={Link}
                    icon={HiUserGroup}
                    active={location.pathname === '/superadmin/users'}
                    className={itemClassName}
                  >
                    User Sekolah
                  </Sidebar.Item>
                }
                {(userData.role === 'OPERATOR' || superadminScoped) &&
                  <>
                    <div className='my-2 border-t border-slate-200/70 dark:border-gray-800' />
                    <p className='px-3 pt-1 text-[11px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500'>Manajemen</p>
                    <Sidebar.Item
                      to='/mapel'
                      as={Link}
                      icon={ImBooks}
                      active={location.pathname === '/mapel'}
                      className={itemClassName}
                    >
                      Mata Pelajaran
                    </Sidebar.Item>
                    <Sidebar.Item
                      to='/penilai'
                      as={Link}
                      icon={GiGraduateCap}
                      active={location.pathname === '/penilai'}
                      className={itemClassName}
                    >
                      Penilai
                    </Sidebar.Item>
                    <Sidebar.Item
                      to='/peserta'
                      as={Link}
                      icon={HiUserGroup}
                      active={location.pathname === '/peserta'}
                      className={itemClassName}
                    >
                      Peserta
                    </Sidebar.Item>
                  </>
                }
                {(userData.role !== 'SUPERADMIN' || superadminScoped) && (
                  <>
                    <div className='my-2 border-t border-slate-200/70 dark:border-gray-800' />
                    <p className='px-3 pt-1 text-[11px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500'>Ujian</p>
                    <Sidebar.Item
                      to='/soal'
                      as={Link}
                      icon={MdLibraryBooks}
                      active={location.pathname.startsWith('/soal')}
                      className={itemClassName}
                    >
                      Bank Soal
                    </Sidebar.Item>
                    <Sidebar.Item
                      to='/jadwal'
                      as={Link}
                      icon={MdSchedule}
                      active={location.pathname.startsWith('/jadwal')}
                      className={itemClassName}
                    >
                      Jadwal Ujian
                    </Sidebar.Item>
                  </>
                )}
              </>
            }
            {userData.username && (
              (dataUjian?.peserta_tests?.length > 0)
                ? <SoalNumber />
                : (
                  <div className='mt-2 rounded-xl border border-slate-200/70 bg-white/70 p-3 text-slate-700 shadow-sm shadow-slate-900/5 dark:border-gray-800 dark:bg-gray-900/70'>
                    <p className='text-sm font-semibold text-sky-700 dark:text-sky-300'>Panduan singkat</p>
                    <div className='mt-2 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300'>
                      <div className='flex gap-2'>
                        <span className='mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-500' />
                        <p>Biodata peserta.</p>
                      </div>
                      <div className='flex gap-2'>
                        <span className='mt-1 h-2 w-2 shrink-0 rounded-full bg-sky-500' />
                        <p>Ujian tersedia. Klik untuk konfirmasi dan mulai ujian.</p>
                      </div>
                      <div className='flex gap-2'>
                        <span className='mt-1 h-2 w-2 shrink-0 rounded-full bg-amber-500' />
                        <p>Riwayat ujian yang sudah dikerjakan.</p>
                      </div>
                      <div className='rounded-lg bg-rose-50 p-2 text-[11px] font-semibold text-rose-700 dark:bg-rose-500/10 dark:text-rose-200'>
                        Timer mulai setelah konfirmasi. Ujian otomatis selesai ketika waktu habis.
                      </div>
                    </div>
                  </div>
                )
            )}
          </Sidebar.ItemGroup>
        </Sidebar.Items>
      </Sidebar>
    </div>
  )
}
