const User = require("../models/UserModel.js");
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const bcryptjs = require("bcryptjs");
const Sekolah = require("../models/SekolahModel.js");
const { Sequelize } = require("sequelize");
const Peserta = require("../models/PesertaModel.js");
const isEmail = require('is-email');
const randomstring = require('randomstring');
const { getLoginTimeoutMinutes, getCookieOptions, clearAuthCookie } = require('../utils/AuthHelpers');

dotenv.config();
const { compareSync } = bcryptjs;

const registerProcess = async (req) => {
  const { sekolah, name, email, password } = req.body;
  if (!name || !email || !sekolah || !password) {
    return { code: 406, message: 'Data tidak lengkap' };
  }

  if (!isEmail(email)) {
    return { code: 406, message: 'Email tidak valid' };
  }

  const datauser = await User.findOne({ where: { email } });
  if (datauser) {
    return { code: 406, message: `Email "${email}" sudah terdaftar sebelumnya` };
  }

  const data = {
    name: sekolah,
    users: [{
      name: name,
      email: email,
      password: password
    }]
  };
  try {
    const insert = await Sekolah.create(data, {
      include: [User]
    });
    if (!insert) {
      return { code: 500, message: 'Gagal menyimpan data' };
    }
    return 'Data berhasil disimpan';
  } catch (error) {
    return { code: 500, message: 'Gagal menyimpan data: ' + error.message };
  }
}

exports.UserRegister = async (req, res) => {
  try {
    const result = await registerProcess(req);
    if (result?.code) {
      return res.status(result.code).json({ message: result.message });
    }
    return res.status(201).json({ message: result });
  } catch (error) {
    return res.status(500).json({ message: 'Gagal registrasi: ' + error.message });
  }
}

const loginProcess = async (req, res) => {
  const { username, password } = req.body;
  let datauser = null;
  let typeUser = null;
  let __token = null;

  if (isEmail(username)) {
    datauser = await User.findOne({ where: { email: username } });
    typeUser = 'admin';
  } else {
    datauser = await Peserta.findOne({ where: { username } });
    typeUser = 'peserta';
  }

  if (!datauser) {
    return { error: true, code: 404, message: 'Data login tidak ditemukan' };
  }

  const passwordUser = compareSync(password, datauser.password);
  if (!passwordUser) {
    return { error: true, code: 404, message: 'Data login tidak ditemukan' };
  }

  if (typeUser === 'peserta') {
    const existingToken = datauser?.token == null ? '' : String(datauser.token).trim();
    if (existingToken) {
      if (req.cookies._token) {
        clearAuthCookie(res);
      }
      return { error: true, code: 401, message: 'Anda sudah login di tempat lain' };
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

  return { error: false, token };
}

exports.UserLogin = async (req, res) => {
  try {
    const result = await loginProcess(req, res);
    if (result.error) {
      return res.status(result.code).json({ message: result.message });
    }
    return res.status(200).cookie('_token', result.token, getCookieOptions(req)).json({
      message: 'Login Berhasil',
      token: result.token
    });
  } catch (error) {
    return res.status(500).json({ message: 'Gagal login: ' + error.message });
  }
}

exports.UserLogout = async (req, res) => {
  try {
    if (req.user?.token != null) {
      await req.user.update({ token: null });
    }
    if (req.cookies._token) {
      clearAuthCookie(res);
    }
    return res.status(200).json({
      data: null,
      token: null
    });
  } catch (error) {
    return res.status(500).json({ message: 'Gagal logout: ' + error.message });
  }
}

exports.checkLogin = async (req, res) => {
  return res.status(200).json(req.user);
}

exports.updateAccount = async (req, res) => {
  const { name, email, password, confirm_password } = req.body;
  if (!name || !email) {
    return res.status(406).json({ message: 'Data tidak lengkap' });
  }
  try {
    const datauser = await User.findOne({
      where: {
        email,
        id: {
          [Sequelize.Op.ne]: req.user.id
        }
      }
    });

    if (datauser) {
      return res.status(406).json({ message: `Email "${email}" sudah terdaftar sebelumnya` });
    }
    const data = {};
    data['name'] = name;
    data['email'] = email;
    if (password) {
      if (password !== confirm_password) {
        return res.status(406).json({ message: `Perulangan password tidak sesuai` });
      }
      data['password'] = password;
    }

    const update = await User.update(data, { where: { id: req.user.id }, individualHooks: true });
    if (update[0] > 0) {
      return res.status(201).json({
        message: 'Data berhasil disimpan',
        data: await User.scope('hidePassword').findByPk(req.user.id, {
          include: [Sekolah]
        })
      });
    }
    return res.status(500).json({ message: 'Data gagal disimpan' });
  } catch (error) {
    return res.status(500).json({ message: 'Data gagal disimpan: ' + error.message });
  }
}

exports.getUsers = async (req, res) => {
  try {
    const where = {
      role: {
        [Sequelize.Op.ne]: 'SUPERADMIN'
      }
    };

    if (req.user?.role !== 'SUPERADMIN') {
      where.sekolahId = req.user.sekolahId;
    }

    const users = await User.scope('hidePassword').findAll({
      where,
      order: [['name', 'asc']],
      include: Sekolah
    });
    return res.status(200).json(users);
  } catch (error) {
    return res.status(500).json({ message: 'Tidak dapat mengambil data: ' + error.message });
  }
};