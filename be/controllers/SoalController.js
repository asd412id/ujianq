const soalService = require('../services/SoalService');
const { sendStatus } = require('../utils/ResponseHelper');

module.exports.getSoals = async (req, res) => {
  try {
    const result = await soalService.list({
      user: req.user,
      katId: req.params.katid,
      page: req.query.page,
      size: req.query.size,
      search: req.query.search
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error('[SoalController] getSoals:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.getSoal = async (req, res) => {
  try {
    const data = await soalService.findOne(req.params.id, req.params.katid, req.user.sekolahId);
    if (!data) return sendStatus(res, 404, 'Data tidak ditemukan');
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.store = async (req, res) => {
  try {
    const result = await soalService.save({
      id: req.params?.id,
      katId: req.params.katid,
      name: req.body.name,
      desc: req.body.desc,
      mapelId: req.body.mapelId,
      userId: req.body.userId,
      user: req.user
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[SoalController] store:', error);
    return sendStatus(res, 500, 'Data gagal disimpan');
  }
};

module.exports.destroy = async (req, res) => {
  try {
    const result = await soalService.remove(req.params.id, req.params.katid, req.user.sekolahId);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal dihapus');
  }
};
