import React from 'react';
import { fireEvent, waitFor } from '@testing-library/react';
import axios from 'axios';
import SearchSelect from './SearchSelect';
import { render, screen } from '../testUtils';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: any) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('SearchSelect remote search', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('mengabaikan hasil pencarian lama yang datang terlambat', async () => {
    const first = deferred<{ data: any }>();
    const second = deferred<{ data: any }>();
    mockedAxios.get
      .mockImplementationOnce(() => first.promise as any)
      .mockImplementationOnce(() => second.promise as any);

    render(<SearchSelect options={[]} url='/search/ruang' value={null} onChange={() => {}} />);

    fireEvent.click(screen.getByRole('button'));
    const input = await screen.findByRole('textbox');

    fireEvent.change(input, { target: { value: 'A' } });
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalledTimes(1), { timeout: 1500 });

    fireEvent.change(input, { target: { value: 'AB' } });
    await waitFor(() => expect(mockedAxios.get).toHaveBeenCalledTimes(2), { timeout: 1500 });

    second.resolve({ data: [{ id: '2', text: 'Hasil AB' }] });
    await screen.findByText('Hasil AB');

    first.resolve({ data: [{ id: '1', text: 'Hasil A' }] });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.getByText('Hasil AB')).toBeInTheDocument();
    expect(screen.queryByText('Hasil A')).toBeNull();
  });
});

describe('SearchSelect dropdown', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('merender dropdown di dalam dialog, bukan di body yang ter-scroll, lalu memulihkan overflow', async () => {
    render(
      <div role='dialog'>
        <div style={{ overflowY: 'auto' }}>
          <SearchSelect
            options={[{ id: '1', text: 'Opsi A' }, { id: '2', text: 'Opsi B' }]}
            value={null}
            onChange={() => {}}
          />
        </div>
      </div>
    );

    const dialog = screen.getByRole('dialog');
    fireEvent.click(screen.getByRole('button'));

    const listbox = await screen.findByRole('listbox');
    expect(listbox.closest('[role="dialog"]')).toBe(dialog);
    expect(dialog.style.overflow).toBe('visible');

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(dialog.style.overflow).toBe('');
  });

  it('memilih satu opsi lalu menutup dropdown', async () => {
    const onChange = jest.fn();
    render(
      <SearchSelect
        options={[{ id: '1', text: 'Opsi A' }, { id: '2', text: 'Opsi B' }]}
        value={null}
        onChange={onChange}
      />
    );

    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(await screen.findByText('Opsi B'));

    expect(onChange).toHaveBeenCalledWith({ id: '2', text: 'Opsi B' });
    expect(screen.getByRole('button')).toHaveTextContent('Opsi B');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('memfilter opsi lokal dan memilih satu-satunya hasil dengan Enter', async () => {
    const onChange = jest.fn();
    render(
      <SearchSelect
        options={[{ id: '1', text: 'Opsi A' }, { id: '2', text: 'Opsi B' }]}
        value={null}
        onChange={onChange}
      />
    );

    fireEvent.click(screen.getByRole('button'));
    const input = await screen.findByRole('textbox');

    fireEvent.change(input, { target: { value: 'B' } });
    expect(screen.queryByText('Opsi A')).toBeNull();
    expect(screen.getByText('Opsi B')).toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith({ id: '2', text: 'Opsi B' });
  });

  it('mode multiple memilih beberapa opsi tanpa menutup dropdown', async () => {
    const onChange = jest.fn();
    render(
      <SearchSelect
        multiple
        options={[{ id: '1', text: 'Opsi A' }, { id: '2', text: 'Opsi B' }]}
        value={[]}
        onChange={onChange}
      />
    );

    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(await screen.findByText('Opsi A'));
    expect(onChange).toHaveBeenLastCalledWith([{ id: '1', text: 'Opsi A' }]);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Opsi B'));
    expect(onChange).toHaveBeenLastCalledWith([
      { id: '1', text: 'Opsi A' },
      { id: '2', text: 'Opsi B' },
    ]);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('menutup dropdown saat klik di luar tanpa menutup dialog', async () => {
    const onChange = jest.fn();
    render(
      <div role='dialog'>
        <SearchSelect
          options={[{ id: '1', text: 'Opsi A' }]}
          value={null}
          onChange={onChange}
        />
        <button type='button'>Tombol lain</button>
      </div>
    );

    fireEvent.click(screen.getByRole('button', { name: /Pilih data|Opsi A/ }));
    await screen.findByRole('listbox');

    fireEvent.click(screen.getByRole('button', { name: 'Tombol lain' }));

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
  });
});
