const ujianService = require('../services/UjianService');
const { sendStatus } = require('../utils/ResponseHelper');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.getUjians = async (req, res) => {
  try {
    const result = await ujianService.listUjians({
      pesertaId: req.user.id,
      page: req.query.page,
      size: req.query.size
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error('[UjianController] getUjians:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

exports.getTes = async (req, res) => {
  try {
    const jadwalId = req.body.id;
    if (!jadwalId || !UUID_RE.test(jadwalId)) {
      return sendStatus(res, 406, 'Jadwal ID tidak valid');
    }
    const result = await ujianService.getTes({
      jadwalId,
      pesertaId: req.user.id
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return res.json(result.data);
  } catch (error) {
    console.error('[UjianController] getTes:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

exports.saveJawaban = async (req, res) => {
  try {
    const loginId = req.login?.id;
    if (!loginId) return sendStatus(res, 401, 'Sesi ujian tidak valid');
    const result = await ujianService.saveJawaban({
      data: req.body,
      loginId,
      pesertaId: req.user.id,
      login: req.login,
      autoClose: req.autoClose
    });
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[UjianController] saveJawaban:', error);
    return sendStatus(res, 500, 'Data gagal disimpan');
  }
};

exports.stopUjian = async (req, res) => {
  try {
    const loginId = req.login?.id;
    if (!loginId) return sendStatus(res, 401, 'Sesi ujian tidak valid');
    const result = await ujianService.stopUjian(loginId, req.user.id);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[UjianController] stopUjian:', error);
    return sendStatus(res, 500, 'Gagal menghentikan ujian');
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
    console.error('[UjianController] lateSubmitJawaban:', error);
    return sendStatus(res, 500, 'Gagal menyimpan jawaban');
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
    console.error('[UjianController] getSelesai:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};
