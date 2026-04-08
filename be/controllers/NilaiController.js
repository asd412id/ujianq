const nilaiService = require('../services/NilaiService');
const { sendStatus } = require('../utils/ResponseHelper');

module.exports.getNilais = async (req, res) => {
  try {
    const result = await nilaiService.getNilais(req.params.loginId, req.user.sekolahId);
    if (result.error) return sendStatus(res, result.status, result.error);
    return res.json(result.data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat memuat data: ' + error.message);
  }
};

module.exports.setNilai = async (req, res) => {
  try {
    const result = await nilaiService.setNilai(req.body, req.params.loginId, req.user.sekolahId);
    if (result.error) return sendStatus(res, result.status, result.error);
    return res.json({ message: result.message });
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat memuat data: ' + error.message);
  }
};

module.exports.getNilaiByJadwal = async (req, res) => {
  try {
    const data = await nilaiService.getNilaiByJadwal(req.params.jid, req.params.ruang, req.user.sekolahId);
    return res.json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat memuat data: ' + error.message);
  }
};
