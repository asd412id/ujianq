// Unit tests for PesertaService
const PesertaService = require('../../services/PesertaService');

// Mock dependencies
jest.mock('../../repositories/PesertaRepository', () => {
  const mocks = {
    findAllPaginated: jest.fn(),
    findByIdAndSekolah: jest.fn(),
    findByUsernameInSekolah: jest.fn(),
    updateByIdAndSekolah: jest.fn(),
    createForSekolah: jest.fn(),
    destroyByIdAndSekolah: jest.fn(),
    destroyAllBySekolah: jest.fn(),
    destroyByRuangAndSekolah: jest.fn(),
    findDistinctRuangs: jest.fn(),
    findByRuangAndSekolah: jest.fn(),
    findByUsernameExact: jest.fn(),
    updateById: jest.fn(),
    resetTokenById: jest.fn(),
    resetAllTokensBySekolah: jest.fn(),
    findAllByUsernamesInSekolah: jest.fn(),
    findAll: jest.fn(),
  };
  return jest.fn(() => mocks);
});
jest.mock('../../models/PesertaModel.js', () => ({}));
jest.mock('../../models/SekolahModel.js', () => ({}));
jest.mock('../../utils/RedisCache', () => ({
  cacheDel: jest.fn().mockResolvedValue(true),
  cacheSet: jest.fn().mockResolvedValue(true)
}));

const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };

const PesertaRepository = require('../../repositories/PesertaRepository');
const { cacheDel, cacheSet } = require('../../utils/RedisCache');
const repo = new PesertaRepository();
repo.model = {
  sequelize: {
    transaction: jest.fn().mockResolvedValue(mockTransaction),
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockTransaction.commit.mockReset();
  mockTransaction.rollback.mockReset();
  repo.model.sequelize.transaction.mockResolvedValue(mockTransaction);
});

describe('PesertaService.list', () => {
  test('returns paginated pesertas', async () => {
    const expected = { totalItems: 1, datas: [{ id: '1' }], totalPages: 1, currentPage: 0 };
    repo.findAllPaginated.mockResolvedValue(expected);

    const result = await PesertaService.list({ sekolahId: 's1', page: 0, size: 10, search: 'test' });
    expect(repo.findAllPaginated).toHaveBeenCalledWith({ sekolahId: 's1', page: 0, size: 10, search: 'test' });
    expect(result).toEqual({ data: expected, status: 200 });
  });
});

describe('PesertaService.findOne', () => {
  test('returns peserta by id and sekolahId', async () => {
    const peserta = { id: '1', name: 'Student A' };
    repo.findByIdAndSekolah.mockResolvedValue(peserta);

    const result = await PesertaService.findOne('1', 's1');
    expect(repo.findByIdAndSekolah).toHaveBeenCalledWith('1', 's1');
    expect(result).toEqual({ data: peserta, status: 200 });
  });

  test('returns null when not found', async () => {
    repo.findByIdAndSekolah.mockResolvedValue(null);
    const result = await PesertaService.findOne('xxx', 's1');
    expect(result).toEqual({ data: null, status: 200 });
  });
});

