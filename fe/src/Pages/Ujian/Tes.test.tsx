import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fireEvent, waitFor, within } from '@testing-library/react';
import axios from 'axios';
import Tes from './Tes';
import { resetAppStore, useAppStore } from '../../store/appStore';
import { render, screen } from '../../testUtils';
import {
  clearExamCache,
  clearPendingFinish,
  getStorageEstimate,
  initOfflineStorage,
  loadExamSnapshot,
  loadJawaban,
  loadPendingFinish,
  loadProgress,
  saveExamSnapshot,
  saveJawaban,
  savePendingFinish,
  saveProgress
} from '../../utils/offlineStorage';

jest.mock('axios');
jest.mock('../../utils/offlineStorage', () => ({
  saveJawaban: jest.fn(() => Promise.resolve()),
  loadJawaban: jest.fn(() => Promise.resolve(null)),
  saveProgress: jest.fn(() => Promise.resolve()),
  loadProgress: jest.fn(() => Promise.resolve(null)),
  saveExamSnapshot: jest.fn(() => Promise.resolve()),
  loadExamSnapshot: jest.fn(() => Promise.resolve(null)),
  clearExamCache: jest.fn(() => Promise.resolve()),
  initOfflineStorage: jest.fn(() => Promise.resolve()),
  getStorageEstimate: jest.fn(() => Promise.resolve({ usage: 0, quota: 0, pct: 0 })),
  savePendingFinish: jest.fn(() => Promise.resolve()),
  loadPendingFinish: jest.fn(() => Promise.resolve(null)),
  clearPendingFinish: jest.fn(() => Promise.resolve())
}));

const mockedAxios = axios as jest.Mocked<typeof axios>;
const mockedSaveJawaban = saveJawaban as jest.Mock;

describe('Tes offline answer persistence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAppStore();
    useAppStore.setState({ userData: { id: 'user-1', name: 'Peserta Uji', username: 'peserta.1', role: 'PESERTA', isPeserta: true } });
    (saveJawaban as jest.Mock).mockImplementation(() => Promise.resolve());
    (loadJawaban as jest.Mock).mockImplementation(() => Promise.resolve(null));
    (saveProgress as jest.Mock).mockImplementation(() => Promise.resolve());
    (loadProgress as jest.Mock).mockImplementation(() => Promise.resolve(null));
    (saveExamSnapshot as jest.Mock).mockImplementation(() => Promise.resolve());
    (loadExamSnapshot as jest.Mock).mockImplementation(() => Promise.resolve(null));
    (clearExamCache as jest.Mock).mockImplementation(() => Promise.resolve());
    (initOfflineStorage as jest.Mock).mockImplementation(() => Promise.resolve());
    (getStorageEstimate as jest.Mock).mockImplementation(() => Promise.resolve({ usage: 0, quota: 0, pct: 0 }));
    (savePendingFinish as jest.Mock).mockImplementation(() => Promise.resolve());
    (loadPendingFinish as jest.Mock).mockImplementation(() => Promise.resolve(null));
    (clearPendingFinish as jest.Mock).mockImplementation(() => Promise.resolve());
  });

  it('menyimpan jawaban non-JD ke penyimpanan offline', async () => {
    const now = Date.now();
    const exam = {
      id: 'exam-1',
      start: new Date(now - 60000).toISOString(),
      current_number: 0,
      total_bobot: 10,
      partial_scoring: true,
      jadwal: { name: 'Ujian Uji', duration: 60, strict_page: false, show_score: false },
      peserta_tests: [
        {
          id: 101,
          type: 'PG',
          num: 0,
          text: '<p>Soal pertama</p>',
          options: [{ key: 'A', text: 'Opsi A' }, { key: 'B', text: 'Opsi B' }],
          labels: null,
          relations: null,
          jawaban: null
        }
      ],
      server_time: now
    };
    mockedAxios.get.mockImplementation(((url: string) => {
      if (url === '/ujian') return Promise.resolve({ data: exam });
      return Promise.resolve({ data: null });
    }) as any);

    render(
      <MemoryRouter initialEntries={['/ujian/tes']}>
        <Routes>
          <Route path='/ujian/tes' element={<Tes />} />
          <Route path='/ujian' element={<div>halaman ujian</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('Soal pertama')).toBeInTheDocument();

    const radios = screen.getAllByRole('radio');
    fireEvent.click(radios[0]);

    await waitFor(() => {
      expect(mockedSaveJawaban).toHaveBeenCalledWith('exam-1', expect.objectContaining({
        '101': expect.objectContaining({ type: 'PG', sent: false })
      }));
    });
  });

  it('membersihkan state ujian global setelah ujian selesai', async () => {
    const now = Date.now();
    const exam = {
      id: 'exam-1',
      start: new Date(now - 60000).toISOString(),
      current_number: 0,
      total_bobot: 10,
      partial_scoring: true,
      jadwal: { name: 'Ujian Uji', duration: 60, strict_page: false, show_score: false },
      peserta_tests: [
        {
          id: 101,
          type: 'PG',
          num: 0,
          text: '<p>Soal pertama</p>',
          options: [{ key: 'A', text: 'Opsi A' }, { key: 'B', text: 'Opsi B' }],
          labels: null,
          relations: null,
          jawaban: { corrects: { A: true } }
        }
      ],
      server_time: now
    };
    mockedAxios.get.mockImplementation(((url: string) => {
      if (url === '/ujian') return Promise.resolve({ data: exam });
      return Promise.resolve({ data: null });
    }) as any);
    (axios.patch as jest.Mock).mockResolvedValue({ data: {} });

    render(
      <MemoryRouter initialEntries={['/ujian/tes']}>
        <Routes>
          <Route path='/ujian/tes' element={<Tes />} />
          <Route path='/ujian' element={<div>halaman ujian</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText('Soal pertama')).toBeInTheDocument();

    const main = document.getElementById('app-scroll-container') as HTMLElement;
    fireEvent.click(within(main).getByRole('button', { name: /Selesai Ujian/i }));
    const confirmButton = await screen.findByRole('button', { name: 'Ya, Selesai' });
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(axios.patch).toHaveBeenCalledWith('/ujian/exam-1');
      expect(useAppStore.getState().dataUjian).toBeNull();
      expect(useAppStore.getState().jawaban).toEqual({});
      expect(useAppStore.getState().nomorSoal).toBe(0);
    });
    expect(await screen.findByText('halaman ujian')).toBeInTheDocument();
  });
});
