import React from 'react';
import { Inbox } from 'lucide-react';
import { Button } from './ui/button';
import { cn } from '../lib/utils';

export default function EmptyState({
  title = 'Data tidak tersedia',
  description = 'Belum ada data untuk ditampilkan.',
  icon: Icon = Inbox,
  action = null,
  compact = false,
  className = ''
}: any) {
  const actionProps = action && typeof action === 'object' && 'label' in action ? action.props : null;

  return (
    <div className={className}>
      <div
        className={cn(
          'flex w-full flex-col items-center rounded-xl border border-dashed border-border bg-muted/30 text-center',
          compact ? 'gap-2 px-4 py-6' : 'gap-3 px-6 py-10'
        )}
      >
        <div
          className={cn(
            'flex items-center justify-center rounded-xl bg-card text-muted-foreground ring-1 ring-border',
            compact ? 'h-10 w-10' : 'h-12 w-12'
          )}
        >
          <Icon className={compact ? 'h-5 w-5' : 'h-6 w-6'} />
        </div>
        <div className={cn('font-semibold text-foreground', compact ? 'text-sm' : 'text-base')}>{title}</div>
        <div className={cn('max-w-md text-muted-foreground', compact ? 'text-xs' : 'text-sm')}>{description}</div>
        {action && (
          <div className='mt-1'>
            {actionProps ? (
              <Button size={compact ? 'sm' : 'default'} {...actionProps}>
                {action.label}
              </Button>
            ) : (
              action
            )}
          </div>
        )}
      </div>
    </div>
  );
}
