import axios from 'axios';
import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, CalendarDays, GraduationCap, HardDrive, Library, Users } from 'lucide-react';
import Auth from '../layouts/Auth';
import { useAppStore } from '../store/appStore';
import { formatBytes, splitBytes } from '../utils/Helpers';
import { Card } from '../components/ui/card';
import { Skeleton } from '../components/ui/skeleton';
import { apiErrorMessage } from '../lib/apiError';

function StatCard({ label, value, icon: Icon, loading: cardLoading = false }: any) {
  return (
    <Card className='p-5'>
      <div className='flex items-start gap-4'>
        <div className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary'>
          <Icon className='h-5 w-5' />
        </div>
        <div className='min-w-0 flex-1'>
          <p className='text-[11px] font-bold uppercase tracking-wider text-muted-foreground'>{label}</p>
          {cardLoading ? (
            <Skeleton className='mt-2 h-7 w-20' />
          ) : (
            <div className='mt-1 break-words text-2xl font-bold leading-tight tracking-tight text-foreground'>{value}</div>
          )}
        </div>
      </div>
    </Card>
  );
}

export default function Dashboard() {
  const userData = useAppStore((state) => state.userData);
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
      setStatus(res.data);
    } catch (error) {
      setError(apiErrorMessage(error, 'Tidak dapat memuat status'));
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

  const activeSekolahId = localStorage.getItem('activeSekolahId');
  const scoped = userData.role === 'OPERATOR' || (userData.role === 'SUPERADMIN' && Boolean(activeSekolahId));
  const isPenilai = userData.role === 'PENILAI';

  const used = splitBytes(formatBytes(status.storageUsedBytes));
  const max = splitBytes(Number(status.maxStorageBytes) > 0 ? formatBytes(status.maxStorageBytes) : '∞');

  return (
    <Auth title='Beranda' error={error}>
      <div className='grid grid-flow-row gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'>
        {userData.role === 'SUPERADMIN' && !activeSekolahId && (
          <>
            <StatCard label='Sekolah' value={status.sekolahCount} icon={CalendarDays} loading={loading} />
            <StatCard label='Operator' value={status.operatorCount} icon={Users} loading={loading} />
            <StatCard label='Total Penyimpanan' value={formatBytes(status.totalStorageUsedBytes)} icon={HardDrive} loading={loading} />
          </>
        )}
        {scoped && (
          <>
            <StatCard label='Mata Pelajaran' value={status.mapel} icon={BookOpen} loading={loading} />
            <StatCard label='Penilai' value={status.penilai} icon={GraduationCap} loading={loading} />
            <StatCard label='Peserta Ujian' value={status.peserta} icon={Users} loading={loading} />
            <StatCard label='Soal' value={status.soal} icon={Library} loading={loading} />
            <StatCard label='Jadwal' value={status.jadwal} icon={CalendarDays} loading={loading} />
            <StatCard
              label='Penyimpanan'
              value={
                <div className='flex flex-wrap items-baseline gap-x-2 tabular-nums'>
                  <span className='inline-flex items-baseline gap-1'>
                    <span className='text-xl font-bold leading-none'>{used.num}</span>
                    {used.unit && <span className='text-[11px] font-semibold text-muted-foreground'>{used.unit}</span>}
                  </span>
                  <span className='text-muted-foreground'>/</span>
                  <span className='inline-flex items-baseline gap-1'>
                    <span className='text-lg font-bold leading-none text-muted-foreground'>{max.num}</span>
                    {max.unit && <span className='text-[11px] font-semibold text-muted-foreground'>{max.unit}</span>}
                  </span>
                </div>
              }
              icon={HardDrive}
              loading={loading}
            />
          </>
        )}
        {isPenilai && (
          <>
            <StatCard label='Soal' value={status.soal} icon={Library} loading={loading} />
            <StatCard label='Jadwal' value={status.jadwal} icon={CalendarDays} loading={loading} />
          </>
        )}
      </div>
    </Auth>
  );
}
