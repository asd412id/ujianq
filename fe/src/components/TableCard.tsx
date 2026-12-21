import React from 'react';
import { Loader2 } from 'lucide-react';
import EmptyState from './EmptyState';
import { cn } from '../lib/utils';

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
    <div className={cn('relative w-full overflow-hidden rounded-xl border border-border bg-card shadow-card', className)}>
      <div className={cn('relative', contentClassName)}>
        {loading && (
          <div className='absolute inset-0 z-10 flex items-center justify-center gap-2 bg-card/70 backdrop-blur-sm'>
            <Loader2 className='h-4 w-4 animate-spin text-primary' />
            <span className='text-sm font-medium text-muted-foreground'>{loadingText}</span>
          </div>
        )}

        {empty ? (
          <div className='p-4'>
            <EmptyState title={emptyTitle} description={emptyDescription} compact={emptyCompact} />
          </div>
        ) : (
          <div className='w-full overflow-x-auto [&_.shadow-md]:shadow-none [&_.shadow]:shadow-none [&_.sm\:rounded-lg]:rounded-none [&_.rounded-lg]:rounded-none'>
            {children}
          </div>
        )}
      </div>
    </div>
  );
}
