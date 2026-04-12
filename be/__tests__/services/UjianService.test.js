const mockCommit = jest.fn();
const mockRollback = jest.fn();
const mockLOCK = { UPDATE: 'UPDATE' };

jest.mock('../../configs/Database', () => ({
  transaction: jest.fn(() => Promise.resolve({ commit: mockCommit, rollback: mockRollback, LOCK: mockLOCK })),
  getDialect: jest.fn(() => 'mysql')
}));

jest.mock('../../repositories/UjianRepository', () => {
  const mocks = {
    findAlreadyTakenJadwalIds: jest.fn(),
    findAvailableUjians: jest.fn(),
    findActiveJadwalForPeserta: jest.fn(),
    findPesertaLogin: jest.fn(),
    findSoalItemIdsByJadwal: jest.fn(),
    findSoalItemsByIds: jest.fn(),
    findSoalItemsOrdered: jest.fn(),
    createPesertaLoginWithTests: jest.fn(),
    findPesertaLoginByPk: jest.fn(),
    findPesertaLoginForLateSubmit: jest.fn(),
    findPesertaTestsByIds: jest.fn(),
    findPesertaLoginForSave: jest.fn(),
    updatePesertaLoginCurrentNumber: jest.fn(),
    closePesertaLogin: jest.fn(),
    stopPesertaLogin: jest.fn(),
    findSelesaiPaginated: jest.fn(),
    updatePesertaTest: jest.fn(),
  };
  return jest.fn(() => mocks);
});

jest.mock('../../models/JadwalModel', () => ({}));
jest.mock('../../models/PesertaModel', () => ({
  findByPk: jest.fn(() => Promise.resolve({ name: 'Test', username: 'test', ruang: 'A' })),
}));
jest.mock('../../models/PesertaLoginModel', () => ({
  update: jest.fn(() => Promise.resolve([1])),
}));
jest.mock('../../models/PesertaTestModel', () => ({
  update: jest.fn(() => Promise.resolve([1])),
}));
jest.mock('../../models/SoalItemModel', () => ({}));
jest.mock('../../models/SoalModel', () => ({}));
jest.mock('../../models/JadwalKategoriModel', () => ({}));
jest.mock('../../models/JadwalSoalModel', () => ({}));
jest.mock('../../configs/Redis', () => ({
  isRedisReady: jest.fn(() => false),
  redis: { status: 'end', get: jest.fn(() => Promise.resolve(null)), set: jest.fn(() => Promise.resolve('OK')) },
  connectRedis: jest.fn(),
  createBullConnection: jest.fn(),
  closeRedis: jest.fn(),
}));
jest.mock('../../utils/ExamRedisStore', () => ({
  warmUpExam: jest.fn(() => Promise.resolve()),
  getActiveLoginId: jest.fn(() => Promise.resolve(null)),
  getExamSession: jest.fn(() => Promise.resolve(null)),
  getExamTests: jest.fn(() => Promise.resolve(null)),
  getExamTest: jest.fn(() => Promise.resolve(null)),
  saveAnswer: jest.fn(() => Promise.resolve(true)),
  updateCurrentNumber: jest.fn(() => Promise.resolve()),
  updateMonitor: jest.fn(() => Promise.resolve()),
  getDirtyTestIds: jest.fn(() => Promise.resolve([])),
  clearDirtyTestIds: jest.fn(() => Promise.resolve()),
  markExamEnded: jest.fn(() => Promise.resolve()),
  removeMonitorEntry: jest.fn(() => Promise.resolve()),
  cleanupExam: jest.fn(() => Promise.resolve()),
  getAllDirtyLoginIds: jest.fn(() => Promise.resolve([])),
}));
jest.mock('../../queues', () => ({
  getExamFlushQueue: jest.fn(() => ({ add: jest.fn(() => Promise.resolve()) })),
}));
jest.mock('striptags', () => jest.fn(s => s));
jest.mock('string-similarity', () => ({
  compareTwoStrings: jest.fn(() => 0.8)
}));
jest.mock('../../utils/Helpers', () => ({
  shuffle: jest.fn(arr => arr),
  shuffleSeeded: jest.fn(arr => arr)
}));
jest.mock('../../utils/SanitizeHtml', () => ({
  sanitizePlainText: jest.fn(s => s)
}));

