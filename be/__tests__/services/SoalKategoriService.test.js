// Unit tests for SoalKategoriService
const SoalKategoriService = require('../../services/SoalKategoriService');

jest.mock('../../repositories/SoalKategoriRepository', () => {
  const mocks = {
    findAllPaginated: jest.fn(),
    findByIdAndSekolah: jest.fn(),
    updateByIdAndSekolah: jest.fn(),
    createForSekolah: jest.fn(),
    destroyByIdAndSekolah: jest.fn(),
    findSoalsByKategoriId: jest.fn(),
  };
  return jest.fn(() => mocks);
});
jest.mock('../../models/SoalKategoriModel', () => ({}));
jest.mock('../../models/SoalModel', () => ({}));
jest.mock('../../utils/StorageUsage', () => ({
  syncSekolahStorageUsedBytes: jest.fn().mockResolvedValue()
}));
jest.mock('fs', () => ({
  existsSync: jest.fn(),
  rmSync: jest.fn()
}));

const SoalKategoriRepository = require('../../repositories/SoalKategoriRepository');
const { syncSekolahStorageUsedBytes } = require('../../utils/StorageUsage');
const { existsSync, rmSync } = require('fs');
const repo = new SoalKategoriRepository();

beforeEach(() => jest.clearAllMocks());

describe('SoalKategoriService.list', () => {
  test('returns paginated soal kategoris', async () => {
    const expected = { totalItems: 2, datas: [{}, {}], totalPages: 1, currentPage: 0 };
    repo.findAllPaginated.mockResolvedValue(expected);

    const result = await SoalKategoriService.list({ sekolahId: 's1', page: 0, size: 10, search: '' });
    expect(repo.findAllPaginated).toHaveBeenCalledWith({ sekolahId: 's1', search: '', page: 0, size: 10 });
    expect(result).toEqual(expected);
  });
});

describe('SoalKategoriService.findOne', () => {
  test('returns item by id and sekolahId', async () => {
    const item = { id: 'k1', name: 'Kategori A' };
    repo.findByIdAndSekolah.mockResolvedValue(item);
    const result = await SoalKategoriService.findOne('k1', 's1');
    expect(result).toEqual(item);
  });

  test('returns null when not found', async () => {
    repo.findByIdAndSekolah.mockResolvedValue(null);
    const result = await SoalKategoriService.findOne('xxx', 's1');
    expect(result).toBeNull();
  });
});

describe('SoalKategoriService.save', () => {
  test('returns error when name missing', async () => {
    const result = await SoalKategoriService.save({ name: '', sekolahId: 's1' });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('creates new kategori when no id', async () => {
    repo.createForSekolah.mockResolvedValue({ id: 'k2' });
    const result = await SoalKategoriService.save({ name: 'Kat B', desc: 'desc', sekolahId: 's1' });
    expect(repo.createForSekolah).toHaveBeenCalledWith({ name: 'Kat B', desc: 'desc' }, 's1');
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('updates existing when id present', async () => {
    repo.updateByIdAndSekolah.mockResolvedValue([1]);
    const result = await SoalKategoriService.save({ id: 'k1', name: 'Updated', desc: 'new', sekolahId: 's1' });
    expect(repo.updateByIdAndSekolah).toHaveBeenCalledWith('k1', 's1', { name: 'Updated', desc: 'new' });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });
});

describe('SoalKategoriService.remove', () => {
  test('removes kategori, cleans asset dirs, syncs storage', async () => {
    const soals = [{ id: 'soal1' }, { id: 'soal2' }];
    repo.findSoalsByKategoriId.mockResolvedValue(soals);
    existsSync.mockReturnValue(true);
    repo.destroyByIdAndSekolah.mockResolvedValue(1);

    const origEnv = process.env.APP_ASSETS_PATH;
    process.env.APP_ASSETS_PATH = '/data';

    const result = await SoalKategoriService.remove('k1', 's1');

    expect(repo.findSoalsByKategoriId).toHaveBeenCalledWith('k1', 's1');
    expect(rmSync).toHaveBeenCalledTimes(2);
    expect(repo.destroyByIdAndSekolah).toHaveBeenCalledWith('k1', 's1');
    expect(syncSekolahStorageUsedBytes).toHaveBeenCalledWith('s1');
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 202 });

    process.env.APP_ASSETS_PATH = origEnv;
  });

  test('skips asset cleanup when no APP_ASSETS_PATH', async () => {
    repo.findSoalsByKategoriId.mockResolvedValue([{ id: 'soal1' }]);
    repo.destroyByIdAndSekolah.mockResolvedValue(1);

    const origEnv = process.env.APP_ASSETS_PATH;
    delete process.env.APP_ASSETS_PATH;

    const result = await SoalKategoriService.remove('k1', 's1');

    expect(rmSync).not.toHaveBeenCalled();
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 202 });

    process.env.APP_ASSETS_PATH = origEnv;
  });

  test('skips cleanup when no soals found', async () => {
    repo.findSoalsByKategoriId.mockResolvedValue([]);
    repo.destroyByIdAndSekolah.mockResolvedValue(1);

    process.env.APP_ASSETS_PATH = '/data';
    const result = await SoalKategoriService.remove('k1', 's1');
    expect(rmSync).not.toHaveBeenCalled();
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 202 });
    delete process.env.APP_ASSETS_PATH;
  });
});
