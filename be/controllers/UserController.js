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
    console.error('[UserController] UserRegister:', error);
    return sendStatus(res, 500, 'Gagal registrasi');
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
      message: 'Login Berhasil'
    });
  } catch (error) {
    console.error('[UserController] UserLogin:', error);
    return sendStatus(res, 500, 'Gagal login');
  }
};

exports.UserLogout = async (req, res) => {
  try {
    const result = await userService.logout({
      userId: req.user?.id,
      isPeserta: !!req.user?.dataValues?.isPeserta,
      cookies: req.cookies,
      res,
      req,
      token: req._authToken
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error('[UserController] UserLogout:', error);
    return sendStatus(res, 500, 'Gagal logout');
  }
};

exports.checkLogin = async (req, res) => {
  try {
    return res.status(200).json(userService.checkLogin(req.user));
  } catch (error) {
    console.error('[UserController] checkLogin:', error);
    return sendStatus(res, 500, 'Gagal memuat data');
  }
};

exports.updateAccount = async (req, res) => {
  try {
    const result = await userService.updateAccount({
      userId: req.user.id,
      name: req.body.name,
      email: req.body.email,
      password: req.body.password,
      confirm_password: req.body.confirm_password,
      current_password: req.body.current_password
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return res.status(result.status).json({
      message: result.message,
      data: result.data
    });
  } catch (error) {
    console.error('[UserController] updateAccount:', error);
    return sendStatus(res, 500, 'Data gagal disimpan');
  }
};

exports.getUsers = async (req, res) => {
  try {
    const users = await userService.getUsers({ user: req.user });
    return res.status(200).json(users);
  } catch (error) {
    console.error('[UserController] getUsers:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};
