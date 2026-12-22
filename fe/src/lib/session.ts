import axios from 'axios';
import { resetAppStore } from '../store/appStore';

export function clearSession() {
  localStorage.removeItem('userData');
  localStorage.removeItem('activeSekolahId');
  localStorage.removeItem('activeSekolahName');
  delete axios.defaults.headers.common['X-Sekolah-Id'];
  delete axios.defaults.headers.common['x-sekolah-id'];
  resetAppStore();
}