const UjianService = require('../../services/UjianService');
const UjianRepository = require('../../repositories/UjianRepository');
const examStore = require('../../utils/ExamRedisStore');
const { isRedisReady } = require('../../configs/Redis');
const repo = new UjianRepository();

beforeEach(() => jest.clearAllMocks());

describe('UjianService.listUjians', () => {
  test('returns available exams', async () => {
    repo.findAlreadyTakenJadwalIds.mockResolvedValue(['j1']);
    const expected = { totalItems: 1, datas: [{}], totalPages: 1, currentPage: 0 };
    repo.findAvailableUjians.mockResolvedValue(expected);
    const result = await UjianService.listUjians({ pesertaId: 'p1', page: 0, size: 10 });
    expect(repo.findAlreadyTakenJadwalIds).toHaveBeenCalledWith('p1');
    expect(repo.findAvailableUjians).toHaveBeenCalledWith({ pesertaId: 'p1', excludeIds: ['j1'], page: 0, size: 10 });
    expect(result).toEqual(expected);
  });
});

describe('UjianService.getTes', () => {
  test('returns 404 when jadwal not found', async () => {
    repo.findActiveJadwalForPeserta.mockResolvedValue(null);
    const result = await UjianService.getTes({ jadwalId: 'j1', pesertaId: 'p1' });
    expect(result).toEqual({ error: 'Jadwal tidak ditemukan', status: 404 });
  });

  test('returns 406 when already taken', async () => {
    repo.findActiveJadwalForPeserta.mockResolvedValue({ id: 'j1', shuffle: false, soal_count: 5 });
    repo.findPesertaLogin.mockResolvedValue({ id: 'l1' });
    const result = await UjianService.getTes({ jadwalId: 'j1', pesertaId: 'p1' });
    expect(result).toEqual({ error: 'Anda telah mengikuti ujian ini!', status: 406 });
  });

  test('returns 404 when no soal for shuffled jadwal', async () => {
    repo.findActiveJadwalForPeserta.mockResolvedValue({ id: 'j1', shuffle: true, soal_count: 5, end: '2026-12-31' });
    repo.findPesertaLogin.mockResolvedValue(null);
    repo.findSoalItemIdsByJadwal.mockResolvedValue([]);
    const result = await UjianService.getTes({ jadwalId: 'j1', pesertaId: 'p1' });
    expect(result).toEqual({ error: 'Soal tidak tersedia pada jadwal', status: 404 });
  });

  test('returns 404 when no soal for non-shuffled jadwal', async () => {
    repo.findActiveJadwalForPeserta.mockResolvedValue({ id: 'j1', shuffle: false, soal_count: 5 });
    repo.findPesertaLogin.mockResolvedValue(null);
    repo.findSoalItemsOrdered.mockResolvedValue([]);
    const result = await UjianService.getTes({ jadwalId: 'j1', pesertaId: 'p1' });
    expect(result).toEqual({ error: 'Soal tidak tersedia pada jadwal', status: 404 });
  });

  test('creates login for non-shuffled jadwal', async () => {
    const jadwal = { id: 'j1', shuffle: false, soal_count: 2 };
    repo.findActiveJadwalForPeserta.mockResolvedValue(jadwal);
    repo.findPesertaLogin.mockResolvedValue(null);
    repo.findSoalItemsOrdered.mockResolvedValue([
      { id: 'si1', type: 'PG', text: 'Q1', bobot: 1, options: [], labels: null, corrects: {}, relations: [], answer: '', shuffle: false },
      { id: 'si2', type: 'IS', text: 'Q2', bobot: 2, options: [], labels: null, corrects: {}, relations: [], answer: 'ans', shuffle: false }
    ]);

    const mockLogin = { id: 'l1' };
    repo.createPesertaLoginWithTests.mockResolvedValue(mockLogin);
    const mockPlogin = {
      toJSON: () => ({ id: 'l1', jadwal: { name: 'Test' }, peserta_tests: [] })
    };
    repo.findPesertaLoginByPk.mockResolvedValue(mockPlogin);

    const result = await UjianService.getTes({ jadwalId: 'j1', pesertaId: 'p1' });
    expect(mockCommit).toHaveBeenCalled();
    expect(result.data).toBeDefined();
    expect(result.data.server_time).toBeDefined();
    expect(result.data.id).toBe('l1');
  });

  test('flushes stale Redis exam state before creating a new login', async () => {
    isRedisReady.mockReturnValue(true);
    examStore.getActiveLoginId.mockResolvedValue('old-login');
    examStore.getExamSession.mockResolvedValue({ jadwalId: 'old-jadwal', ruang: 'R1' });

    const jadwal = { id: 'j1', shuffle: false, soal_count: 1 };
    repo.findActiveJadwalForPeserta.mockResolvedValue(jadwal);
    repo.findPesertaLogin.mockResolvedValue(null);
    repo.findSoalItemsOrdered.mockResolvedValue([
      { id: 'si1', type: 'PG', text: 'Q1', bobot: 1, options: [], labels: null, corrects: {}, relations: [], answer: '', shuffle: false }
    ]);
    repo.createPesertaLoginWithTests.mockResolvedValue({ id: 'l1' });
    repo.findPesertaLoginByPk.mockResolvedValue({ toJSON: () => ({ id: 'l1', peserta_tests: [] }) });

    await UjianService.getTes({ jadwalId: 'j1', pesertaId: 'p1' });

    expect(examStore.getActiveLoginId).toHaveBeenCalledWith('p1');
    expect(examStore.cleanupExam).toHaveBeenCalledWith('old-login', 'p1');
    expect(examStore.removeMonitorEntry).toHaveBeenCalledWith('old-jadwal', 'R1', 'p1');
  });

  test('returns 406 on unique constraint error', async () => {
    const jadwal = { id: 'j1', shuffle: false, soal_count: 1 };
    repo.findActiveJadwalForPeserta.mockResolvedValue(jadwal);
    repo.findPesertaLogin.mockResolvedValue(null);
    repo.findSoalItemsOrdered.mockResolvedValue([
      { id: 'si1', type: 'PG', text: 'Q1', bobot: 1, options: [], labels: null, corrects: {}, relations: [], answer: '', shuffle: false }
    ]);
    const uniqueErr = new Error('Unique');
    uniqueErr.name = 'SequelizeUniqueConstraintError';
    repo.createPesertaLoginWithTests.mockRejectedValue(uniqueErr);

    const result = await UjianService.getTes({ jadwalId: 'j1', pesertaId: 'p1' });
    expect(mockRollback).toHaveBeenCalled();
    expect(result).toEqual({ error: 'Anda telah mengikuti ujian ini!', status: 406 });
  });

  test('creates login for shuffled jadwal', async () => {
    const jadwal = { id: 'j1', shuffle: true, soal_count: 2, end: '2026-12-31' };
    repo.findActiveJadwalForPeserta.mockResolvedValue(jadwal);
    repo.findPesertaLogin.mockResolvedValue(null);
    repo.findSoalItemIdsByJadwal.mockResolvedValue(['si1', 'si2', 'si3']);
    repo.findSoalItemsByIds.mockResolvedValue([
      { id: 'si1', type: 'PG', text: 'Q1', bobot: 1, options: [], labels: null, corrects: {}, relations: [], answer: '', shuffle: false },
      { id: 'si2', type: 'PG', text: 'Q2', bobot: 1, options: [], labels: null, corrects: {}, relations: [], answer: '', shuffle: false }
    ]);
    const mockLogin = { id: 'l1' };
    repo.createPesertaLoginWithTests.mockResolvedValue(mockLogin);
    const mockPlogin = {
      toJSON: () => ({ id: 'l1' })
    };
    repo.findPesertaLoginByPk.mockResolvedValue(mockPlogin);

    const result = await UjianService.getTes({ jadwalId: 'j1', pesertaId: 'p1' });
    expect(result.data).toBeDefined();
  });
});

