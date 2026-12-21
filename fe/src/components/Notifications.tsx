import { Toast } from 'flowbite-react'
import React, { useEffect, useState } from 'react'
import { HiCheck, HiInformationCircle, HiX } from 'react-icons/hi'

export default function Notifications({ message = '', type = 'success', duration = 4000 }: any) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    setVisible(true);
    if (duration > 0) {
      const timer = setTimeout(() => setVisible(false), duration);
      return () => clearTimeout(timer);
    }
  }, [message, type, duration]);

  if (!visible || !message) return null;

  const configs = {
    warning: { bg: 'bg-amber-100 dark:bg-amber-800', text: 'text-amber-500 dark:text-amber-200', Icon: HiCheck },
    error: { bg: 'bg-red-100 dark:bg-red-800', text: 'text-red-500 dark:text-red-200', Icon: HiInformationCircle },
    success: { bg: 'bg-green-100 dark:bg-green-800', text: 'text-green-500 dark:text-green-200', Icon: HiInformationCircle }
  };
  const cfg = configs[type] || configs.success;

  return (
    <Toast className='fixed top-5 right-5 z-[9999]'>
      <div className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${cfg.bg} ${cfg.text}`}>
        <cfg.Icon className="h-5 w-5" />
      </div>
      <div className="ml-3 text-sm font-normal">{message}</div>
      <button
        type="button"
        className="ml-auto -mx-1.5 -my-1.5 rounded-lg p-1.5 inline-flex h-8 w-8 text-gray-400 hover:text-gray-900 focus:ring-2 focus:ring-gray-300"
        onClick={() => setVisible(false)}
        aria-label="Tutup"
      >
        <HiX className="w-5 h-5" />
      </button>
    </Toast>
  )
}