describe('PesertaService.save', () => {
  test('returns error when username is duplicate', async () => {
    repo.findByUsernameInSekolah.mockResolvedValue({ id: 'existing' });

    const result = await PesertaService.save({
      id: null,
      name: 'Student',
      username: 'dup',
      password: 'pass',
      sekolahId: 's1'
    });
    expect(result).toEqual({ error: 'Username "dup" sudah digunakan', status: 406 });
  });

  test('returns error when creating without required fields', async () => {
    repo.findByUsernameInSekolah.mockResolvedValue(null);

    const result = await PesertaService.save({
      id: null,
      name: 'Student',
      username: 'user1',
      password: '',
      sekolahId: 's1'
    });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('returns error when updating without name', async () => {
    repo.findByUsernameInSekolah.mockResolvedValue(null);

    const result = await PesertaService.save({
      id: '1',
      name: '',
      username: 'user1',
      sekolahId: 's1'
    });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('creates new peserta successfully', async () => {
    repo.findByUsernameInSekolah.mockResolvedValue(null);
    repo.createForSekolah.mockResolvedValue({ id: 'new-1' });

    const result = await PesertaService.save({
      id: null,
      name: 'Student',
      jk: 'L',
      username: 'user1',
      password: 'pass123',
      ruang: 'A1',
      sekolahId: 's1'
    });
    expect(repo.createForSekolah).toHaveBeenCalledWith({
      name: 'Student',
      jk: 'L',
      username: 'user1',
      password: 'pass123',
      password_plain: 'pass123',
      ruang: 'A1',
      sekolahId: 's1'
    });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('updates existing peserta without password', async () => {
    repo.findByUsernameInSekolah.mockResolvedValue(null);
    repo.updateByIdAndSekolah.mockResolvedValue([1]);

    const result = await PesertaService.save({
      id: '1',
      name: 'Student Updated',
      username: 'user1',
      ruang: 'B2',
      sekolahId: 's1'
    });
    expect(repo.updateByIdAndSekolah).toHaveBeenCalledWith('1', 's1', {
      name: 'Student Updated',
      username: 'user1',
      ruang: 'B2'
    });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('updates existing peserta with password', async () => {
    repo.findByUsernameInSekolah.mockResolvedValue(null);
    repo.updateByIdAndSekolah.mockResolvedValue([1]);

    const result = await PesertaService.save({
      id: '1',
      name: 'Student',
      username: 'user1',
      password: 'newpass',
      ruang: 'A1',
      sekolahId: 's1'
    });
    expect(repo.updateByIdAndSekolah).toHaveBeenCalledWith('1', 's1', {
      name: 'Student',
      username: 'user1',
      ruang: 'A1',
      password: 'newpass',
      password_plain: 'newpass'
    });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });
});

describe('PesertaService.remove', () => {
  test('destroys single peserta', async () => {
    repo.destroyByIdAndSekolah.mockResolvedValue(1);

    const result = await PesertaService.remove({ id: '1', sekolahId: 's1' });
    expect(repo.destroyByIdAndSekolah).toHaveBeenCalledWith('1', 's1');
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 202 });
  });

  test('destroys all pesertas', async () => {
    repo.destroyAllBySekolah.mockResolvedValue(5);

    const result = await PesertaService.remove({ id: 'all', sekolahId: 's1' });
    expect(repo.destroyAllBySekolah).toHaveBeenCalledWith('s1');
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 202 });
  });

  test('destroys pesertas by ruang', async () => {
    repo.destroyByRuangAndSekolah.mockResolvedValue(3);

    const result = await PesertaService.remove({ id: 'all', sekolahId: 's1', ruang: 'A1' });
    expect(repo.destroyByRuangAndSekolah).toHaveBeenCalledWith('A1', 's1');
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 202 });
  });

  test('returns error when nothing destroyed', async () => {
    repo.destroyByIdAndSekolah.mockResolvedValue(0);

    const result = await PesertaService.remove({ id: '999', sekolahId: 's1' });
    expect(result).toEqual({ error: 'Data gagal dihapus', status: 500 });
  });
});

describe('PesertaService.importExcel', () => {
  test('returns message when array is empty', async () => {
    const result = await PesertaService.importExcel([], 's1');
    expect(result).toEqual({ message: 'Tidak ada data yang diimpor', status: 200 });
  });

  test('returns message when input is not array', async () => {
    const result = await PesertaService.importExcel(null, 's1');
    expect(result).toEqual({ message: 'Tidak ada data yang diimpor', status: 200 });
  });

  test('imports new pesertas', async () => {
    repo.findAllByUsernamesInSekolah.mockResolvedValue([]);
    repo.createForSekolah.mockResolvedValue({ id: 'new' });

    const data = [
      { username: 'user1', name: 'Student 1', jk: 'L', password: 'pass1', ruang: 'A1' }
    ];
    const result = await PesertaService.importExcel(data, 's1');
    expect(repo.createForSekolah).toHaveBeenCalled();
    expect(cacheSet).not.toHaveBeenCalledWith('auth:peserta:token:new', '__REVOKED__', 300);
    expect(result).toEqual({ message: '1 data berhasil diimpor', status: 201 });
  });

  test('updates existing pesertas in same sekolah', async () => {
    repo.findAllByUsernamesInSekolah.mockResolvedValue([{ id: 'existing', username: 'user1', sekolahId: 's1' }]);
    repo.updateById.mockResolvedValue([1]);

    const data = [
      { username: 'user1', name: 'Updated', jk: 'P', password: 'pass1', ruang: 'B1' }
    ];
    const result = await PesertaService.importExcel(data, 's1');
    expect(repo.updateById).toHaveBeenCalled();
    expect(cacheDel).toHaveBeenCalledWith('auth:peserta:existing');
    expect(cacheSet).toHaveBeenCalledWith('auth:peserta:token:existing', '__REVOKED__', 300);
    expect(result).toEqual({ message: '1 data berhasil diimpor', status: 201 });
  });

  test('creates new peserta when username not found in sekolah', async () => {
    repo.findAllByUsernamesInSekolah.mockResolvedValue([]);
    repo.createForSekolah.mockResolvedValue({});

    const data = [
      { username: 'user1', name: 'Student', jk: 'L', password: 'pass1', ruang: 'A1' }
    ];
    const result = await PesertaService.importExcel(data, 's1');
    expect(repo.createForSekolah).toHaveBeenCalled();
    expect(result).toEqual({ message: '1 data berhasil diimpor', status: 201 });
  });

  test('skips entries with empty required fields', async () => {
    const data = [
      { username: '', name: 'NoUsername', jk: 'L', password: 'pass1', ruang: 'A1' },
      { username: 'user1', name: '', jk: 'L', password: 'pass1', ruang: 'A1' },
      { username: 'user2', name: 'Valid', jk: 'L', password: '', ruang: 'A1' }
    ];
    const result = await PesertaService.importExcel(data, 's1');
    expect(result).toEqual({ message: 'Tidak ada data valid yang diimpor', status: 200 });
  });
});

describe('PesertaService.getRuangs', () => {
  test('returns distinct ruangs', async () => {
    repo.findDistinctRuangs.mockResolvedValue(['A1', 'A2', 'B1']);

    const result = await PesertaService.getRuangs('s1');
    expect(repo.findDistinctRuangs).toHaveBeenCalledWith('s1');
    expect(result).toEqual({ data: ['A1', 'A2', 'B1'], status: 200 });
  });
});

describe('PesertaService.getPesertasByRuang', () => {
  test('returns pesertas by ruang', async () => {
    const pesertas = [{ id: '1', name: 'Student' }];
    repo.findByRuangAndSekolah.mockResolvedValue(pesertas);

    const result = await PesertaService.getPesertasByRuang('A1', 's1');
    expect(repo.findByRuangAndSekolah).toHaveBeenCalledWith('A1', 's1', { includePasswordPlain: true });
    expect(result).toEqual({ data: pesertas, status: 200 });
  });
});

describe('PesertaService.resetLogin', () => {
  test('returns error when peserta not found', async () => {
    repo.findByIdAndSekolah.mockResolvedValue(null);

    const result = await PesertaService.resetLogin('xxx', 's1');
    expect(result).toEqual({ error: 'Data peserta tidak ditemukan', status: 404 });
  });

  test('resets login successfully', async () => {
    const peserta = { id: '1', name: 'Student A', sekolahId: 's1' };
    repo.findByIdAndSekolah.mockResolvedValue(peserta);
    repo.resetTokenById.mockResolvedValue(peserta);

    const result = await PesertaService.resetLogin('1', 's1');
    expect(repo.findByIdAndSekolah).toHaveBeenCalledWith('1', 's1');
    expect(repo.resetTokenById).toHaveBeenCalledWith('1');
    expect(cacheDel).toHaveBeenCalledWith('auth:peserta:1');
    expect(cacheSet).toHaveBeenCalledWith('auth:peserta:token:1', '__REVOKED__', 300);
    expect(cacheDel).not.toHaveBeenCalledWith('exam:active:1');
    expect(result).toEqual({ message: 'Data login Student A berhasil direset', status: 202 });
  });
});

describe('PesertaService.resetAll', () => {
  test('resets all tokens', async () => {
    repo.resetAllTokensBySekolah.mockResolvedValue([10]);
    repo.findAll.mockResolvedValue([{ id: 'p1' }, { id: 'p2' }]);

    const result = await PesertaService.resetAll('s1');
    expect(repo.resetAllTokensBySekolah).toHaveBeenCalledWith('s1');
    expect(repo.findAll).toHaveBeenCalledWith({ where: { sekolahId: 's1' }, attributes: ['id'], raw: true });
    expect(cacheSet).toHaveBeenCalledWith('auth:peserta:token:p1', '__REVOKED__', 300);
    expect(cacheSet).toHaveBeenCalledWith('auth:peserta:token:p2', '__REVOKED__', 300);
    expect(result).toEqual({ message: 'Semua data login berhasil direset', status: 202 });
  });
});
