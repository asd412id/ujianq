import axios from 'axios'
import React, { useCallback, useEffect, useState } from 'react'
import { Spinner } from 'flowbite-react'
import { GiGraduateCap } from 'react-icons/gi'
import { HiUserGroup } from 'react-icons/hi'
import { ImBooks } from 'react-icons/im'
import { MdLibraryBooks, MdSchedule } from 'react-icons/md'
import { useRecoilValue } from 'recoil'
import Auth from '../layouts/Auth'
import { userDataAtom } from '../recoil/atom/userAtom'

export default function Dashboard() {
  const userData = useRecoilValue(userDataAtom);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({
    mapel: '...',
    penilai: '...',
    peserta: '...',
    soal: '...',
    jadwal: '...',
    storageUsedBytes: 0,
    maxStorageBytes: 0,
    sekolahCount: 0,
    operatorCount: 0,
    totalStorageUsedBytes: 0,
    totalMaxStorageBytes: 0
  });

  const formatBytes = (bytes) => {
    const b = Number(bytes) || 0;
    if (b <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(Math.floor(Math.log(b) / Math.log(1024)), units.length - 1);
    const val = b / Math.pow(1024, i);
    return `${val.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
  };

  const splitBytes = (value) => {
    const raw = String(value ?? '').trim();
    if (!raw) return { num: '-', unit: '' };
    if (raw === '∞') return { num: '∞', unit: '' };
    const parts = raw.split(' ').filter(Boolean);
    return { num: parts[0] ?? raw, unit: parts[1] ?? '' };
  };

  const StatCard = ({ label, value, icon: Icon, accent = 'sky', loading: cardLoading = false }) => {
    const accentMap = {
      emerald: {
        iconBg: 'bg-emerald-500',
        glow: 'from-emerald-500/10 via-transparent to-transparent',
        ring: 'ring-emerald-100'
      },
      violet: {
        iconBg: 'bg-violet-500',
        glow: 'from-violet-500/10 via-transparent to-transparent',
        ring: 'ring-violet-100'
      },
      amber: {
        iconBg: 'bg-amber-500',
        glow: 'from-amber-500/10 via-transparent to-transparent',
        ring: 'ring-amber-100'
      },
      fuchsia: {
        iconBg: 'bg-fuchsia-500',
        glow: 'from-fuchsia-500/10 via-transparent to-transparent',
        ring: 'ring-fuchsia-100'
      },
      rose: {
        iconBg: 'bg-rose-500',
        glow: 'from-rose-500/10 via-transparent to-transparent',
        ring: 'ring-rose-100'
      },
      sky: {
        iconBg: 'bg-sky-500',
        glow: 'from-sky-500/10 via-transparent to-transparent',
        ring: 'ring-sky-100'
      }
    };
    const a = accentMap[accent] ?? accentMap.sky;

    return (
      <div className="group relative overflow-hidden rounded-2xl border border-slate-200/60 bg-white/70 backdrop-blur shadow-sm shadow-slate-900/5 transition hover:shadow-md">
        <div className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${a.glow}`} />
        <div className="relative flex items-center gap-4 p-5">
          <div className={`flex h-12 w-12 items-center justify-center rounded-xl ${a.iconBg} ring-4 ${a.ring} ring-opacity-60`}
          >
            <Icon className="h-7 w-7 fill-white" />
          </div>
          <div className="flex-1">
            <div className="text-xs font-semibold tracking-wider text-slate-500">
              {label}
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              {cardLoading ? (
                <div className="flex flex-col gap-2">
                  <div className="h-7 w-24 animate-pulse rounded-lg bg-slate-200/80 dark:bg-slate-700/70" />
                  <div className="h-3 w-16 animate-pulse rounded bg-slate-200/60 dark:bg-slate-700/50" />
                </div>
              ) : (
                <div className="break-words text-2xl font-bold leading-tight tracking-tight text-slate-800">{value}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const getStatus = useCallback(async () => {
    setLoading(true);
    try {
      if (userData.role === 'SUPERADMIN') {
        const activeSekolahId = localStorage.getItem('activeSekolahId');
        if (!activeSekolahId) {
          const res = await axios.get('/superadmin/sekolahs/stats');
          setStatus((prev) => ({
            ...prev,
            sekolahCount: res.data.sekolahCount,
            operatorCount: res.data.operatorCount,
            totalStorageUsedBytes: res.data.totalStorageUsedBytes,
            totalMaxStorageBytes: res.data.totalMaxStorageBytes
          }));
          return;
        }
      }
      const res = await axios.get('/sekolah/status');
      setStatus({ ...res.data });
    } catch (error) {
      setError(error.response?.data.message ?? 'Tidak dapat memuat status');
      setTimeout(() => {
        setError(null);
      }, 3000);
    } finally {
      setLoading(false);
    }
  }, [userData.role]);

  useEffect(() => {
    getStatus();
  }, [getStatus]);

  return (
    <Auth title='Beranda' error={error}>
      <div className='relative'>
        {loading && (
          <div className='absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-2xl bg-white/40 backdrop-blur-sm dark:bg-gray-900/40'>
            <Spinner />
            <span className='text-sm font-semibold text-slate-700 dark:text-slate-200'>Memuat data ...</span>
          </div>
        )}
        <div className="grid grid-flow-row gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {userData.role === 'SUPERADMIN' && localStorage.getItem('activeSekolahId') && (
          <>
            <StatCard label="MATA PELAJARAN" value={status.mapel} icon={ImBooks} accent="emerald" loading={loading} />
            <StatCard label="PENILAI" value={status.penilai} icon={GiGraduateCap} accent="violet" loading={loading} />
            <StatCard label="PESERTA UJIAN" value={status.peserta} icon={HiUserGroup} accent="amber" loading={loading} />
          </>
        )}
        {userData.role === 'SUPERADMIN' && !localStorage.getItem('activeSekolahId') && (
          <>
            <StatCard label="SEKOLAH" value={status.sekolahCount} icon={MdSchedule} accent="rose" loading={loading} />
            <StatCard label="OPERATOR" value={status.operatorCount} icon={HiUserGroup} accent="amber" loading={loading} />
            <StatCard label="TOTAL STORAGE" value={formatBytes(status.totalStorageUsedBytes)} icon={MdLibraryBooks} accent="fuchsia" loading={loading} />
          </>
        )}
        {userData.role === 'OPERATOR' && (
          <>
            <StatCard label="MATA PELAJARAN" value={status.mapel} icon={ImBooks} accent="emerald" loading={loading} />
            <StatCard label="PENILAI" value={status.penilai} icon={GiGraduateCap} accent="violet" loading={loading} />
            <StatCard label="PESERTA UJIAN" value={status.peserta} icon={HiUserGroup} accent="amber" loading={loading} />
          </>
        )}
        {(userData.role !== 'SUPERADMIN' || localStorage.getItem('activeSekolahId')) && (
          <>
            <StatCard label="SOAL" value={status.soal} icon={MdLibraryBooks} accent="fuchsia" loading={loading} />
            <StatCard label="JADWAL" value={status.jadwal} icon={MdSchedule} accent="rose" loading={loading} />
          </>
        )}
        {(userData.role === 'OPERATOR' || (userData.role === 'SUPERADMIN' && localStorage.getItem('activeSekolahId'))) && (
          <StatCard
            label="STORAGE"
            value={(
              (() => {
                const used = splitBytes(formatBytes(status.storageUsedBytes));
                const maxRaw = Number(status.maxStorageBytes) > 0 ? formatBytes(status.maxStorageBytes) : '∞';
                const max = splitBytes(maxRaw);
                return (
                  <div className="flex flex-col gap-0.5 tabular-nums text-slate-800 sm:flex-row sm:items-baseline sm:gap-2">
                    <span className="inline-flex items-baseline gap-1">
                      <span className="text-lg font-bold leading-none sm:text-xl">{used.num}</span>
                      {used.unit && <span className="text-[10px] font-semibold text-slate-500 sm:text-xs">{used.unit}</span>}
                    </span>
                    <span className="hidden text-slate-300 sm:inline">/</span>
                    <span className="inline-flex items-baseline gap-1">
                      <span className="text-slate-300 sm:hidden">/</span>
                      <span className="text-base font-bold leading-none sm:text-lg">{max.num}</span>
                      {max.unit && <span className="text-[10px] font-semibold text-slate-500 sm:text-xs">{max.unit}</span>}
                    </span>
                  </div>
                );
              })()
            )}
            icon={MdSchedule}
            accent="sky"
            loading={loading}
          />
        )}
        </div>
      </div>
    </Auth>
  )
}
