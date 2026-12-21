import React from 'react';
import { cn } from '../lib/utils';

export default function PageToolbar({ left = null, right = null, className = '' }: any) {
  return (
    <div className={cn('flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between', className)}>
      <div className='flex flex-wrap items-center gap-2'>{left}</div>
      <div className='flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end'>{right}</div>
    </div>
  );
}
