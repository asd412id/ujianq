import React from 'react';
import { cn } from '../lib/utils';

export default function FormField({
  label,
  htmlFor,
  hint,
  error,
  required = false,
  className = '',
  children,
}: any) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label ? (
        <label htmlFor={htmlFor} className='text-[13px] font-medium leading-none text-foreground'>
          {label}
          {required ? <span className='ml-0.5 text-destructive'>*</span> : null}
        </label>
      ) : null}
      {children}
      {hint && !error ? <p className='text-xs leading-relaxed text-muted-foreground'>{hint}</p> : null}
      {error ? <p className='text-xs font-medium leading-relaxed text-destructive'>{error}</p> : null}
    </div>
  );
}
