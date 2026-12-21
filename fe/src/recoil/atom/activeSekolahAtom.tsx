import { atom } from 'recoil';

export const activeSekolahAtom = atom<any>({
  key: 'activeSekolahAtom',
  default: localStorage.getItem('activeSekolahId') || null
});
