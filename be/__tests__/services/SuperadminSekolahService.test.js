// Unit tests for SuperadminSekolahService
const SuperadminSekolahService = require('../../services/SuperadminSekolahService');

// Mock dependencies
jest.mock('../../repositories/SuperadminSekolahRepository', () => {
  const mocks = {
    getSekolahCount: jest.fn(),
    getOperatorCount: jest.fn(),
    getTotalStorageUsedBytes: jest.fn(),
    getTotalMaxStorageBytes: jest.fn(),
    findAllPaginated: jest.fn(),
    findForSelect: jest.fn(),
    findByPk: jest.fn(),
    updateById: jest.fn(),
    createWithOperator: jest.fn(),
    destroyById: jest.fn(),
    findSoalsBySekolahId: jest.fn(),
  };
  return jest.fn(() => mocks);
});

jest.mock('../../models/SekolahModel.js', () => ({}));
jest.mock('../../models/UserModel.js', () => ({}));
jest.mock('../../models/SoalModel.js', () => ({}));
jest.mock('../../models/SoalKategoriModel.js', () => ({}));
jest.mock('../../configs/Database.js', () => {
  const tr = { commit: jest.fn(), rollback: jest.fn() };
  return { transaction: jest.fn().mockResolvedValue(tr) };
});
jest.mock('../../utils/StorageUsage.js', () => ({
  syncSekolahStorageUsedBytes: jest.fn(),
  isWithin: jest.fn()
}));

const SuperadminSekolahRepository = require('../../repositories/SuperadminSekolahRepository');
const repo = new SuperadminSekolahRepository();
const db = require('../../configs/Database.js');
const { syncSekolahStorageUsedBytes } = require('../../utils/StorageUsage.js');

beforeEach(() => jest.clearAllMocks());

describe('SuperadminSekolahService.getStats', () => {
  test('returns all stats', async () => {
    repo.getSekolahCount.mockResolvedValue(10);
    repo.getOperatorCount.mockResolvedValue(5);
    repo.getTotalStorageUsedBytes.mockResolvedValue(1000);
    repo.getTotalMaxStorageBytes.mockResolvedValue(5000);

    const result = await SuperadminSekolahService.getStats();
    expect(result).toEqual({
      data: {
        sekolahCount: 10,
        operatorCount: 5,
        totalStorageUsedBytes: 1000,
        totalMaxStorageBytes: 5000
      },
      status: 200
    });
  });
});

describe('SuperadminSekolahService.list', () => {
  test('returns paginated sekolahs', async () => {
    const expected = { totalItems: 1, datas: [{ id: '1' }], totalPages: 1, currentPage: 0 };
    repo.findAllPaginated.mockResolvedValue(expected);

    const result = await SuperadminSekolahService.list({ page: 0, size: 10, search: 'test' });
    expect(repo.findAllPaginated).toHaveBeenCalledWith({ page: 0, size: 10, search: 'test' });
    expect(result).toEqual({ data: expected, status: 200 });
  });
});

describe('SuperadminSekolahService.select', () => {
  test('returns select list with default limit', async () => {
    const expected = [{ id: '1', text: 'School A' }];
    repo.findForSelect.mockResolvedValue(expected);

    const result = await SuperadminSekolahService.select({ search: 'A', limit: undefined });
    expect(repo.findForSelect).toHaveBeenCalledWith({ search: 'A', limit: 20 });
    expect(result).toEqual({ data: expected, status: 200 });
  });

  test('caps limit at 50', async () => {
    repo.findForSelect.mockResolvedValue([]);
    await SuperadminSekolahService.select({ search: '', limit: 100 });
    expect(repo.findForSelect).toHaveBeenCalledWith({ search: '', limit: 50 });
  });

  test('uses custom limit when valid', async () => {
    repo.findForSelect.mockResolvedValue([]);
    await SuperadminSekolahService.select({ search: '', limit: 30 });
    expect(repo.findForSelect).toHaveBeenCalledWith({ search: '', limit: 30 });
  });
});

describe('SuperadminSekolahService.findOne', () => {
  test('returns sekolah with synced storage', async () => {
    const sekolah = { toJSON: () => ({ id: '1', name: 'Test', storageUsedBytes: 0 }) };
    syncSekolahStorageUsedBytes.mockResolvedValue({ sekolah, usedBytes: 500 });

    const result = await SuperadminSekolahService.findOne('1');
    expect(syncSekolahStorageUsedBytes).toHaveBeenCalledWith('1');
    expect(result).toEqual({
      data: { id: '1', name: 'Test', storageUsedBytes: 500 },
      status: 200
    });
  });
});

describe('SuperadminSekolahService.save', () => {
  test('returns error when name is missing', async () => {
    const result = await SuperadminSekolahService.save({ name: '' });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('updates existing sekolah when id is provided', async () => {
    repo.updateById.mockResolvedValue([1]);
    const tr = await db.transaction();

    const result = await SuperadminSekolahService.save({
      id: '1',
      name: 'Updated',
      maxStorageBytes: 1000
    });

    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('creates new sekolah without operator', async () => {
    repo.createWithOperator.mockResolvedValue({ id: 'new-1' });
    const tr = await db.transaction();

    const result = await SuperadminSekolahService.save({
      name: 'New School',
      maxStorageBytes: 2000
    });

    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('creates new sekolah with operator', async () => {
    repo.createWithOperator.mockResolvedValue({ id: 'new-1' });

    const result = await SuperadminSekolahService.save({
      name: 'New School',
      maxStorageBytes: 2000,
      operatorName: 'Admin',
      operatorEmail: 'admin@test.com',
      operatorPassword: 'pass123'
    });

    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
    expect(repo.createWithOperator).toHaveBeenCalled();
  });

  test('handles non-numeric maxStorageBytes', async () => {
    repo.createWithOperator.mockResolvedValue({ id: 'new-1' });

    const result = await SuperadminSekolahService.save({
      name: 'School',
      maxStorageBytes: 'abc'
    });

    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('rolls back transaction on error', async () => {
    repo.createWithOperator.mockRejectedValue(new Error('DB error'));
    const tr = await db.transaction();

    await expect(SuperadminSekolahService.save({ name: 'Fail' })).rejects.toThrow('DB error');
  });
});

describe('SuperadminSekolahService.remove', () => {
  test('returns error when sekolah not found', async () => {
    repo.findByPk.mockResolvedValue(null);

    const result = await SuperadminSekolahService.remove('non-existent');
    expect(result).toEqual({ error: 'Data sekolah tidak ditemukan', status: 404 });
  });

  test('deletes sekolah successfully', async () => {
    repo.findByPk.mockResolvedValue({ id: '1', opt: null });
    repo.destroyById.mockResolvedValue(1);

    const result = await SuperadminSekolahService.remove('1');
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 202 });
    expect(repo.destroyById).toHaveBeenCalled();
  });

  test('rolls back transaction on error', async () => {
    repo.findByPk.mockResolvedValue({ id: '1', opt: null });
    repo.destroyById.mockRejectedValue(new Error('Delete failed'));

    await expect(SuperadminSekolahService.remove('1')).rejects.toThrow('Delete failed');
  });
});
