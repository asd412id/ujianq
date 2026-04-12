const JadwalService = require('../../services/JadwalService');

jest.mock('../../repositories/JadwalRepository', () => {
  const mocks = {
    findAllPaginatedOperator: jest.fn(),
    findAllPaginatedPenilai: jest.fn(),
    findByIdAndKategori: jest.fn(),
    updateByIdAndKategori: jest.fn(),
    destroyByIdAndKategori: jest.fn(),
    countSoalItems: jest.fn(),
    findPesertasByRuangs: jest.fn(),
    findRuangsByJadwal: jest.fn(),
    findPesertasWithSearch: jest.fn(),
    findMonitorPesertas: jest.fn(),
    findPesertaLogin: jest.fn(),
    findPesertaIdsByJadwal: jest.fn(),
    clearPesertaTokens: jest.fn(),
    createJadwal: jest.fn(),
    setJadwalSoals: jest.fn(),
    setJadwalPesertas: jest.fn(),
    setJadwalUsers: jest.fn(),
    addJadwalSoals: jest.fn(),
    addJadwalPesertas: jest.fn(),
    addJadwalUsers: jest.fn(),
    updateLoginEnd: jest.fn(),
    destroyLogin: jest.fn(),
  };
  return jest.fn(() => mocks);
});
jest.mock('../../models/JadwalModel', () => {
  const create = jest.fn();
  create._mockCreate = create;
  return create;
});
jest.mock('../../models/PesertaModel', () => ({}));
jest.mock('../../models/SoalModel', () => ({}));
jest.mock('../../models/UserModel', () => ({}));
jest.mock('../../models/JadwalKategoriModel', () => ({
  findOne: jest.fn().mockResolvedValue({ id: 'kat-1', sekolahId: 'sek-1' })
}));
jest.mock('../../models/MapelModel', () => ({}));
jest.mock('../../models/SoalItemModel', () => ({}));
jest.mock('../../models/PesertaLoginModel', () => ({}));
jest.mock('../../models/PesertaTestModel', () => ({}));
jest.mock('../../services/UjianService', () => ({
  flushExamToDb: jest.fn().mockResolvedValue(undefined)
}));

const JadwalKategori = require('../../models/JadwalKategoriModel');

const mockCommit = jest.fn();
const mockRollback = jest.fn();
jest.mock('../../configs/Database', () => ({
  transaction: jest.fn(() => Promise.resolve({ commit: mockCommit, rollback: mockRollback, LOCK: { UPDATE: 'UPDATE' } }))
}));
jest.mock('../../utils/RedisCache', () => ({
  cacheDel: jest.fn().mockResolvedValue(true),
  cacheSet: jest.fn().mockResolvedValue(true)
}));

const JadwalRepository = require('../../repositories/JadwalRepository');
const { cacheDel, cacheSet } = require('../../utils/RedisCache');
const { flushExamToDb } = require('../../services/UjianService');
const repo = new JadwalRepository();
const Jadwal = require('../../models/JadwalModel');

beforeEach(() => {
  jest.clearAllMocks();
  JadwalKategori.findOne.mockResolvedValue({ id: 'kat-1', sekolahId: 's1' });
});

describe('JadwalService.list', () => {
  test('returns operator paginated data', async () => {
    const expected = { totalItems: 1, datas: [{}], totalPages: 1, currentPage: 0 };
    repo.findAllPaginatedOperator.mockResolvedValue(expected);
    const result = await JadwalService.list({
      jadwalKategoryId: 'jk1',
      page: 0,
      size: 10,
      search: '',
      user: { id: 'u1', role: 'OPERATOR', sekolahId: 's1' }
    });
    expect(result).toEqual(expected);
    expect(repo.findAllPaginatedOperator).toHaveBeenCalled();
  });

  test('returns penilai paginated data', async () => {
    const expected = { totalItems: 1, datas: [{}], totalPages: 1, currentPage: 0 };
    repo.findAllPaginatedPenilai.mockResolvedValue(expected);
    const result = await JadwalService.list({
      jadwalKategoryId: 'jk1',
      page: 0,
      size: 10,
      search: '',
      user: { id: 'u1', role: 'PENILAI', sekolahId: 's1' }
    });
    expect(result).toEqual(expected);
    expect(repo.findAllPaginatedPenilai).toHaveBeenCalled();
  });

  test('SUPERADMIN uses operator path', async () => {
    const expected = { totalItems: 0, datas: [], totalPages: 0, currentPage: 0 };
    repo.findAllPaginatedOperator.mockResolvedValue(expected);
    const result = await JadwalService.list({
      jadwalKategoryId: 'jk1',
      page: 0,
      size: 10,
      search: '',
      user: { id: 'u1', role: 'SUPERADMIN', sekolahId: 's1' }
    });
    expect(repo.findAllPaginatedOperator).toHaveBeenCalled();
  });
});

