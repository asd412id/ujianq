const jadwalKategoriService = require('../services/JadwalKategoriService');
const { sendStatus } = require('../utils/ResponseHelper');

exports.getJadwalKategoris = async (req, res) => {
  try {
    const result = await jadwalKategoriService.list({
      sekolahId: req.user.sekolahId,
      page: req.query.page,
      size: req.query.size,
      search: req.query.search
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error('[JadwalKategoriController] getJadwalKategoris:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

exports.getJadwalKategori = async (req, res) => {
  try {
    const data = await jadwalKategoriService.findOne(req.params.id, req.user.sekolahId);
    if (!data) return sendStatus(res, 404, 'Data tidak ditemukan');
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

exports.store = async (req, res) => {
  try {
    const result = await jadwalKategoriService.save({
      id: req.params?.id,
      name: req.body.name,
      desc: req.body.desc,
      soal_kategories: req.body.soal_kategories,
      sekolahId: req.user.sekolahId
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[JadwalKategoriController] store:', error);
    return sendStatus(res, 500, 'Data gagal disimpan');
  }
};

exports.destroy = async (req, res) => {
  try {
    const result = await jadwalKategoriService.remove(req.params.id, req.user.sekolahId);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal dihapus');
  }
};
