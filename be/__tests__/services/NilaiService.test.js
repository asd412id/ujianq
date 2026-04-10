const NilaiService = require('../../services/NilaiService');

jest.mock('../../repositories/NilaiRepository', () => {
  const mocks = {
    findLoginWithDetails: jest.fn(),
    findLoginBySekolah: jest.fn(),
    findPesertaTestsByIdsWithOwnership: jest.fn(),
    findNilaiByJadwalAndRuang: jest.fn(),
    updateInstance: jest.fn(),
  };
  return jest.fn(() => mocks);
});
jest.mock('../../models/PesertaLoginModel', () => ({}));
jest.mock('../../models/PesertaModel', () => ({}));
jest.mock('../../models/JadwalModel', () => ({}));
jest.mock('../../models/PesertaTestModel', () => ({}));
jest.mock('../../models/SoalItemModel', () => ({}));

const mockCommit = jest.fn();
const mockRollback = jest.fn();
jest.mock('../../configs/Database', () => ({
  transaction: jest.fn(() => Promise.resolve({ commit: mockCommit, rollback: mockRollback }))
}));

const NilaiRepository = require('../../repositories/NilaiRepository');
const repo = new NilaiRepository();

beforeEach(() => jest.clearAllMocks());

describe('NilaiService.getNilais', () => {
  test('returns login details', async () => {
    const login = { id: 'l1', peserta: {} };
    repo.findLoginWithDetails.mockResolvedValue(login);
    const result = await NilaiService.getNilais('l1', 's1');
    expect(result).toEqual({ data: login, status: 200 });
  });

  test('returns 404 when login not found', async () => {
    repo.findLoginWithDetails.mockResolvedValue(null);
    const result = await NilaiService.getNilais('xxx', 's1');
    expect(result).toEqual({ error: 'Data tidak ditemukan', status: 404 });
  });
});

describe('NilaiService.setNilai', () => {
  test('returns no-change when data empty', async () => {
    const result = await NilaiService.setNilai({}, 'l1', 's1');
    expect(result).toEqual({ message: 'Tidak ada perubahan nilai', status: 200 });
  });

  test('returns 404 when login not found', async () => {
    repo.findLoginBySekolah.mockResolvedValue(null);
    const result = await NilaiService.setNilai({ t1: '80' }, 'l1', 's1');
    expect(result).toEqual({ error: 'Data tidak ditemukan', status: 404 });
  });

  test('updates nilai for valid tests', async () => {
    const mockLogin = { id: 'l1' };
    const mockPtest = { id: 't1' };
    repo.findLoginBySekolah.mockResolvedValue(mockLogin);
    repo.findPesertaTestsByIdsWithOwnership.mockResolvedValue([mockPtest]);

    const result = await NilaiService.setNilai({ t1: '80.555' }, 'l1', 's1');
    expect(repo.updateInstance).toHaveBeenCalledWith(mockPtest, { nilai: 80.56 }, expect.any(Object));
    expect(repo.updateInstance).toHaveBeenCalledWith(mockLogin, { checked: true }, expect.any(Object));
    expect(mockCommit).toHaveBeenCalled();
    expect(result).toEqual({ message: 'Nilai berhasil diupdate', status: 200 });
  });

  test('skips non-owned tests', async () => {
    const mockLogin = { id: 'l1' };
    repo.findLoginBySekolah.mockResolvedValue(mockLogin);
    repo.findPesertaTestsByIdsWithOwnership.mockResolvedValue([]);

    const result = await NilaiService.setNilai({ t1: '50' }, 'l1', 's1');
    expect(repo.updateInstance).toHaveBeenCalledWith(mockLogin, { checked: true }, expect.any(Object));
    expect(result.message).toBe('Nilai berhasil diupdate');
  });

  test('handles non-numeric values as 0', async () => {
    const mockLogin = { id: 'l1' };
    const mockPtest = { id: 't1' };
    repo.findLoginBySekolah.mockResolvedValue(mockLogin);
    repo.findPesertaTestsByIdsWithOwnership.mockResolvedValue([mockPtest]);

    await NilaiService.setNilai({ t1: 'abc' }, 'l1', 's1');
    expect(repo.updateInstance).toHaveBeenCalledWith(mockPtest, { nilai: 0 }, expect.any(Object));
  });

  test('rolls back on error', async () => {
    const mockLogin = { id: 'l1' };
    repo.findLoginBySekolah.mockResolvedValue(mockLogin);
    repo.updateInstance.mockRejectedValueOnce(new Error('DB error'));
    repo.findPesertaTestsByIdsWithOwnership.mockResolvedValue([]);

    await expect(NilaiService.setNilai({ t1: '50' }, 'l1', 's1')).rejects.toThrow('DB error');
    expect(mockRollback).toHaveBeenCalled();
  });
});

describe('NilaiService.getNilaiByJadwal', () => {
  test('returns data by jadwal and ruang', async () => {
    const data = [{ id: 'p1' }];
    repo.findNilaiByJadwalAndRuang.mockResolvedValue(data);
    const result = await NilaiService.getNilaiByJadwal('j1', 'A');
    expect(result).toEqual(data);
  });
});