describe('UjianService.saveJawaban', () => {
  test('saves jawaban and returns success', async () => {
    // saveJawabanProc calls db.transaction which returns our mockTr
    // Then findPesertaLoginForSave returns null => early commit
    repo.findPesertaLoginForSave.mockResolvedValue(null);

    const result = await UjianService.saveJawaban({
      data: { t1: { jawaban: { corrects: {} } } },
      loginId: 'l1',
      pesertaId: 'p1',
      login: null,
      autoClose: false
    });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 202 });
  });

  test('auto-closes when autoClose is true', async () => {
    repo.findPesertaLoginForSave.mockResolvedValue(null);
    repo.closePesertaLogin.mockResolvedValue([1]);

    const result = await UjianService.saveJawaban({
      data: { t1: { jawaban: {} } },
      loginId: 'l1',
      pesertaId: 'p1',
      login: null,
      autoClose: true
    });
    expect(repo.closePesertaLogin).toHaveBeenCalledWith('l1', 'p1');
    expect(result).toEqual({ message: 'Data disimpan, ujian ditutup otomatis (waktu habis)', status: 202 });
  });

  test('computes examEndMs from login', async () => {
    repo.findPesertaLoginForSave.mockResolvedValue(null);

    const result = await UjianService.saveJawaban({
      data: { t1: { jawaban: {} } },
      loginId: 'l1',
      pesertaId: 'p1',
      login: { start: '2026-01-01T00:00:00Z', jadwal: { duration: 60 } },
      autoClose: false
    });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 202 });
  });

  test('empty data still returns success', async () => {
    // saveJawabanProc returns early for empty payload
    const result = await UjianService.saveJawaban({
      data: {},
      loginId: 'l1',
      pesertaId: 'p1',
      login: null,
      autoClose: false
    });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 202 });
  });
});

