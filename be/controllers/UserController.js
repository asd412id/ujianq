const userService = require('../services/UserService');
const { sendStatus } = require('../utils/ResponseHelper');
const { getCookieOptions } = require('../utils/AuthHelpers');

exports.UserRegister = async (req, res) => {
  try {
    const result = await userService.register({
      sekolah: req.body.sekolah,
      name: req.body.name,
      email: req.body.email,
      password: req.body.password
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal registrasi: ' + error.message);
  }
};

exports.UserLogin = async (req, res) => {
  try {
    const result = await userService.login({
      username: req.body.username,
      password: req.body.password,
      cookies: req.cookies,
      res
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return res.status(200).cookie('_token', result.token, getCookieOptions(req)).json({
      message: 'Login Berhasil',
      token: result.token
    });
  } catch (error) {
    return sendStatus(res, 500, 'Gagal login: ' + error.message);
  }
};

exports.UserLogout = async (req, res) => {
  try {
    const result = await userService.logout({
      user: req.user,
      cookies: req.cookies,
      res
    });
    return res.status(200).json(result);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal logout: ' + error.message);
  }
};

exports.checkLogin = async (req, res) => {
  try {
    return res.status(200).json(userService.checkLogin(req.user));
  } catch (error) {
    return sendStatus(res, 500, 'Gagal memuat data: ' + error.message);
  }
};

exports.updateAccount = async (req, res) => {
  try {
    const email = req.body.email;
    if (email != null && email !== '') {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (typeof email !== 'string' || !emailRegex.test(email)) {
        return sendStatus(res, 406, 'Format email tidak valid');
      }
    }
    const result = await userService.updateAccount({
      userId: req.user.id,
      name: req.body.name,
      email,
      password: req.body.password,
      confirm_password: req.body.confirm_password
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return res.status(result.status).json({
      message: result.message,
      data: result.data
    });
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
};

exports.getUsers = async (req, res) => {
  try {
    const users = await userService.getUsers({ user: req.user });
    return res.status(200).json(users);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};
