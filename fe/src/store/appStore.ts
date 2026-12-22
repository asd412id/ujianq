import { create } from 'zustand';

type Updater<T> = T | ((prev: T) => T);

function resolveUpdater<T>(value: Updater<T>, prev: T): T {
  return typeof value === 'function' ? (value as (prev: T) => T)(prev) : value;
}

export type AppStateData = {
  userData: any;
  dataUjian: any;
  jawaban: any;
  nomorSoal: number;
  stopUjian: boolean;
  serverTimeOffset: number;
  monitoringInterval: any;
  expandSidebar: boolean;
  lineId: any;
  lineInterval: any;
};

export type AppState = AppStateData & {
  setUserData: (value: Updater<any>) => void;
  setDataUjian: (value: Updater<any>) => void;
  setJawaban: (value: Updater<any>) => void;
  setNomorSoal: (value: Updater<number>) => void;
  setStopUjian: (value: Updater<boolean>) => void;
  setServerTimeOffset: (value: Updater<number>) => void;
  setMonitoringInterval: (value: Updater<any>) => void;
  setExpandSidebar: (value: Updater<boolean>) => void;
  setLineId: (value: Updater<any>) => void;
  setLineInterval: (value: Updater<any>) => void;
};

export function createInitialAppState(): AppStateData {
  return {
    userData: null,
    dataUjian: null,
    jawaban: {},
    nomorSoal: 0,
    stopUjian: false,
    serverTimeOffset: 0,
    monitoringInterval: null,
    expandSidebar: true,
    lineId: null,
    lineInterval: null,
  };
}

export const initialAppState: AppStateData = createInitialAppState();

export const useAppStore = create<AppState>()((set) => ({
  ...createInitialAppState(),
  setUserData: (value) => set((state) => ({ userData: resolveUpdater(value, state.userData) })),
  setDataUjian: (value) => set((state) => ({ dataUjian: resolveUpdater(value, state.dataUjian) })),
  setJawaban: (value) => set((state) => ({ jawaban: resolveUpdater(value, state.jawaban) })),
  setNomorSoal: (value) => set((state) => ({ nomorSoal: resolveUpdater(value, state.nomorSoal) })),
  setStopUjian: (value) => set((state) => ({ stopUjian: resolveUpdater(value, state.stopUjian) })),
  setServerTimeOffset: (value) => set((state) => ({ serverTimeOffset: resolveUpdater(value, state.serverTimeOffset) })),
  setMonitoringInterval: (value) => set((state) => ({ monitoringInterval: resolveUpdater(value, state.monitoringInterval) })),
  setExpandSidebar: (value) => set((state) => ({ expandSidebar: resolveUpdater(value, state.expandSidebar) })),
  setLineId: (value) => set((state) => ({ lineId: resolveUpdater(value, state.lineId) })),
  setLineInterval: (value) => set((state) => ({ lineInterval: resolveUpdater(value, state.lineInterval) })),
}));

export function resetAppStore() {
  const { monitoringInterval, lineInterval } = useAppStore.getState();
  if (monitoringInterval) clearTimeout(monitoringInterval);
  if (lineInterval) clearInterval(lineInterval);
  useAppStore.setState(createInitialAppState());
}
