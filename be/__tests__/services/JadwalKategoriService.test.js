const JadwalKategoriService = require('../../services/JadwalKategoriService');

jest.mock('../../repositories/JadwalKategoriRepository', () => {
  const mocks = {
    findAllPaginated: jest.fn(),
    findByIdAndSekolah: jest.fn(),
    updateByIdAndSekolah: jest.fn(),
    createForSekolah: jest.fn(),
    destroyByIdAndSekolah: jest.fn(),
    setSoalKategories: jest.fn(),
    addSoalKategories: jest.fn(),
  };
  return jest.fn(() => mocks);
});
jest.mock('../../models/JadwalKategoriModel', () => ({}));
jest.mock('../../models/JadwalModel', () => ({}));
jest.mock('../../models/SoalKategoriModel', () => ({}));

const mockCommit = jest.fn();
const mockRollback = jest.fn();
jest.mock('../../configs/Database', () => ({
  transaction: jest.fn(() => Promise.resolve({ commit: mockCommit, rollback: mockRollback }))
}));

const JadwalKategoriRepository = require('../../repositories/JadwalKategoriRepository');
const repo = new JadwalKategoriRepository();

beforeEach(() => jest.clearAllMocks());

describe('JadwalKategoriService.list', () => {
  test('returns paginated data', async () => {
    const expected = { totalItems: 1, datas: [{}], totalPages: 1, currentPage: 0 };
    repo.findAllPaginated.mockResolvedValue(expected);
    const result = await JadwalKategoriService.list({ sekolahId: 's1', page: 0, size: 10, search: '' });
    expect(result).toEqual(expected);
  });
});

describe('JadwalKategoriService.findOne', () => {
  test('returns item by id', async () => {
    repo.findByIdAndSekolah.mockResolvedValue({ id: 'jk1' });
    const result = await JadwalKategoriService.findOne('jk1', 's1');
    expect(result).toEqual({ id: 'jk1' });
  });
});

describe('JadwalKategoriService.save', () => {
  test('returns error when name missing', async () => {
    const result = await JadwalKategoriService.save({ name: '', sekolahId: 's1' });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('creates new with soal_kategories', async () => {
    const mockJk = { id: 'jk-new' };
    repo.createForSekolah.mockResolvedValue(mockJk);
    const result = await JadwalKategoriService.save({
      name: 'JK1', desc: 'd', soal_kategories: [{ id: 'sk1' }], sekolahId: 's1'
    });
    expect(repo.createForSekolah).toHaveBeenCalled();
    expect(repo.addSoalKategories).toHaveBeenCalledWith(mockJk, ['sk1'], expect.any(Object));
    expect(mockCommit).toHaveBeenCalled();
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('updates existing with soal_kategories', async () => {
    const mockJk = { id: 'jk1' };
    repo.updateByIdAndSekolah.mockResolvedValue([1]);
    repo.findByIdAndSekolah.mockResolvedValue(mockJk);
    const result = await JadwalKategoriService.save({
      id: 'jk1', name: 'Updated', desc: 'd', soal_kategories: [{ id: 'sk2' }], sekolahId: 's1'
    });
    expect(repo.updateByIdAndSekolah).toHaveBeenCalled();
    expect(repo.setSoalKategories).toHaveBeenCalledWith(mockJk, ['sk2'], expect.any(Object));
    expect(mockCommit).toHaveBeenCalled();
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('returns 404 when updating non-existent', async () => {
    repo.updateByIdAndSekolah.mockResolvedValue([0]);
    repo.findByIdAndSekolah.mockResolvedValue(null);
    const result = await JadwalKategoriService.save({
      id: 'jk999', name: 'X', sekolahId: 's1'
    });
    expect(mockRollback).toHaveBeenCalled();
    expect(result).toEqual({ error: 'Data tidak ditemukan', status: 404 });
  });

  test('rolls back on error', async () => {
    repo.createForSekolah.mockRejectedValue(new Error('DB error'));
    await expect(JadwalKategoriService.save({
      name: 'Fail', sekolahId: 's1'
    })).rejects.toThrow('DB error');
    expect(mockRollback).toHaveBeenCalled();
  });
});

describe('JadwalKategoriService.remove', () => {
  test('destroys and returns success', async () => {
    repo.destroyByIdAndSekolah.mockResolvedValue(1);
    const result = await JadwalKategoriService.remove('jk1', 's1');
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 202 });
  });
});
