import axios from 'axios';
import { clearSession } from './session';
import { resetAppStore, useAppStore } from '../store/appStore';

describe('clearSession', () => {
  beforeEach(() => {
    resetAppStore();
    localStorage.clear();
    axios.defaults.headers.common['X-Sekolah-Id'] = 'sekolah-1';
    axios.defaults.headers.common['x-sekolah-id'] = 'sekolah-1';
  });

  afterEach(() => {
    delete axios.defaults.headers.common['X-Sekolah-Id'];
    delete axios.defaults.headers.common['x-sekolah-id'];
    localStorage.clear();
  });

  it('menghapus penyimpanan sesi, header sekolah, dan seluruh state global', () => {
    localStorage.setItem('userData', JSON.stringify({ id: 'u1' }));
    localStorage.setItem('activeSekolahId', 'sekolah-1');
    localStorage.setItem('activeSekolahName', 'Sekolah Uji');
    useAppStore.getState().setUserData({ id: 'u1' });
    useAppStore.getState().setDataUjian({ id: 'exam-1' });
    useAppStore.getState().setJawaban({ '1': { sent: false } });
    useAppStore.getState().setNomorSoal(2);

    clearSession();

    expect(localStorage.getItem('userData')).toBeNull();
    expect(localStorage.getItem('activeSekolahId')).toBeNull();
    expect(localStorage.getItem('activeSekolahName')).toBeNull();
    expect(axios.defaults.headers.common['X-Sekolah-Id']).toBeUndefined();
    expect(axios.defaults.headers.common['x-sekolah-id']).toBeUndefined();

    const state = useAppStore.getState();
    expect(state.userData).toBeNull();
    expect(state.dataUjian).toBeNull();
    expect(state.jawaban).toEqual({});
    expect(state.nomorSoal).toBe(0);
    expect(typeof state.setUserData).toBe('function');
  });
});
