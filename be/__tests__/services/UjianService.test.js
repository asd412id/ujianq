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
  };
  return jest.fn(() => mocks);
});

jest.mock('../../models/JadwalModel', () => ({}));
jest.mock('../../models/PesertaModel', () => ({}));
jest.mock('../../models/PesertaLoginModel', () => ({}));
jest.mock('../../models/PesertaTestModel', () => ({}));
jest.mock('../../models/SoalItemModel', () => ({}));
jest.mock('../../models/SoalModel', () => ({}));
jest.mock('../../models/JadwalKategoriModel', () => ({}));
jest.mock('../../models/JadwalSoalModel', () => ({}));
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
    expect(repo.closePesertaLogin).toHaveBeenCalledWith('l1');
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

describe('UjianService._saveJawabanProc (PG scoring)', () => {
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
      update: jest.fn()
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanProc(
      { t1: { jawaban: { corrects: { a: true } } } },
      'l1', 'p1', 0
    );

    expect(mockTest.update).toHaveBeenCalledWith(
      { nilai: 10, jawaban: { corrects: { a: true, b: false } } },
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
      update: jest.fn()
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanProc(
      { t1: { jawaban: { corrects: { b: true } } } },
      'l1', 'p1', 0
    );

    expect(mockTest.update).toHaveBeenCalledWith(
      { nilai: 0, jawaban: { corrects: { a: false, b: true } } },
      expect.any(Object)
    );
  });
});

describe('UjianService._saveJawabanProc (IS scoring)', () => {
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
      update: jest.fn()
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanProc(
      { t1: { jawaban: { answer: 'jakarta' } } },
      'l1', 'p1', 0
    );

    // stringSimilarity returns 0.8 => 0.8 * 10 = 8.0
    expect(mockTest.update).toHaveBeenCalledWith(
      { nilai: 8, jawaban: { answer: 'jakarta' } },
      expect.any(Object)
    );
  });
});

describe('UjianService._saveJawabanProc (answeredAt validation)', () => {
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
      update: jest.fn()
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);

    const examEndMs = 1000;
    await UjianService._saveJawabanProc(
      { t1: { answeredAt: examEndMs + 10000, jawaban: { corrects: { a: true } } } },
      'l1', 'p1', examEndMs
    );

    // Answer was after exam end + tolerance, should be skipped
    expect(mockTest.update).not.toHaveBeenCalled();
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
      update: jest.fn()
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    const examEndMs = 1000;
    // answeredAt within tolerance (examEnd + 3000 < examEnd + 5000)
    await UjianService._saveJawabanProc(
      { t1: { answeredAt: examEndMs + 3000, jawaban: { corrects: { a: true } } } },
      'l1', 'p1', examEndMs
    );

    expect(mockTest.update).toHaveBeenCalled();
  });
});

describe('UjianService._saveJawabanProc (allowClosed)', () => {
  test('passes allowClosed to repo', async () => {
    const mockLogin = { id: 'l1', current_number: 0 };
    repo.findPesertaLoginForSave.mockResolvedValue(mockLogin);
    repo.findPesertaTestsByIds.mockResolvedValue([]);

    await UjianService._saveJawabanProc(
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

    const result = await UjianService.lateSubmitJawaban({ loginId: 'l1', pesertaId: 'p1', data: { t1: {} } });
    expect(result).toEqual({ message: 'Jawaban terlambat berhasil disimpan', status: 202 });
    expect(repo.findPesertaLoginForSave).toHaveBeenCalledWith(
      'l1', 'p1', { allowClosed: true }, expect.anything()
    );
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

describe('UjianService._saveJawabanProc (BS scoring)', () => {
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
      update: jest.fn()
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanProc(
      { t1: { jawaban: { corrects: { a: true, b: false } } } },
      'l1', 'p1', 0
    );

    expect(mockTest.update).toHaveBeenCalledWith(
      { nilai: 10, jawaban: { corrects: { a: true, b: false } } },
      expect.any(Object)
    );
  });
});

describe('UjianService._saveJawabanProc (JD scoring)', () => {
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
      update: jest.fn()
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanProc(
      { t1: { jawaban: { corrects: { a: 'r1', b: 'r2' } } } },
      'l1', 'p1', 0
    );

    expect(mockTest.update).toHaveBeenCalledWith(
      { nilai: 10, jawaban: { corrects: { a: 'r1', b: 'r2' } } },
      expect.any(Object)
    );
  });
});

describe('UjianService._saveJawabanProc (PGK scoring)', () => {
  test('scores PGK all-true as 0', async () => {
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
      update: jest.fn()
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    // All answers true - if not all correct, and all normalized values are true => score 0
    await UjianService._saveJawabanProc(
      { t1: { jawaban: { corrects: { a: true, b: true, c: true } } } },
      'l1', 'p1', 0
    );

    expect(mockTest.update).toHaveBeenCalledWith(
      { nilai: 0, jawaban: { corrects: { a: true, b: true, c: true } } },
      expect.any(Object)
    );
  });

  test('scores PGK correct answer', async () => {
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
      update: jest.fn()
    };
    repo.findPesertaTestsByIds.mockResolvedValue([mockTest]);
    repo.updatePesertaLoginCurrentNumber.mockResolvedValue([1]);

    await UjianService._saveJawabanProc(
      { t1: { jawaban: { corrects: { a: true, b: true, c: false } } } },
      'l1', 'p1', 0
    );

    expect(mockTest.update).toHaveBeenCalledWith(
      { nilai: 9, jawaban: { corrects: { a: true, b: true, c: false } } },
      expect.any(Object)
    );
  });
});
