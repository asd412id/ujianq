import React from 'react';
import { cn } from '../lib/utils';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from './ui/table';

export type DataTableColumn<T> = {
  key: string;
  header: React.ReactNode;
  cell: (row: T, index: number) => React.ReactNode;
  headClassName?: string;
  cellClassName?: string;
  /** Label shown on the mobile card. Defaults to `header` when it is a string. */
  cardLabel?: React.ReactNode;
  /** Show the value as the mobile card heading instead of a labelled field. */
  cardTitle?: boolean;
  /** Show the value as a small badge in the mobile card heading row. */
  cardIndex?: boolean;
  /** Stack the label above the value on the mobile card (for long content). */
  cardBlock?: boolean;
  /** Render the value in the mobile card footer (actions). */
  cardAction?: boolean;
  /** Hide the column on the mobile card. */
  cardHidden?: boolean;
};

export type DataTableProps<T> = {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey?: (row: T, index: number) => React.Key;
  rowClassName?: (row: T, index: number) => string | undefined;
  className?: string;
  tableClassName?: string;
  cardListClassName?: string;
  cardClassName?: string;
  /** Extra row(s) rendered in the desktop table footer. */
  footer?: React.ReactNode;
  /** Extra content rendered below the mobile card list. */
  mobileFooter?: React.ReactNode;
};

function cardLabelOf<T>(column: DataTableColumn<T>): React.ReactNode {
  if (column.cardLabel !== undefined) return column.cardLabel;
  return typeof column.header === 'string' ? column.header : null;
}

/**
 * Tabel data yang responsif: `<table>` pada desktop (>= 768px) dan daftar card
 * berlabel pada mobile (< 768px). Definisi kolom dipakai bersama sehingga
 * desktop dan mobile tidak pernah menampilkan data yang berbeda.
 */
export default function DataTable<T = any>({
  columns,
  rows,
  rowKey,
  rowClassName,
  className,
  tableClassName,
  cardListClassName,
  cardClassName,
  footer,
  mobileFooter,
}: DataTableProps<T>) {
  const titleColumns = columns.filter((column) => column.cardTitle);
  const indexColumns = columns.filter((column) => column.cardIndex);
  const fieldColumns = columns.filter(
    (column) => !column.cardTitle && !column.cardIndex && !column.cardAction && !column.cardHidden
  );
  const actionColumns = columns.filter((column) => column.cardAction && !column.cardHidden);

  return (
    <div className={className}>
      <div className='hidden md:block'>
        <Table className={tableClassName}>
          <TableHeader>
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column.key} className={column.headClassName}>
                  {column.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => (
              <TableRow key={rowKey ? rowKey(row, index) : index} className={rowClassName?.(row, index)}>
                {columns.map((column) => (
                  <TableCell key={column.key} className={column.cellClassName}>
                    {column.cell(row, index)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
          {footer && <TableFooter>{footer}</TableFooter>}
        </Table>
      </div>

      <div className={cn('flex flex-col divide-y divide-border/70 md:hidden', cardListClassName)}>
        {rows.map((row, index) => {
          const hasHeading = titleColumns.length > 0 || indexColumns.length > 0;
          return (
            <article
              key={rowKey ? rowKey(row, index) : index}
              className={cn('flex flex-col gap-3 p-4', cardClassName, rowClassName?.(row, index))}
            >
              {hasHeading && (
                <div className='flex items-start justify-between gap-3'>
                  <div className='min-w-0 flex-1 break-words text-sm font-semibold leading-snug text-foreground'>
                    {titleColumns.map((column) => (
                      <React.Fragment key={column.key}>{column.cell(row, index)}</React.Fragment>
                    ))}
                  </div>
                  {indexColumns.map((column) => (
                    <span
                      key={column.key}
                      className='shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground'
                    >
                      {column.cell(row, index)}
                    </span>
                  ))}
                </div>
              )}

              {fieldColumns.length > 0 && (
                <dl className='flex flex-col gap-2'>
                  {fieldColumns.map((column) => {
                    const label = cardLabelOf(column);
                    return (
                      <div
                        key={column.key}
                        className={cn(
                          column.cardBlock ? 'flex flex-col gap-1' : 'flex items-start justify-between gap-3'
                        )}
                      >
                        {label !== null && (
                          <dt className='shrink-0 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground'>
                            {label}
                          </dt>
                        )}
                        <dd
                          className={cn(
                            'min-w-0 text-sm text-foreground',
                            column.cardBlock ? 'w-full break-words' : 'flex flex-1 justify-end text-right break-words'
                          )}
                        >
                          {column.cell(row, index)}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              )}

              {actionColumns.length > 0 && (
                <div className='flex flex-wrap items-center justify-end gap-1 border-t border-border/70 pt-3'>
                  {actionColumns.map((column) => (
                    <React.Fragment key={column.key}>{column.cell(row, index)}</React.Fragment>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {mobileFooter && <div className='md:hidden'>{mobileFooter}</div>}
    </div>
  );
}
