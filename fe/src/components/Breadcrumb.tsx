import React from 'react';
import { Link } from 'react-router-dom';
import { HiChevronLeft, HiChevronRight } from 'react-icons/hi';

export default function Breadcrumb({ items }: any) {
  if (!items || items.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className="-mt-1 mb-1 flex items-center gap-1 text-sm">
      {items[0].to && (
        <Link
          to={items[0].to}
          className="mr-0.5 flex items-center justify-center rounded-md p-0.5 text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-blue-600"
          aria-label="Kembali"
        >
          <HiChevronLeft className="h-4 w-4" />
        </Link>
      )}
      {items.map((item, i) => (
        <React.Fragment key={i}>
          {i > 0 && <HiChevronRight className="h-3.5 w-3.5 flex-shrink-0 text-slate-300" />}
          {item.to ? (
            <Link
              to={item.to}
              className="truncate text-slate-400 transition-colors hover:text-blue-600 hover:underline"
            >
              {item.label}
            </Link>
          ) : (
            <span className="truncate font-medium text-slate-500">{item.label}</span>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
}