describe('UjianService._saveJawabanDb (PG scoring)', () => {
  test('scores PG answer correctly', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1',
      num: 0,
      type: 'PG',
      corrects: { a: true, b: false },
      relations: [],
      answer: '',
      bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true } } } },
      'l1', 'p1', 0
    );

    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 10, jawaban: { corrects: { a: true, b: false } } },
      expect.any(Object)
    );
    expect(mockCommit).toHaveBeenCalled();
  });

  test('scores PG wrong answer as 0', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1',
      num: 0,
      type: 'PG',
      corrects: { a: true, b: false },
      relations: [],
      answer: '',
      bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { b: true } } } },
      'l1', 'p1', 0
    );

    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 0, jawaban: { corrects: { a: false, b: true } } },
      expect.any(Object)
    );
  });
});

describe('UjianService._saveJawabanDb (IS scoring)', () => {
  test('scores IS answer with similarity', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1',
      num: 0,
      type: 'IS',
      corrects: {},
      relations: [],
      answer: 'Jakarta',
      bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { answer: 'jakarta' } } },
      'l1', 'p1', 0
    );

    // stringSimilarity returns 0.8 => 0.8 * 10 = 8.0
    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 8, jawaban: { answer: 'jakarta' } },
      expect.any(Object)
    );
  });
});

describe('UjianService._saveJawabanDb (answeredAt validation)', () => {
  test('rejects answer after exam end', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1',
      num: 0,
      type: 'PG',
      corrects: { a: true },
      relations: [],
      answer: '',
      bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);

    const examEndMs = 1000;
    await UjianService._saveJawabanDb(
      { t1: { answeredAt: examEndMs + 10000, jawaban: { corrects: { a: true } } } },
      'l1', 'p1', examEndMs
    );

    // Answer was after exam end + tolerance, should be skipped
    expect(repo.updatePesertaTest).not.toHaveBeenCalled();
  });

  test('accepts answer within clock skew tolerance', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1',
      num: 0,
      type: 'PG',
      corrects: { a: true },
      relations: [],
      answer: '',
      bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    const examEndMs = 1000;
    // answeredAt within tolerance (examEnd + 3000 < examEnd + 5000)
    await UjianService._saveJawabanDb(
      { t1: { answeredAt: examEndMs + 3000, jawaban: { corrects: { a: true } } } },
      'l1', 'p1', examEndMs
    );

    expect(repo.updatePesertaTest).toHaveBeenCalled();
  });
});

