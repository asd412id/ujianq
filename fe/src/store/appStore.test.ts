import { initialAppState, resetAppStore, useAppStore } from './appStore';

describe('appStore', () => {
  beforeEach(() => {
    resetAppStore();
  });

  it('mendukung update nilai langsung dan functional updater', () => {
    useAppStore.getState().setJawaban({ '1': { sent: false } });
    expect(useAppStore.getState().jawaban).toEqual({ '1': { sent: false } });

    useAppStore.getState().setJawaban((prev: any) => ({ ...prev, '2': { sent: false } }));
    expect(useAppStore.getState().jawaban).toEqual({ '1': { sent: false }, '2': { sent: false } });

    useAppStore.getState().setServerTimeOffset(1500);
    expect(useAppStore.getState().serverTimeOffset).toBe(1500);
  });

  it('resetAppStore mengembalikan seluruh nilai awal', () => {
    useAppStore.getState().setUserData({ id: 'u1' });
    useAppStore.getState().setExpandSidebar(false);
    useAppStore.getState().setNomorSoal(3);

    resetAppStore();

    const state = useAppStore.getState();
    expect(state.userData).toBeNull();
    expect(state.expandSidebar).toBe(true);
    expect(state.nomorSoal).toBe(0);
    expect(state.jawaban).toEqual({});
    expect(typeof state.setUserData).toBe('function');
  });

  it('resetAppStore membuat objek jawaban baru dan membersihkan state ujian', () => {
    useAppStore.getState().setUserData({ id: 'u1' });
    useAppStore.getState().setDataUjian({ id: 'exam-1' });
    useAppStore.getState().setJawaban({ '1': { sent: false } });
    useAppStore.getState().setNomorSoal(2);
    useAppStore.getState().setStopUjian(true);
    useAppStore.getState().setServerTimeOffset(500);

    resetAppStore();

    const first = useAppStore.getState();
    expect(first.userData).toBeNull();
    expect(first.dataUjian).toBeNull();
    expect(first.jawaban).toEqual({});
    expect(first.nomorSoal).toBe(0);
    expect(first.stopUjian).toBe(false);
    expect(first.serverTimeOffset).toBe(0);
    expect(first.jawaban).not.toBe(initialAppState.jawaban);

    const firstJawaban = first.jawaban;
    resetAppStore();
    expect(useAppStore.getState().jawaban).not.toBe(firstJawaban);
  });

  it('resetAppStore membersihkan timer monitoring yang masih aktif', () => {
    jest.useFakeTimers();
    try {
      const callback = jest.fn();
      useAppStore.getState().setMonitoringInterval(setTimeout(callback, 1000));
      resetAppStore();
      jest.advanceTimersByTime(1000);
      expect(callback).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
