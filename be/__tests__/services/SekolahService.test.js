// Unit tests for SekolahService
const SekolahService = require('../../services/SekolahService');

jest.mock('../../repositories/SekolahRepository', () => {
  const mocks = {
    findById: jest.fn(),
    findByIdWithStorage: jest.fn(),
    updateSekolah: jest.fn(),
    countMapel: jest.fn(),
    countPenilai: jest.fn(),
    countPeserta: jest.fn(),
    countSoalAll: jest.fn(),
    countSoalByUser: jest.fn(),
    countJadwalAll: jest.fn(),
    countJadwalByUser: jest.fn(),
  };
  return jest.fn(() => mocks);
});
jest.mock('../../models/SekolahModel', () => ({}));
jest.mock('../../models/MapelModel', () => ({}));
jest.mock('../../models/UserModel', () => ({}));
jest.mock('../../models/PesertaModel', () => ({}));
jest.mock('../../models/SoalModel', () => ({}));
jest.mock('../../models/SoalKategoriModel', () => ({}));
jest.mock('../../models/JadwalModel', () => ({}));
jest.mock('../../models/JadwalKategoriModel', () => ({}));
jest.mock('../../utils/StorageUsage', () => ({
  assertSekolahStorageQuota: jest.fn().mockResolvedValue(undefined),
  applySekolahStorageDelta: jest.fn().mockResolvedValue(undefined),
  getFileSizeSafe: jest.fn().mockReturnValue(0),
  isWithin: jest.fn().mockReturnValue(false),
}));

const SekolahRepository = require('../../repositories/SekolahRepository');
const repo = new SekolahRepository();

beforeEach(() => jest.clearAllMocks());

describe('SekolahService.getData', () => {
  test('returns sekolah by id', async () => {
    const sekolah = { id: 's1', name: 'Sekolah A' };
    repo.findById.mockResolvedValue(sekolah);

    const result = await SekolahService.getData('s1');
    expect(repo.findById).toHaveBeenCalledWith('s1');
    expect(result).toEqual(sekolah);
  });
});

describe('SekolahService.update', () => {
  test('returns error when name is missing', async () => {
    const result = await SekolahService.update({ sekolahId: 's1', name: '', opt: null, files: null });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('returns error when sekolah not found', async () => {
    repo.findById.mockResolvedValue(null);
    const result = await SekolahService.update({ sekolahId: 's1', name: 'Test', opt: null, files: null });
    expect(result).toEqual({ error: 'Data sekolah tidak ditemukan', status: 406 });
  });

  test('updates sekolah without file upload', async () => {
    const sekolah = { id: 's1', opt: { kop: '/assets/kop/old.jpg' }, update: jest.fn().mockResolvedValue(true) };
    repo.findById.mockResolvedValue(sekolah);
    repo.updateSekolah.mockResolvedValue(true);

    const result = await SekolahService.update({
      sekolahId: 's1',
      name: 'Sekolah Updated',
      opt: JSON.stringify({ opt: 'value', address: 'addr' }),
      files: null
    });

    expect(repo.updateSekolah).toHaveBeenCalledWith(sekolah, {
      name: 'Sekolah Updated',
      opt: { opt: 'value', address: 'addr', kop: '/assets/kop/old.jpg' }
    });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 202 });
  });

  test('returns error when update fails', async () => {
    const sekolah = { id: 's1', opt: null };
    repo.findById.mockResolvedValue(sekolah);
    repo.updateSekolah.mockResolvedValue(false);

    const result = await SekolahService.update({
      sekolahId: 's1',
      name: 'Test',
      opt: null,
      files: null
    });

    expect(result).toEqual({ error: 'Data gagal disimpan', status: 500 });
  });

  test('returns error when kop file too large', async () => {
    const sekolah = { id: 's1', opt: null };
    repo.findById.mockResolvedValue(sekolah);

    const result = await SekolahService.update({
      sekolahId: 's1',
      name: 'Test',
      opt: null,
      files: { kop: { name: 'test.jpg', size: 3 * 1024 * 1024 } }
    });

    expect(result).toEqual({ error: 'File kop tidak boleh lebih dari 2MB', status: 406 });
  });

  test('returns error when kop has invalid extension', async () => {
    const sekolah = { id: 's1', opt: null };
    repo.findById.mockResolvedValue(sekolah);

    const result = await SekolahService.update({
      sekolahId: 's1',
      name: 'Test',
      opt: null,
      files: { kop: { name: 'test.pdf', size: 1024 } }
    });

    expect(result).toEqual({ error: 'File kop hanya boleh berekstensi jpg, jpeg, atau png', status: 406 });
  });

  test('returns error when kop key missing from files', async () => {
    const sekolah = { id: 's1', opt: null };
    repo.findById.mockResolvedValue(sekolah);

    const result = await SekolahService.update({
      sekolahId: 's1',
      name: 'Test',
      opt: null,
      files: { other: {} }
    });

    expect(result).toEqual({ error: 'File kop tidak ditemukan', status: 406 });
  });
});

