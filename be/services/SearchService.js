const SearchRepository = require('../repositories/SearchRepository');
const Soal = require('../models/SoalModel');
const Mapel = require('../models/MapelModel');
const Peserta = require('../models/PesertaModel');
const User = require('../models/UserModel');
const SoalKategori = require('../models/SoalKategoriModel');
const JadwalKategori = require('../models/JadwalKategoriModel');
const { isOperatorLike } = require('../utils/ResponseHelper');

const repo = new SearchRepository(Soal, Mapel, Peserta, User, SoalKategori, JadwalKategori);

/**
 * Parse and clamp limit from raw query value.
 */
function getSearchLimit(rawLimit) {
  const parsed = Number(rawLimit);
  const limit = Number.isFinite(parsed) && parsed > 0 ? parsed : 20;
  return Math.min(limit, 50);
}

async function searchSoal({ search, user, limit }) {
  const safeLimit = getSearchLimit(limit);
  return repo.searchSoals({
    search,
    sekolahId: user.sekolahId,
    userId: user.id,
    isOperatorLike: isOperatorLike(user),
    limit: safeLimit
  });
}

async function searchSoalByJadwal({ search, user, jid, limit }) {
  const safeLimit = getSearchLimit(limit);
  return repo.searchSoalsByJadwal({
    search,
    sekolahId: user.sekolahId,
    userId: user.id,
    isOperatorLike: isOperatorLike(user),
    jid,
    limit: safeLimit
  });
}

async function searchRuang({ search, user, limit }) {
  const safeLimit = getSearchLimit(limit);
  return repo.searchRuangs({
    search,
    sekolahId: user.sekolahId,
    limit: safeLimit
  });
}

async function searchSoalKategori({ search, user, limit }) {
  const safeLimit = getSearchLimit(limit);
  return repo.searchSoalKategori({
    search,
    sekolahId: user.sekolahId,
    limit: safeLimit
  });
}

async function searchMapel({ search, user, limit }) {
  const safeLimit = getSearchLimit(limit);
  return repo.searchMapels({
    search,
    sekolahId: user.sekolahId,
    limit: safeLimit
  });
}

async function searchPenilai({ search, user, limit }) {
  const safeLimit = getSearchLimit(limit);
  return repo.searchPenilais({
    search,
    sekolahId: user.sekolahId,
    limit: safeLimit
  });
}

module.exports = { searchSoal, searchSoalByJadwal, searchRuang, searchSoalKategori, searchMapel, searchPenilai };
