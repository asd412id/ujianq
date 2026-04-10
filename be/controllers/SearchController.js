const searchService = require('../services/SearchService');
const { sendStatus } = require('../utils/ResponseHelper');

const MAX_SEARCH_LEN = 200;
function sanitizeSearch(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return s.length > MAX_SEARCH_LEN ? s.substring(0, MAX_SEARCH_LEN) : s;
}

module.exports.soal = async (req, res) => {
  try {
    const data = await searchService.searchSoal({ search: sanitizeSearch(req.query.search), user: req.user, limit: req.query.limit });
    return res.status(200).json(data);
  } catch (error) {
    console.error('[SearchController] soal:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.soalByJadwal = async (req, res) => {
  try {
    const data = await searchService.searchSoalByJadwal({ search: sanitizeSearch(req.query.search), user: req.user, jid: req.params.jid, limit: req.query.limit });
    return res.status(200).json(data);
  } catch (error) {
    console.error('[SearchController] soalByJadwal:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.ruang = async (req, res) => {
  try {
    const data = await searchService.searchRuang({ search: sanitizeSearch(req.query.search), user: req.user, limit: req.query.limit });
    return res.status(200).json(data);
  } catch (error) {
    console.error('[SearchController] ruang:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.soalKategori = async (req, res) => {
  try {
    const data = await searchService.searchSoalKategori({ search: sanitizeSearch(req.query.search), user: req.user, limit: req.query.limit });
    return res.status(200).json(data);
  } catch (error) {
    console.error('[SearchController] soalKategori:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.mapel = async (req, res) => {
  try {
    const data = await searchService.searchMapel({ search: sanitizeSearch(req.query.search), user: req.user, limit: req.query.limit });
    return res.status(200).json(data);
  } catch (error) {
    console.error('[SearchController] mapel:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};

module.exports.penilai = async (req, res) => {
  try {
    const data = await searchService.searchPenilai({ search: sanitizeSearch(req.query.search), user: req.user, limit: req.query.limit });
    return res.status(200).json(data);
  } catch (error) {
    console.error('[SearchController] penilai:', error);
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
};
