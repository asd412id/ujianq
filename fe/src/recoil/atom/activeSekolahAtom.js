import { atom } from 'recoil';

export const activeSekolahAtom = atom({
  key: 'activeSekolahAtom',
  default: localStorage.getItem('activeSekolahId') || null
});
