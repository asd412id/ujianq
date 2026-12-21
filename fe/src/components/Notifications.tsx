import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cn } from '../lib/utils';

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
    warning: { className: 'border-warning/30 text-warning', Icon: AlertTriangle },
    error: { className: 'border-destructive/30 text-destructive', Icon: AlertTriangle },
    success: { className: 'border-success/30 text-success', Icon: CheckCircle2 },
    info: { className: 'border-primary/30 text-primary', Icon: Info },
  };
  const cfg = configs[type] || configs.success;

  return (
    <div
      role='status'
      className={cn(
        'fixed right-4 top-4 z-[9999] flex w-[min(22rem,calc(100vw-2rem))] items-start gap-3 rounded-xl border bg-card px-4 py-3 shadow-card duration-200 animate-in slide-in-from-top-2 fade-in-0',
        cfg.className
      )}
    >
      <cfg.Icon className='mt-0.5 h-4 w-4 shrink-0' />
      <div className='flex-1 text-[13px] font-medium leading-relaxed text-foreground'>{message}</div>
      <button
        type='button'
        className='-mr-1 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
        onClick={() => setVisible(false)}
        aria-label='Tutup'
      >
        <X className='h-4 w-4' />
      </button>
    </div>
  );
}
