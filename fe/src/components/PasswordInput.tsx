import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Input } from './ui/input';
import { cn } from '../lib/utils';

export default function PasswordInput({
  id,
  name,
  value,
  onChange,
  disabled,
  required,
  placeholder,
  sizing,
  autoComplete,
  className,
  ...props
}: any) {
  const [show, setShow] = useState(false);
  const Icon = show ? EyeOff : Eye;

  return (
    <div className='relative'>
      <Input
        {...props}
        id={id}
        name={name}
        value={value}
        onChange={onChange}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
        autoComplete={autoComplete}
        type={show ? 'text' : 'password'}
        className={cn('pr-10', className)}
      />
      <button
        type='button'
        onClick={() => setShow((s) => !s)}
        disabled={disabled}
        aria-label={show ? 'Sembunyikan password' : 'Tampilkan password'}
        className='absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60'
      >
        <Icon className='h-4 w-4' />
      </button>
    </div>
  );
}