describe('UjianService._saveJawabanDb (allowClosed)', () => {
  test('passes allowClosed to repo', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);
    repo.findPesertaTestsByIds.mockResolvedValue([]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: {} } } },
      'l1', 'p1', 0, { allowClosed: true }
    );

    expect(repo.findPesertaLoginForSave).toHaveBeenCalledWith(
      'l1', 'p1', { allowClosed: true }, expect.anything()
    );
  });
});

describe('UjianService.stopUjian', () => {
  test('stops ujian', async () => {
    repo.stopPesertaLogin.mockResolvedValue([1]);
    const result = await UjianService.stopUjian('l1', 'p1');
    expect(repo.stopPesertaLogin).toHaveBeenCalledWith('l1', 'p1');
    expect(result).toEqual({ message: 'Ujian berhasil dihentikan', status: 202 });
  });
});

describe('UjianService.lateSubmitJawaban', () => {
  test('returns 404 when login not found', async () => {
    repo.findPesertaLoginForLateSubmit.mockResolvedValue(null);
    const result = await UjianService.lateSubmitJawaban({ loginId: 'l1', pesertaId: 'p1', data: {} });
    expect(result).toEqual({ error: 'Ujian tidak ditemukan', status: 404 });
  });

  test('returns 410 when late submit window expired', async () => {
    const closedLongAgo = new Date(Date.now() - 999999999);
    repo.findPesertaLoginForLateSubmit.mockResolvedValue({
      id: 'l1',
      start: '2026-01-01T00:00:00Z',
      end: closedLongAgo.toISOString(),
      jadwal: { duration: 60 }
    });
    const result = await UjianService.lateSubmitJawaban({ loginId: 'l1', pesertaId: 'p1', data: {} });
    expect(result).toEqual({ error: 'Batas waktu pengiriman jawaban telah habis', status: 410 });
  });

  test('saves late jawaban within window', async () => {
    const closedJustNow = new Date(Date.now() - 1000);
    repo.findPesertaLoginForLateSubmit.mockResolvedValue({
      id: 'l1',
      start: '2026-01-01T00:00:00Z',
      end: closedJustNow.toISOString(),
      jadwal: { duration: 60 }
    });
    // saveJawabanProc will be called with allowClosed: true
    repo.findPesertaLoginForSave.mockResolvedValue(null);

    const result = await UjianService.lateSubmitJawaban({ loginId: 'l1', pesertaId: 'p1', data: { t1: { answeredAt: 1000, jawaban: { corrects: {} } } } });
    expect(result).toEqual({ message: 'Jawaban terlambat berhasil disimpan', status: 202 });
    expect(repo.findPesertaLoginForSave).toHaveBeenCalledWith(
      'l1', 'p1', { allowClosed: true, requireAnsweredAt: true }, expect.anything()
    );
  });

  test('rejects late submit item without valid answeredAt', async () => {
    const closedJustNow = new Date(Date.now() - 1000);
    repo.findPesertaLoginForLateSubmit.mockResolvedValue({
      id: 'l1',
      start: '2026-01-01T00:00:00Z',
      end: closedJustNow.toISOString(),
      jadwal: { duration: 60 }
    });
    repo.findPesertaLoginForSave.mockResolvedValue({ id: 'l1', current_number: 0 });
    repo.findPesertaTestsByIds.mockResolvedValue([{ id: 't1', num: 0, type: 'PG', corrects: { a: true }, relations: [], answer: '', bobot: 10 }]);

    const result = await UjianService.lateSubmitJawaban({ loginId: 'l1', pesertaId: 'p1', data: { t1: { jawaban: { corrects: { a: true } } } } });
    expect(result).toEqual({ message: 'Jawaban terlambat berhasil disimpan', status: 202 });
    expect(repo.updatePesertaTest).not.toHaveBeenCalled();
  });
});

