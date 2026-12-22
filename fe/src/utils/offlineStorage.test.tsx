import {
  clearExamCache,
  cleanupOldExams,
  loadExamSnapshot,
  loadJawaban,
  saveExamSnapshot,
  saveJawaban
} from './offlineStorage';

// jsdom tidak menyediakan IndexedDB, sehingga modul memakai fallback localStorage.
describe('offlineStorage (fallback localStorage)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('tidak menghapus jawaban ujian aktif saat membersihkan cache lama', async () => {
    await saveExamSnapshot('exam-active', { id: 'exam-active' });
    await saveJawaban('exam-active', { '1': { sent: false, jawaban: { answer: 'a' } } });

    await cleanupOldExams(0);

    expect(await loadExamSnapshot()).toEqual({ id: 'exam-active' });
    expect(await loadJawaban('exam-active')).toEqual({ '1': { sent: false, jawaban: { answer: 'a' } } });
  });

  it('clearExamCache menghapus snapshot aktif legacy ketika id cocok', async () => {
    await saveExamSnapshot('exam-1', { id: 'exam-1' });
    expect(await loadExamSnapshot()).toEqual({ id: 'exam-1' });

    await clearExamCache('exam-1');
    expect(await loadExamSnapshot()).toBeNull();
  });
});
