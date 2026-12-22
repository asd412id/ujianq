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