describe('UjianService.getSelesai', () => {
  test('returns paginated finished exams', async () => {
    const expected = { totalItems: 1, datas: [{}], totalPages: 1, currentPage: 0 };
    repo.findSelesaiPaginated.mockResolvedValue(expected);
    const result = await UjianService.getSelesai({ pesertaId: 'p1', page: 0, size: 10 });
    expect(result).toEqual(expected);
  });
});

describe('UjianService._saveJawabanDb (BS scoring)', () => {
  test('scores BS answer', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1',
      num: 0,
      type: 'BS',
      corrects: { a: true, b: false },
      relations: [],
      answer: '',
      bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true, b: false } } } },
      'l1', 'p1', 0
    );

    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 10, jawaban: { corrects: { a: true, b: false } } },
      expect.any(Object)
    );
  });
});

describe('UjianService._saveJawabanDb (JD scoring)', () => {
  test('scores JD answer', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1',
      num: 0,
      type: 'JD',
      corrects: { a: 'r1', b: 'r2' },
      relations: [{ key: 'r1' }, { key: 'r2' }],
      answer: '',
      bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: 'r1', b: 'r2' } } } },
      'l1', 'p1', 0
    );

    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 10, jawaban: { corrects: { a: 'r1', b: 'r2' } } },
      expect.any(Object)
    );
  });
});

describe('UjianService._saveJawabanDb (PGK scoring)', () => {
  test('scores PGK all-selected as 0 (selected > correct count)', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1',
      num: 0,
      type: 'PGK',
      corrects: { a: true, b: true, c: false },
      relations: [],
      answer: '',
      bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    // Selected 3, correct count 2 => 3 > 2 => score 0
    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true, b: true, c: true } } } },
      'l1', 'p1', 0
    );

    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 0, jawaban: { corrects: { a: true, b: true, c: true } } },
      expect.any(Object)
    );
  });

  test('scores PGK none-selected as 0', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1',
      num: 0,
      type: 'PGK',
      corrects: { a: true, b: true, c: false },
      relations: [],
      answer: '',
      bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    // Selected 0 => score 0
    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: false, b: false, c: false } } } },
      'l1', 'p1', 0
    );

    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 0, jawaban: { corrects: { a: false, b: false, c: false } } },
      expect.any(Object)
    );
  });

  test('scores PGK over-selected as 0 (3 selected, 1 correct)', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1',
      num: 0,
      type: 'PGK',
      corrects: { a: true, b: false, c: false, d: false },
      relations: [],
      answer: '',
      bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    // Correct count = 1, selected 3 => 3 > 1 => score 0
    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true, b: true, c: true, d: false } } } },
      'l1', 'p1', 0
    );

    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 0, jawaban: { corrects: { a: true, b: true, c: true, d: false } } },
      expect.any(Object)
    );
  });

  test('scores PGK correct answer (exact match)', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1',
      num: 0,
      type: 'PGK',
      corrects: { a: true, b: true, c: false },
      relations: [],
      answer: '',
      bobot: 9,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true, b: true, c: false } } } },
      'l1', 'p1', 0
    );

    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 9, jawaban: { corrects: { a: true, b: true, c: false } } },
      expect.any(Object)
    );
  });

  test('scores PGK partial (1 of 2 correct, within limit)', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1',
      num: 0,
      type: 'PGK',
      corrects: { a: true, b: true, c: false },
      relations: [],
      answer: '',
      bobot: 9,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    // Selected 1 (a), correct count 2 => 1 <= 2 => allowed, partial credit
    // benar: a matches(true=true), b doesn't(true!=false), c matches(false=false) => 2/3
    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true, b: false, c: false } } } },
      'l1', 'p1', 0
    );

    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 6, jawaban: { corrects: { a: true, b: false, c: false } } },
      expect.any(Object)
    );
  });
});

// ==========================================================================
// Weighted scoring tests (total_bobot > 0 → normalize to 100)
// ==========================================================================

