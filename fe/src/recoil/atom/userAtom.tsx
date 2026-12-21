import { atom } from "recoil";

export const userDataAtom = atom<any>({
  key: 'userState',
  default: null
});