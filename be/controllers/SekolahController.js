const sekolahService = require('../services/SekolahService');
const { sendStatus } = require('../utils/ResponseHelper');

module.exports.getData = async (req, res) => {
  try {
    const sekolah = await sekolahService.getData(req.user.sekolahId);
    return res.status(200).json(sekolah);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat memuat data: ' + error.message);
  }
};

module.exports.updateSekolah = async (req, res) => {
  try {
    const result = await sekolahService.update({
      sekolahId: req.user.sekolahId,
      name: req.body.name,
      opt: req.body.opt,
      files: req.files
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
};

module.exports.getStatus = async (req, res) => {
  try {
    const result = await sekolahService.getStatus({ user: req.user });
    return res.json(result.data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat memuat data: ' + error.message);
  }
};
