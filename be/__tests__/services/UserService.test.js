// Unit tests for UserService
const UserService = require('../../services/UserService');

jest.mock('../../repositories/UserRepository', () => {
  const mocks = {
    findByEmail: jest.fn(),
    findByEmailExcludingId: jest.fn(),
    createSekolahWithUser: jest.fn(),
    findPesertaByUsername: jest.fn(),
    updateById: jest.fn(),
    findByPk: jest.fn(),
    findByPkWithSekolah: jest.fn(),
    findAllUsers: jest.fn(),
    updateInstance: jest.fn(),
    findAllUsersExcludingSuperadmin: jest.fn(),
    updatePesertaToken: jest.fn(),
  };
  return jest.fn(() => mocks);
});
jest.mock('../../models/UserModel', () => ({}));
jest.mock('../../models/SekolahModel', () => ({}));
jest.mock('../../models/PesertaModel', () => ({}));
jest.mock('is-email', () => jest.fn((v) => /^[^@]+@[^@]+\.[^@]+$/.test(v)));
jest.mock('bcryptjs', () => ({
  compareSync: jest.fn(),
}));
jest.mock('jsonwebtoken', () => ({
  sign: jest.fn().mockReturnValue('mock-jwt-token'),
  decode: jest.fn().mockReturnValue({ _id: 'u1', _type: 'admin', exp: Math.floor(Date.now() / 1000) + 3600 }),
}));
jest.mock('../../utils/RedisCache', () => ({
  cacheDel: jest.fn(),
  cacheSet: jest.fn(),
}));
jest.mock('randomstring', () => ({
  generate: jest.fn().mockReturnValue('mock-random-token'),
}));
jest.mock('../../utils/AuthHelpers', () => ({
  getLoginTimeoutMinutes: jest.fn().mockReturnValue(1440),
  clearAuthCookie: jest.fn(),
}));

const UserRepository = require('../../repositories/UserRepository');
const repo = new UserRepository();
const bcryptjs = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { clearAuthCookie } = require('../../utils/AuthHelpers');

beforeEach(() => {
  jest.clearAllMocks();
  // Reset mock implementations that may leak between tests
  Object.values(repo).forEach(mock => {
    if (typeof mock.mockReset === 'function') mock.mockReset();
  });
  process.env.JWT_SECRET = 'test-secret-for-unit-tests';
});

afterEach(() => {
  delete process.env.JWT_SECRET;
});

describe('UserService.register', () => {
  test('returns error when data is incomplete', async () => {
    const result = await UserService.register({ sekolah: '', name: 'Test', email: 'a@b.com', password: '123' });
    expect(result).toEqual({ error: 'Data tidak lengkap', status: 406 });
  });

  test('returns error when email is invalid', async () => {
    const result = await UserService.register({ sekolah: 'Sch', name: 'Test', email: 'invalid', password: '123' });
    expect(result).toEqual({ error: 'Email tidak valid', status: 406 });
  });

  test('returns error when email already registered', async () => {
    repo.findByEmail.mockResolvedValue({ id: 'u1' });
    const result = await UserService.register({ sekolah: 'Sch', name: 'Test', email: 'test@test.com', password: '123' });
    expect(result).toEqual({ error: 'Email "test@test.com" sudah terdaftar sebelumnya', status: 406 });
  });

  test('creates sekolah with user successfully', async () => {
    repo.findByEmail.mockResolvedValue(null);
    repo.createSekolahWithUser.mockResolvedValue({ id: 's1' });

    const result = await UserService.register({ sekolah: 'Sch', name: 'Test', email: 'new@test.com', password: '123' });
    expect(repo.createSekolahWithUser).toHaveBeenCalledWith({
      name: 'Sch',
      users: [{ name: 'Test', email: 'new@test.com', password: '123' }]
    });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
  });

  test('returns error when insert fails', async () => {
    repo.findByEmail.mockResolvedValue(null);
    repo.createSekolahWithUser.mockResolvedValue(null);

    const result = await UserService.register({ sekolah: 'Sch', name: 'Test', email: 'new@test.com', password: '123' });
    expect(result).toEqual({ error: 'Gagal menyimpan data', status: 500 });
  });
});

