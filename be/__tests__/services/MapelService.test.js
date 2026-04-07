// Unit tests for MapelService
const MapelService = require('../../services/MapelService');

// Mock dependencies
jest.mock('../../repositories/MapelRepository', () => {
  const mocks = {
    findAllPaginated: jest.fn(),
    findAllPaginatedByUser: jest.fn(),
    findByIdAndSekolah: jest.fn(),
    updateByIdAndSekolah: jest.fn(),
    createForSekolah: jest.fn(),
    destroyByIdAndSekolah: jest.fn(),
  };
  return jest.fn(() => mocks);
});
jest.mock('../../models/MapelModel', () => ({}));
jest.mock('../../models/UserModel', () => ({}));

const MapelRepository = require('../../repositories/MapelRepository');
const repo = new MapelRepository();

beforeEach(() => jest.clearAllMocks());

describe('MapelService.list', () => {
  const baseParams = { page: 0, size: 10, search: 'math' };

  test('OPERATOR gets all mapels', async () => {
    const expected = { totalItems: 1, datas: [{ id: '1' }], totalPages: 1, currentPage: 0 };
    repo.findAllPaginated.mockResolvedValue(expected);

    const result = await MapelService.list({
      user: { role: 'OPERATOR', sekolahId: 's1', id: 'u1' },
      ...baseParams
    });

    expect(repo.findAllPaginated).toHaveBeenCalledWith({ sekolahId: 's1', search: 'math', page: 0, size: 10 });
    expect(result).toEqual(expected);
  });

  test('SUPERADMIN gets all mapels (operator-like)', async () => {
    const expected = { totalItems: 0, datas: [], totalPages: 0, currentPage: 0 };
    repo.findAllPaginated.mockResolvedValue(expected);

    const result = await MapelService.list({
      user: { role: 'SUPERADMIN', sekolahId: 's1', id: 'u1' },
      ...baseParams
    });

    expect(repo.findAllPaginated).toHaveBeenCalled();
    expect(repo.findAllPaginatedByUser).not.toHaveBeenCalled();
  });

  test('GURU gets only own mapels', async () => {
    const expected = { totalItems: 1, datas: [{ id: '2' }], totalPages: 1, currentPage: 0 };
    repo.findAllPaginatedByUser.mockResolvedValue(expected);

    const result = await MapelService.list({
      user: { role: 'GURU', sekolahId: 's1', id: 'u2' },
      ...baseParams
    });

    expect(repo.findAllPaginatedByUser).toHaveBeenCalledWith({
      sekolahId: 's1', userId: 'u2', search: 'math', page: 0, size: 10
    });
    expect(repo.findAllPaginated).not.toHaveBeenCalled();
    expect(result).toEqual(expected);
  });
});

describe('MapelService.findOne', () => {
  test('returns mapel by id and sekolahId', async () => {
    const mapel = { id: '1', name: 'Math' };
    repo.findByIdAndSekolah.mockResolvedValue(mapel);

    const result = await MapelService.findOne('1', 's1');
    expect(repo.findByIdAndSekolah).toHaveBeenCalledWith('1', 's1');
    expect(result).toEqual(mapel);
  });

  test('returns null when not found', async () => {
    repo.findByIdAndSekolah.mockResolvedValue(null);
    const result = await MapelService.findOne('xxx', 's1');
    expect(result).toBeNull();
  });
});

describe('MapelService.save', () => {
  test('returns error when name is missing', async () => {
    const result = await MapelService.save({ id: null, name: '', desc: 'test', sekolahId: 's1' });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
    expect(repo.createForSekolah).not.toHaveBeenCalled();
    expect(repo.updateByIdAndSekolah).not.toHaveBeenCalled();
  });

  test('returns error when name is undefined', async () => {
    const result = await MapelService.save({ sekolahId: 's1' });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('creates new mapel when no id', async () => {
    repo.createForSekolah.mockResolvedValue({ id: 'new-1' });
    const result = await MapelService.save({ name: 'Math', desc: 'Mathematics', sekolahId: 's1' });
    expect(repo.createForSekolah).toHaveBeenCalledWith({ name: 'Math', desc: 'Mathematics' }, 's1');
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('updates existing mapel when id present', async () => {
    repo.updateByIdAndSekolah.mockResolvedValue([1]);
    const result = await MapelService.save({ id: '1', name: 'Math2', desc: 'Updated', sekolahId: 's1' });
    expect(repo.updateByIdAndSekolah).toHaveBeenCalledWith('1', 's1', { name: 'Math2', desc: 'Updated' });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });
});

describe('MapelService.remove', () => {
  test('destroys mapel and returns success', async () => {
    repo.destroyByIdAndSekolah.mockResolvedValue(1);
    const result = await MapelService.remove('1', 's1');
    expect(repo.destroyByIdAndSekolah).toHaveBeenCalledWith('1', 's1');
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 202 });
  });
});