describe('JadwalService.findOne', () => {
  test('returns jadwal by id and kategori', async () => {
    repo.findByIdAndKategori.mockResolvedValue({ id: 'j1' });
    const result = await JadwalService.findOne('j1', 'jk1');
    expect(result).toEqual({ id: 'j1' });
  });
});

describe('JadwalService.save', () => {
  test('returns error when required fields missing', async () => {
    const result = await JadwalService.save({ name: '', soals: [], ruangs: [], user: { sekolahId: 's1' } });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('creates new jadwal successfully', async () => {
    JadwalKategori.findOne.mockResolvedValue({ id: 'jk1', sekolahId: 's1' });
    repo.countSoalItems.mockResolvedValue(10);
    repo.findPesertasByRuangs.mockResolvedValue([{ id: 'p1' }]);
    const mockJadwal = { id: 'j-new' };
    repo.createJadwal.mockResolvedValue(mockJadwal);

    const result = await JadwalService.save({
      name: 'Test',
      desc: 'Desc',
      start: '2026-01-01',
      end: '2026-01-02',
      duration: 60,
      soal_count: 5,
      shuffle: false,
      show_score: true,
      strict_page: false,
      active: true,
      soals: [{ id: 's1' }],
      ruangs: [{ text: 'R1' }],
      penilais: [{ id: 'u1' }],
      jadwalKategoryId: 'jk1',
      user: { sekolahId: 's1', role: 'OPERATOR' }
    });
    expect(mockCommit).toHaveBeenCalled();
    expect(repo.createJadwal).toHaveBeenCalled();
    expect(repo.addJadwalPesertas).toHaveBeenCalledWith(mockJadwal, [{ id: 'p1' }], expect.any(Object));
    expect(repo.addJadwalSoals).toHaveBeenCalledWith(mockJadwal, ['s1'], expect.any(Object));
    expect(repo.addJadwalUsers).toHaveBeenCalledWith(mockJadwal, ['u1'], expect.any(Object));
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('rejects new jadwal when kategori not found for sekolah', async () => {
    JadwalKategori.findOne.mockResolvedValue(null);
    repo.countSoalItems.mockResolvedValue(10);

    const result = await JadwalService.save({
      name: 'Test',
      desc: 'Desc',
      start: '2026-01-01',
      end: '2026-01-02',
      duration: 60,
      soal_count: 5,
      shuffle: false,
      show_score: true,
      strict_page: false,
      active: true,
      soals: [{ id: 's1' }],
      ruangs: [{ text: 'R1' }],
      penilais: [{ id: 'u1' }],
      jadwalKategoryId: 'unknown-kat',
      user: { sekolahId: 's1', role: 'OPERATOR' }
    });
    expect(mockRollback).toHaveBeenCalled();
    expect(result).toEqual({ error: 'Kategori jadwal tidak ditemukan', status: 404 });
  });

  test('updates existing jadwal successfully', async () => {
    repo.countSoalItems.mockResolvedValue(10);
    repo.findPesertasByRuangs.mockResolvedValue([{ id: 'p1' }]);
    repo.updateByIdAndKategori.mockResolvedValue([1]);
    const mockJadwal = { id: 'j1' };
    repo.findByIdAndKategori.mockResolvedValue(mockJadwal);

    const result = await JadwalService.save({
      id: 'j1',
      name: 'Updated',
      desc: 'Desc',
      start: '2026-01-01',
      end: '2026-01-02',
      duration: 60,
      soal_count: 5,
      shuffle: false,
      show_score: true,
      strict_page: false,
      active: true,
      soals: [{ id: 's1' }],
      ruangs: [{ text: 'R1' }],
      penilais: [{ id: 'u1' }],
      jadwalKategoryId: 'jk1',
      user: { sekolahId: 's1', role: 'OPERATOR' }
    });
    expect(mockCommit).toHaveBeenCalled();
    expect(repo.setJadwalSoals).toHaveBeenCalledWith(mockJadwal, ['s1'], expect.any(Object));
    expect(repo.setJadwalPesertas).toHaveBeenCalledWith(mockJadwal, [{ id: 'p1' }], expect.any(Object));
    expect(repo.setJadwalUsers).toHaveBeenCalledWith(mockJadwal, ['u1'], expect.any(Object));
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('returns 404 when updating non-existent jadwal', async () => {
    repo.countSoalItems.mockResolvedValue(10);
    repo.findPesertasByRuangs.mockResolvedValue([]);
    repo.updateByIdAndKategori.mockResolvedValue([0]);
    repo.findByIdAndKategori.mockResolvedValue(null);

    const result = await JadwalService.save({
      id: 'j999',
      name: 'X',
      desc: '',
      start: '2026-01-01',
      end: '2026-01-02',
      duration: 60,
      soal_count: 5,
      soals: [{ id: 's1' }],
      ruangs: [{ text: 'R1' }],
      penilais: [{ id: 'u1' }],
      jadwalKategoryId: 'jk1',
      user: { sekolahId: 's1', role: 'PENILAI' }
    });
    expect(mockRollback).toHaveBeenCalled();
    expect(result).toEqual({ error: 'Data tidak ditemukan', status: 404 });
  });

  test('PENILAI update does not call setUsers', async () => {
    repo.countSoalItems.mockResolvedValue(10);
    repo.findPesertasByRuangs.mockResolvedValue([]);
    repo.updateByIdAndKategori.mockResolvedValue([1]);
    const mockJadwal = { id: 'j1' };
    repo.findByIdAndKategori.mockResolvedValue(mockJadwal);

    await JadwalService.save({
      id: 'j1',
      name: 'X',
      desc: '',
      start: '2026-01-01',
      end: '2026-01-02',
      duration: 60,
      soal_count: 5,
      soals: [{ id: 's1' }],
      ruangs: [{ text: 'R1' }],
      penilais: [{ id: 'u1' }],
      jadwalKategoryId: 'jk1',
      user: { sekolahId: 's1', role: 'PENILAI' }
    });
    expect(repo.setJadwalUsers).not.toHaveBeenCalled();
  });

  test('soal_count capped to actual count', async () => {
    repo.countSoalItems.mockResolvedValue(3);
    repo.findPesertasByRuangs.mockResolvedValue([]);
    const mockJadwal = { id: 'j-new' };
    repo.createJadwal.mockResolvedValue(mockJadwal);

    await JadwalService.save({
      name: 'Test',
      desc: '',
      start: '2026-01-01',
      end: '2026-01-02',
      duration: 60,
      soal_count: 10,
      soals: [{ id: 's1' }],
      ruangs: [{ text: 'R1' }],
      penilais: [{ id: 'u1' }],
      jadwalKategoryId: 'jk1',
      user: { sekolahId: 's1', role: 'OPERATOR' }
    });
    expect(repo.createJadwal).toHaveBeenCalledWith(
      expect.objectContaining({ soal_count: 3 }),
      expect.any(Object)
    );
  });

  test('rolls back on error', async () => {
    repo.countSoalItems.mockResolvedValue(10);
    repo.findPesertasByRuangs.mockRejectedValue(new Error('DB error'));
    await expect(JadwalService.save({
      name: 'Fail',
      desc: '',
      start: '2026-01-01',
      end: '2026-01-02',
      duration: 60,
      soal_count: 5,
      soals: [{ id: 's1' }],
      ruangs: [{ text: 'R1' }],
      penilais: [{ id: 'u1' }],
      jadwalKategoryId: 'jk1',
      user: { sekolahId: 's1' }
    })).rejects.toThrow('DB error');
    expect(mockRollback).toHaveBeenCalled();
  });
});

describe('JadwalService.remove', () => {
  test('destroys and returns success', async () => {
    repo.destroyByIdAndKategori.mockResolvedValue(1);
    const result = await JadwalService.remove('j1', 'jk1');
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 202 });
  });
});

describe('JadwalService.getRuangs', () => {
  test('returns ruang list', async () => {
    repo.findRuangsByJadwal.mockResolvedValue(['R1', 'R2']);
    const result = await JadwalService.getRuangs('j1', 's1');
    expect(result).toEqual(['R1', 'R2']);
  });
});


describe('JadwalService.monitor', () => {
  test('returns monitor data', async () => {
    const mockData = [{ username: 'p1' }];
    repo.findMonitorPesertas.mockResolvedValue(mockData);
    const result = await JadwalService.monitor('j1', 'R1', 'test');
    expect(result).toEqual(mockData);
  });
});

describe('JadwalService.stopUjian', () => {
  test('stops ujian successfully without revoking auth token', async () => {
    const mockLogin = { id: 'l1', pesertaId: 'p1', pesertum: { ruang: 'R1' } };
    repo.findPesertaLogin.mockResolvedValue(mockLogin);
    const result = await JadwalService.stopUjian('l1', 'j1', 's1');
    expect(flushExamToDb).toHaveBeenCalledWith('l1');
    expect(repo.updateLoginEnd).toHaveBeenCalledWith(mockLogin, expect.any(Object));
    expect(cacheSet).not.toHaveBeenCalledWith('auth:peserta:token:p1', '__REVOKED__', 300);
    expect(cacheDel).not.toHaveBeenCalledWith('auth:peserta:p1');
    expect(result).toEqual({ message: 'Ujian berhasil dihentikan', status: 202 });
  });

  test('returns 404 when login not found', async () => {
    repo.findPesertaLogin.mockResolvedValue(null);
    const result = await JadwalService.stopUjian('l999', 'j1', 's1');
    expect(result).toEqual({ error: 'Data tidak ditemukan', status: 404 });
  });
});

describe('JadwalService.resetUjian', () => {
  test('resets ujian successfully without revoking auth token', async () => {
    const mockLogin = { id: 'l1', pesertaId: 'p1', pesertum: { ruang: 'R1' } };
    repo.findPesertaLogin.mockResolvedValue(mockLogin);
    const result = await JadwalService.resetUjian('l1', 'j1', 's1');
    expect(repo.destroyLogin).toHaveBeenCalledWith(mockLogin, expect.any(Object));
    expect(cacheSet).not.toHaveBeenCalledWith('auth:peserta:token:p1', '__REVOKED__', 300);
    expect(cacheDel).not.toHaveBeenCalledWith('auth:peserta:p1');
    expect(result).toEqual({ message: 'Ujian berhasil direset', status: 202 });
  });

  test('returns 404 when login not found', async () => {
    repo.findPesertaLogin.mockResolvedValue(null);
    const result = await JadwalService.resetUjian('l999', 'j1', 's1');
    expect(result).toEqual({ error: 'Data tidak ditemukan', status: 404 });
  });
});

describe('JadwalService.resetLogin', () => {
  test('resets login tokens without clearing exam active keys', async () => {
    repo.findPesertaIdsByJadwal.mockResolvedValue(['p1', 'p2']);
    repo.clearPesertaTokens.mockResolvedValue([2]);
    const result = await JadwalService.resetLogin('j1', 's1');
    expect(repo.clearPesertaTokens).toHaveBeenCalledWith(['p1', 'p2'], 's1', expect.any(Object));
    expect(cacheSet).toHaveBeenCalledWith('auth:peserta:token:p1', '__REVOKED__', 300);
    expect(cacheSet).toHaveBeenCalledWith('auth:peserta:token:p2', '__REVOKED__', 300);
    expect(cacheDel).not.toHaveBeenCalledWith('exam:active:p1');
    expect(cacheDel).not.toHaveBeenCalledWith('exam:active:p2');
    expect(result).toEqual({ message: 'Data login berhasil direset', status: 202 });
  });
});
