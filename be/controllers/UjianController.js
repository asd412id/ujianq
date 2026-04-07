const ujianService = require('../services/UjianService');
const { sendStatus } = require('../utils/ResponseHelper');

exports.getUjians = async (req, res) => {
  try {
    const result = await ujianService.listUjians({
      pesertaId: req.user.id,
      page: req.query.page,
      size: req.query.size
    });
    return res.status(200).json(result);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

exports.getTes = async (req, res) => {
  try {
    const result = await ujianService.getTes({
      jadwalId: req.body.id,
      pesertaId: req.user.id
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return res.json(result.data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

exports.saveJawaban = async (req, res) => {
  try {
    const loginId = req.login?.id ?? req.params.loginId;
    const result = await ujianService.saveJawaban({
      data: req.body,
      loginId,
      pesertaId: req.user.id,
      login: req.login,
      autoClose: req.autoClose
    });
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
};

exports.stopUjian = async (req, res) => {
  try {
    const loginId = req.login?.id ?? req.params.loginId;
    const result = await ujianService.stopUjian(loginId, req.user.id);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal menghentikan ujian: ' + error.message);
  }
};

exports.lateSubmitJawaban = async (req, res) => {
  try {
    const result = await ujianService.lateSubmitJawaban({
      loginId: req.params.loginId,
      pesertaId: req.user.id,
      data: req.body
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal menyimpan jawaban: ' + error.message);
  }
};

exports.getSelesai = async (req, res) => {
  try {
    const result = await ujianService.getSelesai({
      pesertaId: req.user.id,
      page: req.query.page,
      size: req.query.size
    });
    return res.status(200).json(result);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};
