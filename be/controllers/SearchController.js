const searchService = require('../services/SearchService');
const { sendStatus } = require('../utils/ResponseHelper');

module.exports.soal = async (req, res) => {
  try {
    const data = await searchService.searchSoal({ search: req.query.search, user: req.user, limit: req.query.limit });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.soalByJadwal = async (req, res) => {
  try {
    const data = await searchService.searchSoalByJadwal({ search: req.query.search, user: req.user, jid: req.params.jid, limit: req.query.limit });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.ruang = async (req, res) => {
  try {
    const data = await searchService.searchRuang({ search: req.query.search, user: req.user, limit: req.query.limit });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.soalKategori = async (req, res) => {
  try {
    const data = await searchService.searchSoalKategori({ search: req.query.search, user: req.user, limit: req.query.limit });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.mapel = async (req, res) => {
  try {
    const data = await searchService.searchMapel({ search: req.query.search, user: req.user, limit: req.query.limit });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.penilai = async (req, res) => {
  try {
    const data = await searchService.searchPenilai({ search: req.query.search, user: req.user, limit: req.query.limit });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};
