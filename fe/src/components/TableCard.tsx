import React from 'react';
import { Spinner } from 'flowbite-react';
import EmptyState from './EmptyState';

export default function TableCard({
  children,
  loading = false,
  loadingText = 'Memuat data ...',
  empty = false,
  emptyTitle = 'Data tidak tersedia',
  emptyDescription = 'Belum ada data untuk ditampilkan.',
  emptyCompact = true,
  className = '',
  contentClassName = ''
}: any) {
  return (
    <div className={'relative w-full rounded-2xl border border-slate-200/70 bg-white/70 shadow-sm shadow-slate-900/5 backdrop-blur dark:border-gray-800 dark:bg-gray-900/70 ' + className}>
      <div className={'relative ' + contentClassName}>
        {loading && (
          <div className='absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-2xl bg-white/40 backdrop-blur-sm dark:bg-gray-900/40'>
            <Spinner />
            <span className='text-sm font-semibold text-slate-700 dark:text-slate-200'>{loadingText}</span>
          </div>
        )}

        {empty ? (
          <div className='p-4'>
            <EmptyState
              title={emptyTitle}
              description={emptyDescription}
              compact={emptyCompact}
            />
          </div>
        ) : (
          <div className='w-full overflow-x-auto [&_.shadow-md]:shadow-none [&_.shadow]:shadow-none [&_.sm\:rounded-lg]:rounded-none [&_.rounded-lg]:rounded-none'>
            <div className='min-w-[720px] sm:min-w-0'>
              {children}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
