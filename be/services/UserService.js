const jwt = require('jsonwebtoken');
const bcryptjs = require('bcryptjs');
const isEmail = require('is-email');
const randomstring = require('randomstring');
const { Sequelize } = require('sequelize');
const UserRepository = require('../repositories/UserRepository');
const User = require('../models/UserModel');
const Sekolah = require('../models/SekolahModel');
const Peserta = require('../models/PesertaModel');
const { getLoginTimeoutMinutes, clearAuthCookie } = require('../utils/AuthHelpers');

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
  let datauser = null;
  let typeUser = null;
  let __token = null;

  if (isEmail(username)) {
    datauser = await repo.findByEmail(username);
    typeUser = 'admin';
  } else {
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
        clearAuthCookie(res);
      }
      return { error: 'Anda sudah login di tempat lain', status: 401 };
    }
    __token = randomstring.generate(40);
    await datauser.update({ token: __token });
  }

  const data = {
    _id: datauser.id,
    _type: typeUser,
    _token: __token
  };
  const token = jwt.sign(data, process.env.JWT_SECRET, {
    expiresIn: getLoginTimeoutMinutes() * 60
  });

  return { token };
}

async function logout({ user, cookies, res }) {
  if (user?.token != null) {
    await user.update({ token: null });
  }
  if (cookies._token) {
    clearAuthCookie(res);
  }
  return { data: null, token: null };
}

function checkLogin(user) {
  return user;
}

async function updateAccount({ userId, name, email, password, confirm_password }) {
  if (!name || !email) {
    return { error: 'Data tidak lengkap', status: 406 };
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
    const updatedUser = await repo.findByPkWithSekolah(userId);
    return { message: 'Data berhasil disimpan', status: 201, data: updatedUser };
  }
  return { error: 'Data gagal disimpan', status: 500 };
}

async function getUsers({ user }) {
  const where = {
    role: { [Sequelize.Op.ne]: 'SUPERADMIN' }
  };

  if (user?.role !== 'SUPERADMIN') {
    where.sekolahId = user.sekolahId;
  }

  return repo.findAllUsers(where);
}

module.exports = { register, login, logout, checkLogin, updateAccount, getUsers };
