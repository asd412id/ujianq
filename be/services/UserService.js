const jwt = require('jsonwebtoken');
const bcryptjs = require('bcryptjs');
const isEmail = require('is-email');
const randomstring = require('randomstring');
const UserRepository = require('../repositories/UserRepository');
const User = require('../models/UserModel');
const Sekolah = require('../models/SekolahModel');
const Peserta = require('../models/PesertaModel');
const { getLoginTimeoutMinutes, clearAuthCookie } = require('../utils/AuthHelpers');
const { cacheDel, cacheSet } = require('../utils/RedisCache');

const { compareSync } = bcryptjs;

const repo = new UserRepository(User, Sekolah, Peserta);

async function register({ sekolah, name, email, password }) {
  if (!name || !email || !sekolah || !password) {
    return { error: 'Data tidak lengkap', status: 406 };
  }

  if (!isEmail(email)) {
    return { error: 'Email tidak valid', status: 406 };
  }

  const datauser = await repo.findByEmail(email);
  if (datauser) {
    return { error: `Email "${email}" sudah terdaftar sebelumnya`, status: 406 };
  }

  const data = {
    name: sekolah,
    users: [{
      name: name,
      email: email,
      password: password
    }]
  };

  const insert = await repo.createSekolahWithUser(data);
  if (!insert) {
    return { error: 'Gagal menyimpan data', status: 500 };
  }
  return { message: 'Data berhasil disimpan', status: 201 };
}

async function login({ username, password, cookies, res }) {
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password.trim()) {
    return { error: 'Data login tidak ditemukan', status: 404 };
  }

  let datauser = null;
  let typeUser = null;
  let __token = null;

  // Try admin (email) first, then peserta (username)
  // This is a single login flow for multi-school: admins use email, peserta use username
  if (isEmail(username)) {
    datauser = await repo.findByEmail(username);
    typeUser = 'admin';
  }
  if (!datauser) {
    datauser = await repo.findPesertaByUsername(username);
    typeUser = 'peserta';
  }

  if (!datauser) {
    return { error: 'Data login tidak ditemukan', status: 404 };
  }

  const passwordUser = compareSync(password, datauser.password);
  if (!passwordUser) {
    return { error: 'Data login tidak ditemukan', status: 404 };
  }

  if (typeUser === 'peserta') {
    const existingToken = datauser?.token == null ? '' : String(datauser.token).trim();
    if (existingToken) {
      if (cookies._token) {
    clearAuthCookie(res, null);
      }
      return { error: 'Anda sudah login di tempat lain', status: 401 };
    }
    __token = randomstring.generate(40);
    await repo.updateInstance(datauser, { token: __token });
    // Cache the peserta token so AuthMiddleware can verify without hitting DB
    await cacheSet(`auth:peserta:token:${datauser.id}`, __token, getLoginTimeoutMinutes() * 60);
  }

  const data = {
    _id: datauser.id,
    _type: typeUser,
    _token: __token
  };
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET environment variable is required');
  }
  const token = jwt.sign(data, process.env.JWT_SECRET, {
    expiresIn: getLoginTimeoutMinutes() * 60
  });

  return { token };
}

async function logout({ userId, isPeserta, cookies, res, req, token }) {
  if (isPeserta) {
    await repo.updatePesertaToken(userId, null);
    await cacheDel(`auth:peserta:${userId}`);
    await cacheDel(`auth:peserta:token:${userId}`);
  } else {
    await cacheDel(`auth:admin:${userId}`);
    // Blocklist the JWT so it cannot be reused until natural expiry
    if (token) {
      try {
        const decoded = jwt.decode(token);
        if (decoded && decoded.exp) {
          const remainingTTL = Math.max(decoded.exp - Math.floor(Date.now() / 1000), 0);
          if (remainingTTL > 0) {
            await cacheSet(`jwt:blocklist:${token}`, 1, remainingTTL);
          }
        }
      } catch { /* ignore decode errors */ }
    }
  }
  if (cookies._token) {
    clearAuthCookie(res, req);
  }
  return { data: null, token: null };
}

function checkLogin(user) {
  return user;
}

async function updateAccount({ userId, name, email, password, confirm_password, current_password }) {
  if (!name || !email) {
    return { error: 'Data tidak lengkap', status: 406 };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (typeof email !== 'string' || !emailRegex.test(email)) {
    return { error: 'Format email tidak valid', status: 406 };
  }

  // Require current password verification when changing password
  if (password) {
    if (!current_password) {
      return { error: 'Password saat ini wajib diisi untuk mengubah data akun', status: 406 };
    }
    const currentUser = await repo.findByPk(userId);
    if (!currentUser || !compareSync(current_password, currentUser.password)) {
      return { error: 'Password saat ini tidak valid', status: 403 };
    }
  }

  const datauser = await repo.findByEmailExcludingId(email, userId);
  if (datauser) {
    return { error: `Email "${email}" sudah terdaftar sebelumnya`, status: 406 };
  }

  const data = {};
  data['name'] = name;
  data['email'] = email;
  if (password) {
    if (password !== confirm_password) {
      return { error: 'Perulangan password tidak sesuai', status: 406 };
    }
    data['password'] = password;
  }

  const updateResult = await repo.updateById(userId, data);
  if (updateResult[0] > 0) {
    // Invalidate auth cache after account update
    await cacheDel(`auth:admin:${userId}`);
    const updatedUser = await repo.findByPkWithSekolah(userId);
    return { message: 'Data berhasil disimpan', status: 201, data: updatedUser };
  }
  return { error: 'Data gagal disimpan', status: 500 };
}

async function getUsers({ user }) {
  const { rows } = await repo.findAllUsersExcludingSuperadmin(user.sekolahId, user?.role === 'SUPERADMIN');
  return rows;
}

module.exports = { register, login, logout, checkLogin, updateAccount, getUsers };
