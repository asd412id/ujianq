const isEmail = require('is-email');
const SuperadminUserRepository = require('../repositories/SuperadminUserRepository');
const User = require('../models/UserModel.js');
const Sekolah = require('../models/SekolahModel.js');

const repo = new SuperadminUserRepository(User, Sekolah);

async function list({ page, size, search }) {
  const data = await repo.findAllPaginated({ page, size, search });
  return { data, status: 200 };
}

async function createUser({ name, email, role, sekolahId, password, confirm_password }) {
  if (!name || !email || !role || !password || !confirm_password) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }

  if (!isEmail(email)) {
    return { error: 'Email tidak valid', status: 406 };
  }

  const allowedRoles = ['OPERATOR', 'PENILAI'];
  if (!allowedRoles.includes(role)) {
    return { error: 'Role tidak valid', status: 406 };
  }

  if (password !== confirm_password) {
    return { error: 'Perulangan password tidak benar', status: 406 };
  }

  const existing = await repo.findByEmail(email);
  if (existing) {
    return { error: `Email "${email}" sudah digunakan`, status: 406 };
  }

  let nextSekolahId = null;
  const rawSekolahId = sekolahId == null ? null : String(sekolahId).trim();
  if (rawSekolahId) {
    const sekolah = await repo.findSekolahById(rawSekolahId);
    if (!sekolah) {
      return { error: 'Sekolah tidak valid', status: 406 };
    }
    nextSekolahId = sekolah.id;
  }

  const user = await repo.createUser({
    name,
    email,
    role,
    sekolahId: nextSekolahId,
    password
  });

  const result = await repo.findByPkWithSekolah(user.id);

  return {
    data: result,
    message: 'Data berhasil disimpan',
    status: 201
  };
}

async function deleteUser(id) {
  if (!id) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }

  const user = await repo.findByPk(id);
  if (!user) {
    return { error: 'Data tidak ditemukan', status: 404 };
  }

  if (user.role === 'SUPERADMIN') {
    return { error: 'Tidak dapat menghapus user superadmin', status: 406 };
  }

  await repo.destroyInstance(user);
  return { message: 'Data berhasil dihapus', status: 200 };
}

async function updateUser({ id, name, email, role, sekolahId, password, confirm_password }) {
  if (!id) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }

  if (!name || !email || !role) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }

  if (!isEmail(email)) {
    return { error: 'Email tidak valid', status: 406 };
  }

  const allowedRoles = ['OPERATOR', 'PENILAI'];
  if (!allowedRoles.includes(role)) {
    return { error: 'Role tidak valid', status: 406 };
  }

  const user = await repo.findByPk(id);
  if (!user) {
    return { error: 'Data tidak ditemukan', status: 404 };
  }

  if (user.role === 'SUPERADMIN') {
    return { error: 'Tidak dapat mengubah user superadmin', status: 406 };
  }

  const existing = await repo.findByEmailExcluding(email, id);
  if (existing) {
    return { error: `Email "${email}" sudah digunakan`, status: 406 };
  }

  let nextSekolahId = null;
  const rawSekolahId = sekolahId == null ? null : String(sekolahId).trim();
  if (rawSekolahId) {
    const sekolah = await repo.findSekolahById(rawSekolahId);
    if (!sekolah) {
      return { error: 'Sekolah tidak valid', status: 406 };
    }
    nextSekolahId = sekolah.id;
  }

  const update = {
    name,
    email,
    role,
    sekolahId: nextSekolahId
  };

  if (password) {
    if (password !== confirm_password) {
      return { error: 'Perulangan password tidak benar', status: 406 };
    }
    update.password = password;
  }

  await repo.updateInstance(user, update);

  const result = await repo.findByPkWithSekolah(user.id);

  return {
    data: result,
    message: 'Data berhasil disimpan',
    status: 201
  };
}

module.exports = { list, createUser, deleteUser, updateUser };
