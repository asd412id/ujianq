const PenilaiService = require('../../services/PenilaiService');

jest.mock('../../repositories/PenilaiRepository', () => {
  const mocks = {
    findAllPaginatedHidePassword: jest.fn(),
    findPenilaiByIdAndSekolah: jest.fn(),
    findByEmail: jest.fn(),
    updateByIdAndSekolah: jest.fn(),
    findPenilaiRawByIdAndSekolah: jest.fn(),
    createPenilai: jest.fn(),
    destroyByIdAndSekolah: jest.fn(),
  };
  return jest.fn(() => mocks);
});
jest.mock('../../models/UserModel', () => ({}));
jest.mock('../../models/MapelModel', () => ({}));

const PenilaiRepository = require('../../repositories/PenilaiRepository');
const repo = new PenilaiRepository();

beforeEach(() => jest.clearAllMocks());

describe('PenilaiService.list', () => {
  test('returns paginated penilais', async () => {
    const expected = { totalItems: 1, datas: [{}], totalPages: 1, currentPage: 0 };
    repo.findAllPaginatedHidePassword.mockResolvedValue(expected);
    const result = await PenilaiService.list({ sekolahId: 's1', page: 0, size: 10, search: '' });
    expect(result).toEqual(expected);
  });
});

describe('PenilaiService.findOne', () => {
  test('returns penilai by id', async () => {
    repo.findPenilaiByIdAndSekolah.mockResolvedValue({ id: 'u1' });
    const result = await PenilaiService.findOne('u1', 's1');
    expect(result).toEqual({ id: 'u1' });
  });
});

describe('PenilaiService.save', () => {
  const base = {
    name: 'Penilai A', email: 'a@test.com', password: 'pass',
    confirm_password: 'pass', mapels: [{ id: 'm1' }], sekolahId: 's1'
  };

  test('returns error on duplicate email', async () => {
    repo.findByEmail.mockResolvedValue({ id: 'other' });
    const result = await PenilaiService.save(base);
    expect(result).toEqual({ error: `Email "a@test.com" sudah digunakan`, status: 406 });
  });

  test('returns error on password mismatch', async () => {
    repo.findByEmail.mockResolvedValue(null);
    const result = await PenilaiService.save({ ...base, confirm_password: 'wrong' });
    expect(result).toEqual({ error: 'Perulangan password tidak benar', status: 406 });
  });

  test('creates new penilai', async () => {
    repo.findByEmail.mockResolvedValue(null);
    const mockPenilai = { addMapels: jest.fn() };
    repo.createPenilai.mockResolvedValue(mockPenilai);

    const result = await PenilaiService.save(base);
    expect(repo.createPenilai).toHaveBeenCalledWith({
      name: 'Penilai A', email: 'a@test.com', password: 'pass', role: 'PENILAI', sekolahId: 's1'
    });
    expect(mockPenilai.addMapels).toHaveBeenCalledWith(['m1']);
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('returns error when creating without required fields', async () => {
    repo.findByEmail.mockResolvedValue(null);
    const result = await PenilaiService.save({ ...base, name: '' });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('updates existing penilai', async () => {
    repo.findByEmail.mockResolvedValue(null);
    const mockPenilai = { setMapels: jest.fn() };
    repo.updateByIdAndSekolah.mockResolvedValue([1]);
    repo.findPenilaiRawByIdAndSekolah.mockResolvedValue(mockPenilai);

    const result = await PenilaiService.save({ ...base, id: 'u1', password: '', confirm_password: '' });
    expect(repo.updateByIdAndSekolah).toHaveBeenCalledWith('u1', 's1', { name: 'Penilai A', email: 'a@test.com' });
    expect(mockPenilai.setMapels).toHaveBeenCalledWith(['m1']);
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('returns 404 when updating non-existent', async () => {
    repo.findByEmail.mockResolvedValue(null);
    repo.updateByIdAndSekolah.mockResolvedValue([0]);
    repo.findPenilaiRawByIdAndSekolah.mockResolvedValue(null);

    const result = await PenilaiService.save({ ...base, id: 'u999' });
    expect(result).toEqual({ error: 'Data tidak ditemukan', status: 404 });
  });

  test('includes password in update when provided', async () => {
    repo.findByEmail.mockResolvedValue(null);
    const mockPenilai = { setMapels: jest.fn() };
    repo.updateByIdAndSekolah.mockResolvedValue([1]);
    repo.findPenilaiRawByIdAndSekolah.mockResolvedValue(mockPenilai);

    await PenilaiService.save({ ...base, id: 'u1' });
    expect(repo.updateByIdAndSekolah).toHaveBeenCalledWith('u1', 's1', {
      name: 'Penilai A', email: 'a@test.com', password: 'pass'
    });
  });
});

describe('PenilaiService.remove', () => {
  test('returns success when destroyed', async () => {
    repo.destroyByIdAndSekolah.mockResolvedValue(1);
    const result = await PenilaiService.remove('u1', 's1');
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 202 });
  });

  test('returns error when nothing destroyed', async () => {
    repo.destroyByIdAndSekolah.mockResolvedValue(0);
    const result = await PenilaiService.remove('u999', 's1');
    expect(result).toEqual({ error: 'Data gagal dihapus', status: 500 });
  });
});