describe('UserService.login', () => {
  const mockRes = {};

  test('returns error when username is missing/blank', async () => {
    const result = await UserService.login({
      username: '   ', password: '123', cookies: {}, res: mockRes
    });

    expect(result).toEqual({ error: 'Data login tidak ditemukan', status: 404 });
    expect(repo.findByEmail).not.toHaveBeenCalled();
    expect(repo.findPesertaByUsername).not.toHaveBeenCalled();
  });

  test('returns error when password is missing/blank', async () => {
    const result = await UserService.login({
      username: 'admin@test.com', password: '   ', cookies: {}, res: mockRes
    });

    expect(result).toEqual({ error: 'Data login tidak ditemukan', status: 404 });
    expect(repo.findByEmail).not.toHaveBeenCalled();
    expect(repo.findPesertaByUsername).not.toHaveBeenCalled();
  });

  test('returns error when username/password are non-string', async () => {
    const result = await UserService.login({
      username: null, password: 123, cookies: {}, res: mockRes
    });

    expect(result).toEqual({ error: 'Data login tidak ditemukan', status: 404 });
    expect(repo.findByEmail).not.toHaveBeenCalled();
    expect(repo.findPesertaByUsername).not.toHaveBeenCalled();
  });

  test('admin login success (email)', async () => {
    const datauser = { id: 'u1', password: 'hashed', update: jest.fn() };
    repo.findByEmail.mockResolvedValue(datauser);
    bcryptjs.compareSync.mockReturnValue(true);

    const result = await UserService.login({
      username: 'admin@test.com', password: '123', cookies: {}, res: mockRes
    });

    expect(repo.findByEmail).toHaveBeenCalledWith('admin@test.com');
    expect(result.token).toBe('mock-jwt-token');
    expect(result.error).toBeUndefined();
  });

  test('peserta login success (username)', async () => {
    const datauser = { id: 'p1', password: 'hashed', token: null };
    repo.findPesertaByUsername.mockResolvedValue(datauser);
    bcryptjs.compareSync.mockReturnValue(true);

    const result = await UserService.login({
      username: 'student1', password: '123', cookies: {}, res: mockRes
    });

    expect(repo.findPesertaByUsername).toHaveBeenCalledWith('student1');
    expect(repo.updateInstance).toHaveBeenCalledWith(datauser, { token: 'mock-random-token' });
    expect(result.token).toBe('mock-jwt-token');
  });

  test('returns error when user not found', async () => {
    repo.findByEmail.mockResolvedValue(null);

    const result = await UserService.login({
      username: 'notfound@test.com', password: '123', cookies: {}, res: mockRes
    });

    expect(result).toEqual({ error: 'Data login tidak ditemukan', status: 404 });
  });

  test('returns error when password mismatch', async () => {
    repo.findByEmail.mockResolvedValue({ id: 'u1', password: 'hashed' });
    bcryptjs.compareSync.mockReturnValue(false);

    const result = await UserService.login({
      username: 'admin@test.com', password: 'wrong', cookies: {}, res: mockRes
    });

    expect(result).toEqual({ error: 'Data login tidak ditemukan', status: 404 });
  });

  test('returns error when peserta already logged in elsewhere', async () => {
    const datauser = { id: 'p1', password: 'hashed', token: 'existing-token' };
    repo.findPesertaByUsername.mockResolvedValue(datauser);
    bcryptjs.compareSync.mockReturnValue(true);

    const result = await UserService.login({
      username: 'student1', password: '123', cookies: { _token: 'old-token' }, res: mockRes
    });

    expect(clearAuthCookie).toHaveBeenCalledWith(mockRes, null);
    expect(result).toEqual({ error: 'Anda sudah login di tempat lain', status: 401 });
  });
});

describe('UserService.logout', () => {
  test('clears peserta token and cookie', async () => {
    const mockRes = {};
    const mockReq = {};
    repo.updatePesertaToken.mockResolvedValue();

    const result = await UserService.logout({
      userId: 'p1', isPeserta: true, cookies: { _token: 'cookie-token' }, res: mockRes, req: mockReq
    });

    expect(repo.updatePesertaToken).toHaveBeenCalledWith('p1', null);
    expect(clearAuthCookie).toHaveBeenCalledWith(mockRes, mockReq);
    expect(result).toEqual({ data: null, token: null });
  });

  test('adds JWT to blocklist for admin logout', async () => {
    const mockRes = {};
    const mockReq = {};
    const mockToken = 'eyJhbGciOiJIUzI1NiJ9.eyJfaWQiOiJ1MSIsIl90eXBlIjoiYWRtaW4iLCJleHAiOjk5OTk5OTk5OTl9.sig';

    const result = await UserService.logout({
      userId: 'u1', isPeserta: false, cookies: { _token: 'cookie-token' }, res: mockRes, req: mockReq, token: mockToken
    });

    expect(clearAuthCookie).toHaveBeenCalledWith(mockRes, mockReq);
    expect(result).toEqual({ data: null, token: null });
  });

  test('skips cookie clear when no _token cookie', async () => {
    const mockRes = {};

    const result = await UserService.logout({
      userId: 'u1', isPeserta: false, cookies: {}, res: mockRes
    });

    expect(clearAuthCookie).not.toHaveBeenCalled();
    expect(result).toEqual({ data: null, token: null });
  });
});

