const soalItemService = require('../services/SoalItemService');
const { sendStatus } = require('../utils/ResponseHelper');

module.exports.getSoalItems = async (req, res) => {
  try {
    const result = await soalItemService.list({ soalId: req.params.soalid, sekolahId: req.user.sekolahId, page: req.query.page, size: req.query.size, search: req.query.search });
    return res.status(200).json(result);
  } catch (error) {
    console.error('[SoalItemController] getSoalItems:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.getSoalItem = async (req, res) => {
  try {
    const data = await soalItemService.findOne(req.params.id, req.params.soalid, req.user.sekolahId);
    if (!data) return sendStatus(res, 404, 'Data tidak ditemukan');
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.store = async (req, res) => {
  try {
    const { type, num, text, bobot, options, corrects, relations, labels, assets, shuffle, answer } = req.body;
    const result = await soalItemService.save({
      id: req.params?.id,
      soalId: req.params.soalid,
      sekolahId: req.user.sekolahId,
      type, num, text, bobot, options, corrects, relations, labels, assets, shuffle, answer
    });
    if (result.error) {
      return sendStatus(res, result.status, result.error);
    }
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[SoalItemController] store:', error);
    return sendStatus(res, 500, 'Data gagal disimpan');
  }
};

module.exports.importExcel = async (req, res) => {
  try {
    const result = await soalItemService.importExcel({
      soals: req.body,
      soalId: req.params.soalid,
      sekolahId: req.user.sekolahId
    });
    if (result.error) {
      return sendStatus(res, result.status, result.error);
    }
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    console.error('[SoalItemController] importExcel:', error);
    return sendStatus(res, 500, 'Data gagal disimpan');
  }
};

module.exports.destroy = async (req, res) => {
  try {
    const result = await soalItemService.remove(req.params.id, req.params.soalid, req.user.sekolahId);
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal dihapus');
  }
};
