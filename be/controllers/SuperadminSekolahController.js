const superadminSekolahService = require('../services/SuperadminSekolahService');
const { sendStatus } = require('../utils/ResponseHelper');

module.exports.getStats = async (req, res) => {
  try {
    const result = await superadminSekolahService.getStats();
    return res.status(result.status).json(result.data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.getSekolahs = async (req, res) => {
  try {
    const result = await superadminSekolahService.list({
      page: req.query.page,
      size: req.query.size,
      search: req.query.search
    });
    return res.status(result.status).json(result.data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.selectSekolahs = async (req, res) => {
  try {
    const result = await superadminSekolahService.select({
      search: req.query.search,
      limit: req.query.limit
    });
    return res.status(result.status).json(result.data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.getSekolah = async (req, res) => {
  try {
    const result = await superadminSekolahService.findOne(req.params.id);
    return res.status(result.status).json(result.data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.store = async (req, res) => {
  try {
    const result = await superadminSekolahService.save({
      id: req.params?.id,
      name: req.body.name,
      maxStorageBytes: req.body.maxStorageBytes,
      operatorName: req.body.operatorName,
      operatorEmail: req.body.operatorEmail,
      operatorPassword: req.body.operatorPassword
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
};

module.exports.destroy = async (req, res) => {
  try {
    const result = await superadminSekolahService.remove(req.params.id);
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal dihapus: ' + error.message);
  }
};
