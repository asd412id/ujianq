// Unit tests for SuperadminUserService
const SuperadminUserService = require('../../services/SuperadminUserService');

// Mock dependencies
jest.mock('../../repositories/SuperadminUserRepository', () => {
  const mocks = {
    findAllPaginated: jest.fn(),
    findByEmail: jest.fn(),
    findByEmailExcluding: jest.fn(),
    findSekolahById: jest.fn(),
    createUser: jest.fn(),
    findByPkWithSekolah: jest.fn(),
    findByPk: jest.fn(),
    destroyInstance: jest.fn(),
    updateInstance: jest.fn(),
  };
  return jest.fn(() => mocks);
});
jest.mock('../../models/UserModel.js', () => ({}));
jest.mock('../../models/SekolahModel.js', () => ({}));
jest.mock('is-email', () => jest.fn((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)));

const SuperadminUserRepository = require('../../repositories/SuperadminUserRepository');
const repo = new SuperadminUserRepository();

beforeEach(() => jest.clearAllMocks());

describe('SuperadminUserService.list', () => {
  test('returns paginated users', async () => {
    const expected = { totalItems: 2, datas: [{ id: '1' }, { id: '2' }], totalPages: 1, currentPage: 0 };
    repo.findAllPaginated.mockResolvedValue(expected);

    const result = await SuperadminUserService.list({ page: 0, size: 10, search: 'test' });
    expect(repo.findAllPaginated).toHaveBeenCalledWith({ page: 0, size: 10, search: 'test' });
    expect(result).toEqual({ data: expected, status: 200 });
  });
});

