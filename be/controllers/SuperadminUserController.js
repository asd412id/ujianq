const superadminUserService = require('../services/SuperadminUserService');
const { sendStatus } = require('../utils/ResponseHelper');

module.exports.getUsers = async (req, res) => {
  try {
    const result = await superadminUserService.list({
      page: req.query.page,
      size: req.query.size,
      search: req.query.search
    });
    return res.status(result.status).json(result.data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.createUser = async (req, res) => {
  try {
    const result = await superadminUserService.createUser({
      name: req.body.name,
      email: req.body.email,
      role: req.body.role,
      sekolahId: req.body.sekolahId,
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

module.exports.deleteUser = async (req, res) => {
  try {
    const result = await superadminUserService.deleteUser(req.params.id);
    if (result.error) return sendStatus(res, result.status, result.error);
    return res.status(result.status).json({ message: result.message });
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal dihapus: ' + error.message);
  }
};

module.exports.updateUser = async (req, res) => {
  try {
    const result = await superadminUserService.updateUser({
      id: req.params.id,
      name: req.body.name,
      email: req.body.email,
      role: req.body.role,
      sekolahId: req.body.sekolahId,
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
