const penilaiService = require('../services/PenilaiService');
const { sendStatus } = require('../utils/ResponseHelper');

module.exports.getPenilais = async (req, res) => {
  try {
    const result = await penilaiService.list({
      sekolahId: req.user.sekolahId,
      page: req.query.page,
      size: req.query.size,
      search: req.query.search
    });
    return res.status(200).json(result);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.getPenilai = async (req, res) => {
  try {
    const data = await penilaiService.findOne(req.params.id, req.user.sekolahId);
    if (!data) return sendStatus(res, 404, 'Data tidak ditemukan');
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.store = async (req, res) => {
  try {
    const result = await penilaiService.save({
      id: req.params?.id,
      name: req.body.name,
      email: req.body.email,
      password: req.body.password,
      confirm_password: req.body.confirm_password,
      mapels: req.body.mapels,
      sekolahId: req.user.sekolahId
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[PenilaiController] store:', error);
    return sendStatus(res, 500, 'Data gagal disimpan');
  }
};

module.exports.destroy = async (req, res) => {
  try {
    const result = await penilaiService.remove(req.params.id, req.user.sekolahId);
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[PenilaiController] destroy:', error);
    return sendStatus(res, 500, 'Data gagal dihapus');
  }
};
