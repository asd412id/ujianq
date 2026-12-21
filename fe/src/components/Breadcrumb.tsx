import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function Breadcrumb({ items }: any) {
  if (!items || items.length === 0) return null;

  return (
    <nav aria-label='Breadcrumb' className='mb-1.5 flex items-center gap-1 text-[13px]'>
      {items[0].to && (
        <Link
          to={items[0].to}
          className='mr-0.5 flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
          aria-label='Kembali'
        >
          <ChevronLeft className='h-4 w-4' />
        </Link>
      )}
      {items.map((item, i) => (
        <React.Fragment key={i}>
          {i > 0 && <ChevronRight className='h-3.5 w-3.5 flex-shrink-0 text-muted-foreground' />}
          {item.to ? (
            <Link to={item.to} className='truncate text-muted-foreground transition-colors hover:text-primary'>
              {item.label}
            </Link>
          ) : (
            <span className='truncate font-medium text-foreground'>{item.label}</span>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
}
