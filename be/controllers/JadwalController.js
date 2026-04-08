const jadwalService = require('../services/JadwalService');
const { sendStatus } = require('../utils/ResponseHelper');

exports.getJadwals = async (req, res) => {
  try {
    const result = await jadwalService.list({
      jadwalKategoryId: req.params.jid,
      page: req.query.page,
      size: req.query.size,
      search: req.query.search,
      user: req.user
    });
    return res.status(200).json(result);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

exports.getJadwal = async (req, res) => {
  try {
    const data = await jadwalService.findOne(req.params.id, req.params.jid, req.user.sekolahId);
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

exports.store = async (req, res) => {
  try {
    const { name, desc, start, end, duration, soal_count, shuffle, show_score, strict_page, active, soals, ruangs, penilais } = req.body;
    const result = await jadwalService.save({
      id: req.params?.id,
      name,
      desc,
      start,
      end,
      duration,
      soal_count,
      shuffle,
      show_score,
      strict_page,
      active,
      soals,
      ruangs,
      penilais,
      jadwalKategoryId: req.params.jid,
      user: req.user
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
};

exports.destroy = async (req, res) => {
  try {
    const result = await jadwalService.remove(req.params.id, req.params.jid, req.user.sekolahId);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal dihapus');
  }
};

exports.getRuangs = async (req, res) => {
  try {
    const ruangs = await jadwalService.getRuangs(req.params.id, req.user.sekolahId);
    return res.json(ruangs);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mengambil data');
  }
};

exports.getRuangsSearch = async (req, res) => {
  try {
    const data = await jadwalService.getRuangsSearch(req.params.id, req.query.search, req.user.sekolahId);
    return res.json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mengambil data: ' + error.message);
  }
};

exports.monitor = async (req, res) => {
  try {
    const pesertas = await jadwalService.monitor(req.params.id, req.params.ruang, req.query.search, req.user.sekolahId);
    return res.json(pesertas);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mengambil data: ' + error.message);
  }
};

exports.stopUjian = async (req, res) => {
  try {
    const result = await jadwalService.stopUjian(req.params.loginid, req.params.id, req.user.sekolahId);
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal menghentikan ujian: ' + error.message);
  }
};

exports.resetUjian = async (req, res) => {
  try {
    const result = await jadwalService.resetUjian(req.params.loginid, req.params.id, req.user.sekolahId);
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mereset ujian: ' + error.message);
  }
};

exports.resetLogin = async (req, res) => {
  try {
    const result = await jadwalService.resetLogin(req.params.id, req.user.sekolahId);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mereset data: ' + error.message);
  }
};
