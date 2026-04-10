const pesertaService = require('../services/PesertaService');
const { sendStatus } = require('../utils/ResponseHelper');

module.exports.getPesertas = async (req, res) => {
  try {
    const result = await pesertaService.list({
      sekolahId: req.user.sekolahId,
      page: req.query.page,
      size: req.query.size,
      search: req.query.search
    });
    return res.status(result.status).json(result.data);
  } catch (error) {
    console.error('[PesertaController] getPesertas:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.getPeserta = async (req, res) => {
  try {
    const result = await pesertaService.findOne(req.params.id, req.user.sekolahId);
    return res.status(result.status).json(result.data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.store = async (req, res) => {
  try {
    const result = await pesertaService.save({
      id: req.params?.id,
      name: req.body.name,
      jk: req.body.jk,
      username: req.body.username,
      password: req.body.password,
      ruang: req.body.ruang,
      sekolahId: req.user.sekolahId
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[PesertaController] store:', error);
    return sendStatus(res, 500, 'Data gagal disimpan');
  }
};

module.exports.destroy = async (req, res) => {
  try {
    const result = await pesertaService.remove({
      id: req.params.id,
      sekolahId: req.user.sekolahId,
      ruang: req.query?.ruang
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[PesertaController] destroy:', error);
    return sendStatus(res, 500, 'Data gagal dihapus');
  }
};

module.exports.importExcel = async (req, res) => {
  try {
    const result = await pesertaService.importExcel(req.body, req.user.sekolahId);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[PesertaController] importExcel:', error);
    return sendStatus(res, 500, 'Data gagal diimpor');
  }
};

module.exports.getRuangs = async (req, res) => {
  try {
    const result = await pesertaService.getRuangs(req.user.sekolahId);
    return res.json(result.data);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mengambil data');
  }
};

module.exports.getPesertasByRuang = async (req, res) => {
  try {
    const result = await pesertaService.getPesertasByRuang(req.params.ruang, req.user.sekolahId);
    return res.json(result.data);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mengambil data');
  }
};

module.exports.resetLogin = async (req, res) => {
  try {
    const result = await pesertaService.resetLogin(req.params.id, req.user.sekolahId);
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[PesertaController] resetLogin:', error);
    return sendStatus(res, 500, 'Gagal mengambil data');
  }
};

module.exports.resetAll = async (req, res) => {
  try {
    const result = await pesertaService.resetAll(req.user.sekolahId);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[PesertaController] resetAll:', error);
    return sendStatus(res, 500, 'Gagal mereset data');
  }
};
