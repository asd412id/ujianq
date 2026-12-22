import React from 'react';
import { within } from '@testing-library/react';
import DataTable, { DataTableColumn } from './DataTable';
import { render, screen } from '../testUtils';

type Row = {
  id: string;
  no: string;
  name: string;
  email: string;
  secret: string;
};

const rows: Row[] = [
  { id: 'a', no: '1.', name: 'Budi Santoso', email: 'budi@example.com', secret: 'rahasia-a' },
  { id: 'b', no: '2.', name: 'Siti Aminah', email: 'siti@example.com', secret: 'rahasia-b' },
];

const columns: DataTableColumn<Row>[] = [
  { key: 'no', header: 'No.', cell: (row) => row.no, cardIndex: true },
  { key: 'name', header: 'Nama', cell: (row) => row.name, cardTitle: true, cellClassName: 'font-medium' },
  { key: 'email', header: 'Email', cell: (row) => row.email },
  { key: 'secret', header: 'Rahasia', cell: (row) => row.secret, cardHidden: true },
  {
    key: 'actions',
    header: <span className='sr-only'>Aksi</span>,
    cell: (row) => <button type='button'>Edit {row.name}</button>,
    cardAction: true,
  },
];

describe('DataTable', () => {
  it('merender table desktop dengan header, sel, dan aksi yang sama', () => {
    const { container } = render(
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        rowClassName={(row) => (row.id === 'a' ? 'row-highlight' : undefined)}
      />
    );

    const table = container.querySelector('table') as HTMLTableElement;
    expect(table).not.toBeNull();
    expect(within(table).getByRole('columnheader', { name: 'Nama' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Rahasia' })).toBeInTheDocument();
    expect(within(table).getByText('Budi Santoso')).toBeInTheDocument();
    expect(within(table).getByText('rahasia-b')).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Edit Budi Santoso' })).toBeInTheDocument();

    const tableRows = within(table).getAllByRole('row');
    expect(tableRows).toHaveLength(3); // header + 2 data
    expect(tableRows[1]).toHaveClass('row-highlight');
    expect(tableRows[2]).not.toHaveClass('row-highlight');
  });

  it('merender card mobile berlabel tanpa kolom tersembunyi dan aksi di footer', () => {
    const { container } = render(
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        rowClassName={(row) => (row.id === 'b' ? 'row-highlight' : undefined)}
      />
    );

    const cards = Array.from(container.querySelectorAll('article'));
    expect(cards).toHaveLength(2);

    const first = cards[0];
    expect(within(first).getByText('1.')).toBeInTheDocument();
    expect(within(first).getByText('Budi Santoso')).toBeInTheDocument();
    expect(within(first).getByText('Email')).toBeInTheDocument();
    expect(within(first).getByText('budi@example.com')).toBeInTheDocument();
    expect(within(first).queryByText('Rahasia')).not.toBeInTheDocument();
    expect(within(first).queryByText('rahasia-a')).not.toBeInTheDocument();
    expect(within(first).getByRole('button', { name: 'Edit Budi Santoso' })).toBeInTheDocument();
    expect(first).not.toHaveClass('row-highlight');

    expect(cards[1]).toHaveClass('row-highlight');
    expect(within(cards[1]).getByText('Siti Aminah')).toBeInTheDocument();
  });

  it('menumpuk label di atas nilai untuk kolom cardBlock', () => {
    const blockColumns: DataTableColumn<Row>[] = [
      { key: 'name', header: 'Nama', cell: (row) => row.name, cardTitle: true },
      { key: 'secret', header: 'Rahasia', cell: (row) => row.secret, cardBlock: true },
    ];
    const { container } = render(<DataTable columns={blockColumns} rows={[rows[0]]} rowKey={(row) => row.id} />);

    const card = container.querySelector('article') as HTMLElement;
    const label = within(card).getByText('Rahasia');
    const field = label.parentElement as HTMLElement;
    expect(field).toHaveClass('flex-col');
    expect(within(field).getByText('rahasia-a')).toBeInTheDocument();
  });

  it('tanpa kolom judul/indeks, semua kolom non-aksi tetap tampil sebagai field berlabel', () => {
    const plainColumns: DataTableColumn<Row>[] = [
      { key: 'name', header: 'Nama', cell: (row) => row.name },
      { key: 'email', header: 'Email', cell: (row) => row.email },
    ];
    const { container } = render(<DataTable columns={plainColumns} rows={[rows[0]]} rowKey={(row) => row.id} />);

    const card = container.querySelector('article') as HTMLElement;
    expect(within(card).getByText('Nama')).toBeInTheDocument();
    expect(within(card).getByText('Budi Santoso')).toBeInTheDocument();
    expect(within(card).getByText('Email')).toBeInTheDocument();
    expect(within(card).getByText('budi@example.com')).toBeInTheDocument();
  });

  it('memakai cardLabel khusus bila diberikan', () => {
    const customColumns: DataTableColumn<Row>[] = [
      { key: 'name', header: 'Nama', cell: (row) => row.name, cardTitle: true },
      { key: 'email', header: 'Email', cardLabel: 'Surel', cell: (row) => row.email },
    ];
    const { container } = render(<DataTable columns={customColumns} rows={[rows[0]]} rowKey={(row) => row.id} />);

    const card = container.querySelector('article') as HTMLElement;
    expect(within(card).getByText('Surel')).toBeInTheDocument();
    expect(within(card).queryByText('Email')).not.toBeInTheDocument();
  });
});
