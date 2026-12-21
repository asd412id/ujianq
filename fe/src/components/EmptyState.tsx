import React from 'react';
import { Button } from 'flowbite-react';
import { HiOutlineInbox } from 'react-icons/hi';

export default function EmptyState({
  title = 'Data tidak tersedia',
  description = 'Belum ada data untuk ditampilkan.',
  icon: Icon = HiOutlineInbox,
  action = null,
  compact = false,
  className = ''
}: any) {
  return (
    <div className={className}>
      <div className={'w-full rounded-2xl border border-slate-200/70 bg-white/70 shadow-sm shadow-slate-900/5 backdrop-blur ' + (compact ? 'p-4' : 'p-6')}>
        <div className={'mx-auto flex max-w-md flex-col items-center text-center ' + (compact ? 'gap-2' : 'gap-3')}>
          <div className={'flex items-center justify-center rounded-2xl bg-slate-100 text-slate-500 ring-1 ring-slate-200 ' + (compact ? 'h-10 w-10' : 'h-12 w-12')}>
            <Icon className={compact ? 'h-5 w-5' : 'h-6 w-6'} />
          </div>
          <div className='text-base font-semibold text-slate-800'>{title}</div>
          <div className={'text-slate-600 ' + (compact ? 'text-xs' : 'text-sm')}>
            {description}
          </div>
          {action && (
            <div className='mt-1'>
              <Button size={compact ? 'xs' : 'sm'} {...action.props}>
                {action.label}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
