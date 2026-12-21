import React, { useMemo, useState } from 'react';
import { TextInput } from 'flowbite-react';
import { HiEye, HiEyeOff } from 'react-icons/hi';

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
  const Icon = show ? HiEyeOff : HiEye;
  const SpacerRightIcon = useMemo(() => () => null, []);

  return (
    <div className='relative'>
      <TextInput
        {...props}
        id={id}
        name={name}
        value={value}
        onChange={onChange}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
        sizing={sizing}
        autoComplete={autoComplete}
        type={show ? 'text' : 'password'}
        rightIcon={SpacerRightIcon}
        className={className}
      />
      <button
        type='button'
        onClick={() => setShow((s) => !s)}
        disabled={disabled}
        aria-label={show ? 'Sembunyikan password' : 'Tampilkan password'}
        className='absolute inset-y-0 right-0 flex items-center pr-3 text-slate-500 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-60'
      >
        <Icon className='h-5 w-5' />
      </button>
    </div>
  );
}