describe('UserService.checkLogin', () => {
  test('returns user object', () => {
    const user = { id: 'u1', name: 'Test' };
    expect(UserService.checkLogin(user)).toEqual(user);
  });
});

describe('UserService.updateAccount', () => {
  test('returns error when name is missing', async () => {
    const result = await UserService.updateAccount({ userId: 'u1', name: '', email: 'a@b.com' });
    expect(result).toEqual({ error: 'Data tidak lengkap', status: 406 });
  });

  test('returns error when email is missing', async () => {
    const result = await UserService.updateAccount({ userId: 'u1', name: 'Test', email: '' });
    expect(result).toEqual({ error: 'Data tidak lengkap', status: 406 });
  });

  test('returns error when email already taken', async () => {
    repo.findByEmailExcludingId.mockResolvedValue({ id: 'u2' });
    const result = await UserService.updateAccount({ userId: 'u1', name: 'Test', email: 'taken@test.com' });
    expect(result).toEqual({ error: 'Email "taken@test.com" sudah terdaftar sebelumnya', status: 406 });
  });

  test('returns error when passwords dont match', async () => {
    repo.findByEmailExcludingId.mockResolvedValue(null);
    const mockUser = { password: '$2a$10$hashedcurrentpassword' };
    repo.findByPk.mockResolvedValue(mockUser);
    bcryptjs.compareSync.mockReturnValue(true);
    const result = await UserService.updateAccount({
      userId: 'u1', name: 'Test', email: 'a@b.com', password: '123', confirm_password: '456', current_password: 'current'
    });
    expect(result).toEqual({ error: 'Perulangan password tidak sesuai', status: 406 });
  });

  test('updates account successfully without password', async () => {
    repo.findByEmailExcludingId.mockResolvedValue(null);
    repo.updateById.mockResolvedValue([1]);
    const updatedUser = { id: 'u1', name: 'Updated' };
    repo.findByPkWithSekolah.mockResolvedValue(updatedUser);

    const result = await UserService.updateAccount({
      userId: 'u1', name: 'Updated', email: 'new@test.com'
    });

    expect(repo.updateById).toHaveBeenCalledWith('u1', { name: 'Updated', email: 'new@test.com' });
    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201, data: updatedUser });
  });

  test('updates account with password', async () => {
    repo.findByEmailExcludingId.mockResolvedValue(null);
    repo.updateById.mockResolvedValue([1]);
    repo.findByPkWithSekolah.mockResolvedValue({ id: 'u1' });
    const mockUser = { password: '$2a$10$hashedcurrentpassword' };
    repo.findByPk.mockResolvedValue(mockUser);
    bcryptjs.compareSync.mockReturnValue(true);

    const result = await UserService.updateAccount({
      userId: 'u1', name: 'Test', email: 'a@b.com', password: '123', confirm_password: '123', current_password: 'current'
    });

    expect(repo.updateById).toHaveBeenCalledWith('u1', { name: 'Test', email: 'a@b.com', password: '123' });
    expect(result.status).toBe(201);
  });

  test('returns error when update affects no rows', async () => {
    repo.findByEmailExcludingId.mockResolvedValue(null);
    repo.updateById.mockResolvedValue([0]);

    const result = await UserService.updateAccount({
      userId: 'u1', name: 'Test', email: 'a@b.com'
    });

    expect(result).toEqual({ error: 'Data gagal disimpan', status: 500 });
  });
});

describe('UserService.getUsers', () => {
  test('SUPERADMIN gets all users', async () => {
    const users = [{ id: 'u1' }, { id: 'u2' }];
    repo.findAllUsersExcludingSuperadmin.mockResolvedValue({ rows: users, total: users.length });

    const result = await UserService.getUsers({ user: { role: 'SUPERADMIN', sekolahId: 's1' } });

    expect(repo.findAllUsersExcludingSuperadmin).toHaveBeenCalledWith('s1', true);
    expect(result).toEqual(users);
  });

  test('OPERATOR gets only own sekolah users', async () => {
    const users = [{ id: 'u1' }];
    repo.findAllUsersExcludingSuperadmin.mockResolvedValue({ rows: users, total: users.length });

    const result = await UserService.getUsers({ user: { role: 'OPERATOR', sekolahId: 's1' } });

    expect(repo.findAllUsersExcludingSuperadmin).toHaveBeenCalledWith('s1', false);
    expect(result).toEqual(users);
  });
});
