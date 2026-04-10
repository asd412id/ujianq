const mapelService = require('../services/MapelService');
const { sendStatus } = require('../utils/ResponseHelper');

module.exports.getMapels = async (req, res) => {
  try {
    const result = await mapelService.list({
      user: req.user,
      page: req.query.page,
      size: req.query.size,
      search: req.query.search
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error('[MapelController] getMapels:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.getMapel = async (req, res) => {
  try {
    const data = await mapelService.findOne(req.params.id, req.user.sekolahId);
    if (!data) return sendStatus(res, 404, 'Data tidak ditemukan');
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.store = async (req, res) => {
  try {
    const result = await mapelService.save({
      id: req.params?.id,
      name: req.body.name,
      desc: req.body.desc,
      sekolahId: req.user.sekolahId
    });
    if (result.error) return sendStatus(res, result.status, result.error);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan');
  }
};

module.exports.destroy = async (req, res) => {
  try {
    const result = await mapelService.remove(req.params.id, req.user.sekolahId);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal dihapus');
  }
};