describe('SuperadminUserService.createUser', () => {
  const validPayload = {
    name: 'John',
    email: 'john@test.com',
    role: 'OPERATOR',
    sekolahId: 's1',
    password: 'pass123',
    confirm_password: 'pass123'
  };

  test('returns error when required fields missing', async () => {
    const result = await SuperadminUserService.createUser({ name: 'John' });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('returns error for invalid email', async () => {
    const result = await SuperadminUserService.createUser({
      ...validPayload,
      email: 'not-an-email'
    });
    expect(result).toEqual({ error: 'Email tidak valid', status: 406 });
  });

  test('returns error for invalid role', async () => {
    const result = await SuperadminUserService.createUser({
      ...validPayload,
      role: 'ADMIN'
    });
    expect(result).toEqual({ error: 'Role tidak valid', status: 406 });
  });

  test('returns error when passwords do not match', async () => {
    const result = await SuperadminUserService.createUser({
      ...validPayload,
      confirm_password: 'different'
    });
    expect(result).toEqual({ error: 'Perulangan password tidak benar', status: 406 });
  });

  test('returns error when email already exists', async () => {
    repo.findByEmail.mockResolvedValue({ id: 'existing' });

    const result = await SuperadminUserService.createUser(validPayload);
    expect(result).toEqual({ error: 'Email "john@test.com" sudah digunakan', status: 406 });
  });

  test('returns error when sekolah not found', async () => {
    repo.findByEmail.mockResolvedValue(null);
    repo.findSekolahById.mockResolvedValue(null);

    const result = await SuperadminUserService.createUser(validPayload);
    expect(result).toEqual({ error: 'Sekolah tidak valid', status: 406 });
  });

  test('creates user successfully', async () => {
    repo.findByEmail.mockResolvedValue(null);
    repo.findSekolahById.mockResolvedValue({ id: 's1' });
    repo.createUser.mockResolvedValue({ id: 'new-1' });
    const userData = { id: 'new-1', name: 'John', email: 'john@test.com' };
    repo.findByPkWithSekolah.mockResolvedValue(userData);

    const result = await SuperadminUserService.createUser(validPayload);
    expect(result).toEqual({
      data: userData,
      message: 'Data berhasil disimpan',
      status: 201
    });
    expect(repo.createUser).toHaveBeenCalledWith({
      name: 'John',
      email: 'john@test.com',
      role: 'OPERATOR',
      sekolahId: 's1',
      password: 'pass123'
    });
  });

  test('creates user without sekolahId', async () => {
    repo.findByEmail.mockResolvedValue(null);
    repo.createUser.mockResolvedValue({ id: 'new-2' });
    repo.findByPkWithSekolah.mockResolvedValue({ id: 'new-2' });

    const result = await SuperadminUserService.createUser({
      ...validPayload,
      sekolahId: null
    });
    expect(result.status).toBe(201);
    expect(repo.createUser).toHaveBeenCalledWith(expect.objectContaining({ sekolahId: null }));
  });
});

describe('SuperadminUserService.deleteUser', () => {
  test('returns error when id is missing', async () => {
    const result = await SuperadminUserService.deleteUser(null);
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('returns error when user not found', async () => {
    repo.findByPk.mockResolvedValue(null);
    const result = await SuperadminUserService.deleteUser('non-existent');
    expect(result).toEqual({ error: 'Data tidak ditemukan', status: 404 });
  });

  test('returns error when trying to delete SUPERADMIN', async () => {
    repo.findByPk.mockResolvedValue({ id: '1', role: 'SUPERADMIN' });
    const result = await SuperadminUserService.deleteUser('1');
    expect(result).toEqual({ error: 'Tidak dapat menghapus user superadmin', status: 406 });
  });

  test('deletes user successfully', async () => {
    const mockUser = { id: '1', role: 'OPERATOR' };
    repo.findByPk.mockResolvedValue(mockUser);
    repo.destroyInstance.mockResolvedValue();

    const result = await SuperadminUserService.deleteUser('1');
    expect(repo.destroyInstance).toHaveBeenCalledWith(mockUser);
    expect(result).toEqual({ message: 'Data berhasil dihapus', status: 200 });
  });
});

describe('SuperadminUserService.updateUser', () => {
  const validPayload = {
    id: '1',
    name: 'John Updated',
    email: 'john@test.com',
    role: 'OPERATOR',
    sekolahId: 's1',
    password: null,
    confirm_password: null
  };

  test('returns error when id is missing', async () => {
    const result = await SuperadminUserService.updateUser({ ...validPayload, id: null });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('returns error when required fields missing', async () => {
    const result = await SuperadminUserService.updateUser({ id: '1', name: '', email: 'test@test.com', role: 'OPERATOR' });
    expect(result).toEqual({ error: 'Data yang dikirim tidak lengkap', status: 406 });
  });

  test('returns error for invalid email', async () => {
    const result = await SuperadminUserService.updateUser({ ...validPayload, email: 'bad' });
    expect(result).toEqual({ error: 'Email tidak valid', status: 406 });
  });

  test('returns error for invalid role', async () => {
    const result = await SuperadminUserService.updateUser({ ...validPayload, role: 'ADMIN' });
    expect(result).toEqual({ error: 'Role tidak valid', status: 406 });
  });

  test('returns error when user not found', async () => {
    repo.findByPk.mockResolvedValue(null);
    const result = await SuperadminUserService.updateUser(validPayload);
    expect(result).toEqual({ error: 'Data tidak ditemukan', status: 404 });
  });

  test('returns error when trying to edit SUPERADMIN', async () => {
    repo.findByPk.mockResolvedValue({ id: '1', role: 'SUPERADMIN' });
    const result = await SuperadminUserService.updateUser(validPayload);
    expect(result).toEqual({ error: 'Tidak dapat mengubah user superadmin', status: 406 });
  });

  test('returns error when email is taken by another user', async () => {
    repo.findByPk.mockResolvedValue({ id: '1', role: 'OPERATOR' });
    repo.findByEmailExcluding.mockResolvedValue({ id: '2' });

    const result = await SuperadminUserService.updateUser(validPayload);
    expect(result).toEqual({ error: 'Email "john@test.com" sudah digunakan', status: 406 });
  });

  test('returns error when password mismatch on update', async () => {
    repo.findByPk.mockResolvedValue({ id: '1', role: 'OPERATOR' });
    repo.findByEmailExcluding.mockResolvedValue(null);
    repo.findSekolahById.mockResolvedValue({ id: 's1' });

    const result = await SuperadminUserService.updateUser({
      ...validPayload,
      password: 'new',
      confirm_password: 'different'
    });
    expect(result).toEqual({ error: 'Perulangan password tidak benar', status: 406 });
  });

  test('returns error when sekolah not found', async () => {
    repo.findByPk.mockResolvedValue({ id: '1', role: 'OPERATOR' });
    repo.findByEmailExcluding.mockResolvedValue(null);
    repo.findSekolahById.mockResolvedValue(null);

    const result = await SuperadminUserService.updateUser(validPayload);
    expect(result).toEqual({ error: 'Sekolah tidak valid', status: 406 });
  });

  test('updates user successfully without password change', async () => {
    const mockUser = { id: '1', role: 'OPERATOR' };
    repo.findByPk.mockResolvedValue(mockUser);
    repo.findByEmailExcluding.mockResolvedValue(null);
    repo.findSekolahById.mockResolvedValue({ id: 's1' });
    repo.updateInstance.mockResolvedValue();
    const updatedUser = { id: '1', name: 'John Updated' };
    repo.findByPkWithSekolah.mockResolvedValue(updatedUser);

    const result = await SuperadminUserService.updateUser(validPayload);
    expect(repo.updateInstance).toHaveBeenCalledWith(mockUser, {
      name: 'John Updated',
      email: 'john@test.com',
      role: 'OPERATOR',
      sekolahId: 's1'
    });
    expect(result).toEqual({
      data: updatedUser,
      message: 'Data berhasil disimpan',
      status: 201
    });
  });

  test('updates user with password change', async () => {
    const mockUser = { id: '1', role: 'OPERATOR' };
    repo.findByPk.mockResolvedValue(mockUser);
    repo.findByEmailExcluding.mockResolvedValue(null);
    repo.findSekolahById.mockResolvedValue({ id: 's1' });
    repo.updateInstance.mockResolvedValue();
    repo.findByPkWithSekolah.mockResolvedValue({ id: '1' });

    const result = await SuperadminUserService.updateUser({
      ...validPayload,
      password: 'newpass',
      confirm_password: 'newpass'
    });
    expect(repo.updateInstance).toHaveBeenCalledWith(mockUser, expect.objectContaining({
      password: 'newpass'
    }));
    expect(result.status).toBe(201);
  });
});
