// Unit tests for SoalService
const SoalService = require('../../services/SoalService');

jest.mock('../../repositories/SoalRepository', () => {
  const mocks = {
    findAllPaginated: jest.fn(),
    findAllPaginatedByUser: jest.fn(),
    findByIdAndKategori: jest.fn(),
    updateByIdAndKategori: jest.fn(),
    createForKategori: jest.fn(),
    destroyByIdAndKategori: jest.fn(),
  };
  return jest.fn(() => mocks);
});
jest.mock('../../models/SoalModel', () => ({}));
jest.mock('../../models/SoalItemModel', () => ({}));
jest.mock('../../models/MapelModel', () => ({}));
jest.mock('../../models/SoalKategoriModel', () => ({}));
jest.mock('../../models/UserModel', () => ({
  findByPk: jest.fn(),
}));
jest.mock('../../utils/StorageUsage', () => ({
  syncSekolahStorageUsedBytes: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('fs', () => ({
  existsSync: jest.fn().mockReturnValue(false),
  rmSync: jest.fn(),
}));

const SoalRepository = require('../../repositories/SoalRepository');
const repo = new SoalRepository();
const { syncSekolahStorageUsedBytes } = require('../../utils/StorageUsage');
const UserModel = require('../../models/UserModel');

beforeEach(() => jest.clearAllMocks());

describe('SoalService.list', () => {
  const baseParams = { katId: 'k1', page: 0, size: 10, search: 'test' };

  test('OPERATOR gets all soals', async () => {
    const expected = { totalItems: 2, datas: [{ id: '1' }, { id: '2' }], totalPages: 1, currentPage: 0 };
    repo.findAllPaginated.mockResolvedValue(expected);

    const result = await SoalService.list({
      user: { role: 'OPERATOR', id: 'u1', sekolahId: 'sk1' },
      ...baseParams
    });

    expect(repo.findAllPaginated).toHaveBeenCalledWith({ katId: 'k1', search: 'test', page: 0, size: 10 });
    expect(result).toEqual(expected);
  });

  test('SUPERADMIN gets all soals (operator-like)', async () => {
    const expected = { totalItems: 0, datas: [], totalPages: 0, currentPage: 0 };
    repo.findAllPaginated.mockResolvedValue(expected);

    await SoalService.list({
      user: { role: 'SUPERADMIN', id: 'u1' },
      ...baseParams
    });

    expect(repo.findAllPaginated).toHaveBeenCalled();
    expect(repo.findAllPaginatedByUser).not.toHaveBeenCalled();
  });

  test('PENILAI gets only own soals', async () => {
    const expected = { totalItems: 1, datas: [{ id: '3' }], totalPages: 1, currentPage: 0 };
    repo.findAllPaginatedByUser.mockResolvedValue(expected);

    const result = await SoalService.list({
      user: { role: 'PENILAI', id: 'u2' },
      ...baseParams
    });

    expect(repo.findAllPaginatedByUser).toHaveBeenCalledWith({
      katId: 'k1', userId: 'u2', search: 'test', page: 0, size: 10
    });
    expect(repo.findAllPaginated).not.toHaveBeenCalled();
    expect(result).toEqual(expected);
  });
});

describe('SoalService.findOne', () => {
  test('returns soal by id and katId', async () => {
    const soal = { id: '1', name: 'Soal 1' };
    repo.findByIdAndKategori.mockResolvedValue(soal);

    const result = await SoalService.findOne('1', 'k1');
    expect(repo.findByIdAndKategori).toHaveBeenCalledWith('1', 'k1', { sekolahId: undefined });
    expect(result).toEqual(soal);
  });

  test('returns null when not found', async () => {
    repo.findByIdAndKategori.mockResolvedValue(null);
    const result = await SoalService.findOne('xxx', 'k1');
    expect(result).toBeNull();
  });
});

describe('SoalService.save', () => {
  test('returns error when name is missing', async () => {
    const result = await SoalService.save({ name: '', mapelId: 'm1', user: { role: 'OPERATOR' } });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
    expect(repo.createForKategori).not.toHaveBeenCalled();
  });

  test('returns error when mapelId is missing', async () => {
    const result = await SoalService.save({ name: 'Test', mapelId: '', user: { role: 'OPERATOR' } });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('creates new soal for OPERATOR with userId', async () => {
    repo.createForKategori.mockResolvedValue({ id: 'new-1' });
    UserModel.findByPk.mockResolvedValue({ id: 'u5', sekolahId: 'sk1' });
    const result = await SoalService.save({
      katId: 'k1', name: 'Soal Baru', desc: 'Desc', mapelId: 'm1', userId: 'u5',
      user: { role: 'OPERATOR', id: 'u1', sekolahId: 'sk1' }
    });
    expect(repo.createForKategori).toHaveBeenCalledWith(
      { name: 'Soal Baru', desc: 'Desc', mapelId: 'm1', userId: 'u5' }, 'k1'
    );
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('creates new soal for OPERATOR with empty userId sets null', async () => {
    repo.createForKategori.mockResolvedValue({ id: 'new-2' });
    const result = await SoalService.save({
      katId: 'k1', name: 'Soal', desc: '', mapelId: 'm1', userId: '',
      user: { role: 'OPERATOR', id: 'u1', sekolahId: 'sk1' }
    });
    expect(repo.createForKategori).toHaveBeenCalledWith(
      { name: 'Soal', desc: '', mapelId: 'm1', userId: null }, 'k1'
    );
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('creates new soal for PENILAI uses own userId', async () => {
    repo.createForKategori.mockResolvedValue({ id: 'new-3' });
    const result = await SoalService.save({
      katId: 'k1', name: 'Soal', desc: '', mapelId: 'm1', userId: 'ignored',
      user: { role: 'PENILAI', id: 'u2' }
    });
    expect(repo.createForKategori).toHaveBeenCalledWith(
      { name: 'Soal', desc: '', mapelId: 'm1', userId: 'u2' }, 'k1'
    );
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('updates existing soal for OPERATOR', async () => {
    repo.updateByIdAndKategori.mockResolvedValue([1]);
    UserModel.findByPk.mockResolvedValue({ id: 'u5', sekolahId: 'sk1' });
    const result = await SoalService.save({
      id: 's1', katId: 'k1', name: 'Updated', desc: 'Desc', mapelId: 'm1', userId: 'u5',
      user: { role: 'OPERATOR', id: 'u1', sekolahId: 'sk1' }
    });
    expect(repo.updateByIdAndKategori).toHaveBeenCalledWith('s1', 'k1', {
      name: 'Updated', desc: 'Desc', mapelId: 'm1', userId: 'u5'
    });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('updates existing soal for non-operator uses own userId', async () => {
    repo.updateByIdAndKategori.mockResolvedValue([1]);
    const result = await SoalService.save({
      id: 's1', katId: 'k1', name: 'Updated', desc: 'Desc', mapelId: 'm1', userId: 'ignored',
      user: { role: 'PENILAI', id: 'u2' }
    });
    expect(repo.updateByIdAndKategori).toHaveBeenCalledWith('s1', 'k1', {
      name: 'Updated', desc: 'Desc', mapelId: 'm1', userId: 'u2'
    });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });
});

describe('SoalService.remove', () => {
  test('destroys soal and syncs storage', async () => {
    repo.destroyByIdAndKategori.mockResolvedValue(1);

    const result = await SoalService.remove('s1', 'k1', 'sch1');
    expect(repo.destroyByIdAndKategori).toHaveBeenCalledWith('s1', 'k1');
    expect(syncSekolahStorageUsedBytes).toHaveBeenCalledWith('sch1');
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 202 });
  });
});