describe('UjianService._saveJawabanDb (weighted PG scoring)', () => {
  test('scores PG correct answer normalized to 100 (single question)', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 10 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'PG',
      corrects: { a: true, b: false },
      relations: [], answer: '', bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true } } } },
      'l1', 'p1', 0
    );

    // bobot=10, total_bobot=10 => maxNilai = (10/10)*100 = 100
    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 100, jawaban: { corrects: { a: true, b: false } } },
      expect.any(Object)
    );
  });

  test('scores PG correct with 3 questions bobot 1,2,3', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 6 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTests = [
      { id: 't1', num: 0, type: 'PG', corrects: { a: true }, relations: [], answer: '', bobot: 1 },
      { id: 't2', num: 1, type: 'PG', corrects: { b: true }, relations: [], answer: '', bobot: 2 },
      { id: 't3', num: 2, type: 'PG', corrects: { c: true }, relations: [], answer: '', bobot: 3 },
    ];
    repo.findPesertaTestsByIds.mockResolvedValue(mockTests);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      {
        t1: { jawaban: { corrects: { a: true } } },
        t2: { jawaban: { corrects: { b: true } } },
        t3: { jawaban: { corrects: { c: true } } },
      },
      'l1', 'p1', 0
    );

    // t1: bobot=1 => (1/6)*100 = 16.666...
    // t2: bobot=2 => (2/6)*100 = 33.333...
    // t3: bobot=3 => (3/6)*100 = 50
    const calls = repo.updatePesertaTest.mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[0][1].nilai).toBeCloseTo(100 / 6, 2);     // ~16.67
    expect(calls[1][1].nilai).toBeCloseTo(200 / 6, 2);     // ~33.33
    expect(calls[2][1].nilai).toBeCloseTo(50, 2);           // 50.00
  });

  test('scores PG wrong answer as 0 even with weighted scoring', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 20 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'PG',
      corrects: { a: true, b: false },
      relations: [], answer: '', bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { b: true } } } },
      'l1', 'p1', 0
    );

    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 0, jawaban: { corrects: { a: false, b: true } } },
      expect.any(Object)
    );
  });
});

describe('UjianService._saveJawabanDb (weighted IS scoring)', () => {
  test('scores IS with weighted normalization', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 5 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'IS',
      corrects: {}, relations: [], answer: 'Jakarta', bobot: 2,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { answer: 'jakarta' } } },
      'l1', 'p1', 0
    );

    // stringSimilarity mock returns 0.8, maxNilai = (2/5)*100 = 40
    // nilai = 0.8 * 40 = 32
    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 32, jawaban: { answer: 'jakarta' } },
      expect.any(Object)
    );
  });
});

describe('UjianService._saveJawabanDb (weighted BS scoring)', () => {
  test('scores BS partially correct with weighted normalization', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 4 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'BS',
      corrects: { a: true, b: false, c: true, d: false },
      relations: [], answer: '', bobot: 2,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true, b: false, c: false, d: false } } } },
      'l1', 'p1', 0
    );

    // 3 correct out of 4 => benar=3, denom=4
    // maxNilai = (2/4)*100 = 50
    // nilai = (3/4) * 50 = 37.5
    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 37.5, jawaban: expect.any(Object) },
      expect.any(Object)
    );
  });
});

describe('UjianService._saveJawabanDb (backward compat total_bobot=0)', () => {
  test('uses old formula when total_bobot is 0 (legacy exam)', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'PG',
      corrects: { a: true, b: false },
      relations: [], answer: '', bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true } } } },
      'l1', 'p1', 0
    );

    // Legacy: nilai = bobot = 10 (not normalized)
    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 10, jawaban: { corrects: { a: true, b: false } } },
      expect.any(Object)
    );
  });

  test('uses old formula when total_bobot is undefined (legacy)', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'IS',
      corrects: {}, relations: [], answer: 'test', bobot: 10,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { answer: 'test' } } },
      'l1', 'p1', 0
    );

    // stringSimilarity returns 0.8 => 0.8 * 10 = 8
    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 8, jawaban: { answer: 'test' } },
      expect.any(Object)
    );
  });
});