describe('SekolahService.getStatus', () => {
  test('OPERATOR gets all counts', async () => {
    const sekolah = { maxStorageBytes: 1000000, storageUsedBytes: 500000 };
    repo.findByIdWithStorage.mockResolvedValue(sekolah);
    repo.countMapel.mockResolvedValue(5);
    repo.countPenilai.mockResolvedValue(3);
    repo.countPeserta.mockResolvedValue(100);
    repo.countSoalAll.mockResolvedValue(50);
    repo.countJadwalAll.mockResolvedValue(10);

    const result = await SekolahService.getStatus({
      user: { role: 'OPERATOR', sekolahId: 's1', id: 'u1' }
    });

    expect(repo.countSoalAll).toHaveBeenCalledWith('s1');
    expect(repo.countJadwalAll).toHaveBeenCalledWith('s1');
    expect(repo.countSoalByUser).not.toHaveBeenCalled();
    expect(repo.countJadwalByUser).not.toHaveBeenCalled();
    expect(result).toEqual({
      data: {
        mapel: 5,
        penilai: 3,
        peserta: 100,
        soal: 50,
        jadwal: 10,
        maxStorageBytes: 1000000,
        storageUsedBytes: 500000
      }
    });
  });

  test('PENILAI gets user-scoped soal/jadwal counts', async () => {
    const sekolah = { maxStorageBytes: 500000, storageUsedBytes: 100000 };
    repo.findByIdWithStorage.mockResolvedValue(sekolah);
    repo.countMapel.mockResolvedValue(2);
    repo.countPenilai.mockResolvedValue(1);
    repo.countPeserta.mockResolvedValue(50);
    repo.countSoalByUser.mockResolvedValue(20);
    repo.countJadwalByUser.mockResolvedValue(5);

    const result = await SekolahService.getStatus({
      user: { role: 'PENILAI', sekolahId: 's1', id: 'u2' }
    });

    expect(repo.countSoalByUser).toHaveBeenCalledWith('s1', 'u2');
    expect(repo.countJadwalByUser).toHaveBeenCalledWith('s1', 'u2');
    expect(repo.countSoalAll).not.toHaveBeenCalled();
    expect(repo.countJadwalAll).not.toHaveBeenCalled();
    expect(result.data.soal).toBe(20);
    expect(result.data.jadwal).toBe(5);
  });

  test('handles null sekolah gracefully', async () => {
    repo.findByIdWithStorage.mockResolvedValue(null);
    repo.countMapel.mockResolvedValue(0);
    repo.countPenilai.mockResolvedValue(0);
    repo.countPeserta.mockResolvedValue(0);
    repo.countSoalAll.mockResolvedValue(0);
    repo.countJadwalAll.mockResolvedValue(0);

    const result = await SekolahService.getStatus({
      user: { role: 'OPERATOR', sekolahId: 's1', id: 'u1' }
    });

    expect(result.data.maxStorageBytes).toBe(0);
    expect(result.data.storageUsedBytes).toBe(0);
  });
});
