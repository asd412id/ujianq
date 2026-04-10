const nilaiService = require('../services/NilaiService');
const { sendStatus } = require('../utils/ResponseHelper');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_NILAI_KEYS = 200;

module.exports.getNilais = async (req, res) => {
  try {
    const result = await nilaiService.getNilais(req.params.loginId, req.user.sekolahId);
    if (result.error) return sendStatus(res, result.status, result.error);
    return res.json(result.data);
  } catch (error) {
    console.error('[NilaiController] getNilais:', error);
    return sendStatus(res, 500, 'Tidak dapat memuat data');
  }
};

module.exports.setNilai = async (req, res) => {
  try {
    // Filter and limit keys to valid UUIDs
    const filtered = {};
    const keys = Object.keys(req.body);
    if (keys.length > MAX_NILAI_KEYS) {
      return sendStatus(res, 406, 'Terlalu banyak data nilai');
    }
    for (const k of keys) {
      if (UUID_RE.test(k)) {
        const rawVal = Number(req.body[k]);
        filtered[k] = Number.isFinite(rawVal) ? rawVal : 0;
      }
    }
    const result = await nilaiService.setNilai(filtered, req.params.loginId, req.user.sekolahId);
    if (result.error) return sendStatus(res, result.status, result.error);
    return res.json({ message: result.message });
  } catch (error) {
    console.error('[NilaiController] setNilai:', error);
    return sendStatus(res, 500, 'Tidak dapat memuat data');
  }
};

module.exports.getNilaiByJadwal = async (req, res) => {
  try {
    const data = await nilaiService.getNilaiByJadwal(req.params.jid, req.params.ruang, req.user.sekolahId);
    return res.json(data);
  } catch (error) {
    console.error('[NilaiController] getNilaiByJadwal:', error);
    return sendStatus(res, 500, 'Tidak dapat memuat data');
  }
};