describe('UjianService._saveJawabanDb (partial_scoring toggle)', () => {
  test('PGK partial_scoring=true gives partial credit', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 10, partial_scoring: true };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'PGK',
      corrects: { a: true, b: true, c: false },
      relations: [], answer: '', bobot: 5,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true, b: false, c: false } } } },
      'l1', 'p1', 0
    );

    // benar=2 (a correct, c correct), denom=3
    // maxNilai = (5/10)*100 = 50
    // nilai = (2/3)*50 = 33.333...
    const call = repo.updatePesertaTest.mock.calls[0];
    expect(call[0]).toEqual(mockTest);
    expect(call[1].jawaban).toEqual(expect.any(Object));
    expect(call[1].nilai).toBeCloseTo(100 / 3, 6);
    expect(call[2]).toEqual(expect.any(Object));
  });

  test('PGK partial_scoring=false gives all-or-nothing (0 when not all correct)', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 10, partial_scoring: false };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'PGK',
      corrects: { a: true, b: true, c: false },
      relations: [], answer: '', bobot: 5,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true, b: false, c: false } } } },
      'l1', 'p1', 0
    );

    // benar=2, denom=3 => not all correct => partial_scoring=false => 0
    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 0, jawaban: expect.any(Object) },
      expect.any(Object)
    );
  });

  test('PGK partial_scoring=false gives full marks when all correct', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 10, partial_scoring: false };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'PGK',
      corrects: { a: true, b: true, c: false },
      relations: [], answer: '', bobot: 5,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true, b: true, c: false } } } },
      'l1', 'p1', 0
    );

    // All 3 correct => benar=3, denom=3 => partial_scoring=false but all correct => full marks
    // maxNilai = (5/10)*100 = 50
    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 50, jawaban: expect.any(Object) },
      expect.any(Object)
    );
  });

  test('BS partial_scoring=false gives 0 when not all correct', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 4, partial_scoring: false };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'BS',
      corrects: { a: true, b: false, c: true, d: false },
      relations: [], answer: '', bobot: 2,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true, b: false, c: false, d: false } } } },
      'l1', 'p1', 0
    );

    // benar=3, denom=4 => not all correct => partial_scoring=false => 0
    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 0, jawaban: expect.any(Object) },
      expect.any(Object)
    );
  });

  test('JD partial_scoring=false gives 0 when not all correct', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 10, partial_scoring: false };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'JD',
      corrects: { a: 'r1', b: 'r2' },
      relations: [{ key: 'r1' }, { key: 'r2' }], answer: '', bobot: 5,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: 'r1', b: 'r1' } } } },
      'l1', 'p1', 0
    );

    // benar=1 (a correct), denom=2 => partial_scoring=false => 0
    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 0, jawaban: expect.any(Object) },
      expect.any(Object)
    );
  });

  test('IS scoring is NOT affected by partial_scoring=false', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 10, partial_scoring: false };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'IS',
      corrects: {}, relations: [], answer: 'hello', bobot: 5,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { answer: 'helo' } } },
      'l1', 'p1', 0
    );

    // stringSimilarity returns 0.8 => 0.8 * (5/10)*100 = 40
    // IS is NOT affected by partial_scoring toggle
    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 40, jawaban: { answer: 'helo' } },
      expect.any(Object)
    );
  });

  test('partial_scoring=undefined defaults to true (backward compat)', async () => {
    const mockLogin = { id: 'l1', current_number: 0, total_bobot: 10 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);

    const mockTest = {
      id: 't1', num: 0, type: 'BS',
      corrects: { a: true, b: false },
      relations: [], answer: '', bobot: 5,
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanDb(
      { t1: { jawaban: { corrects: { a: true, b: true } } } },
      'l1', 'p1', 0
    );

    // benar=1, denom=2, partial_scoring undefined => treated as true => partial credit
    // maxNilai = (5/10)*100 = 50
    // nilai = (1/2)*50 = 25
    expect(repo.updatePesertaTest).toHaveBeenCalledWith(
      mockTest, { nilai: 25, jawaban: expect.any(Object) },
      expect.any(Object)
    );
  });
});
