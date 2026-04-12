const PesertaRepository = require('../repositories/PesertaRepository');
const Peserta = require('../models/PesertaModel.js');
const Sekolah = require('../models/SekolahModel.js');
const { cacheDel, cacheSet } = require('../utils/RedisCache');

const repo = new PesertaRepository(Peserta, Sekolah);

async function list({ sekolahId, page, size, search }) {
  const data = await repo.findAllPaginated({ sekolahId, page, size, search });
  return { data, status: 200 };
}

async function findOne(id, sekolahId) {
  const data = await repo.findByIdAndSekolah(id, sekolahId);
  return { data, status: 200 };
}

async function save({ id, name, jk, username, password, ruang, sekolahId }) {
  // Check duplicate username
  const checkUsername = await repo.findByUsernameInSekolah(username, sekolahId, id);
  if (checkUsername) {
    return { error: `Username "${username}" sudah digunakan`, status: 406 };
  }

  if (id) {
    // Update
    if (!name || !username) {
      return { error: 'Data yang dikirim tidak lengkap', status: 406 };
    }

    const data = { name, username, ruang };
    if (password) {
      data.password = password;
      data.password_plain = password;
    }

    await repo.updateByIdAndSekolah(id, sekolahId, data);
  } else {
    // Create
    if (!name || !username || !password) {
      return { error: 'Data yang dikirim tidak lengkap', status: 406 };
    }

    await repo.createForSekolah({
      name,
      jk,
      username,
      password,
      password_plain: password,
      ruang,
      sekolahId
    });
  }

  return { message: 'Data berhasil disimpan', status: 201 };
}

async function remove({ id, sekolahId, ruang }) {
  let destroyed = null;

  if (id === 'all') {
    if (ruang) {
      destroyed = await repo.destroyByRuangAndSekolah(ruang, sekolahId);
    } else {
      destroyed = await repo.destroyAllBySekolah(sekolahId);
    }
  } else {
    destroyed = await repo.destroyByIdAndSekolah(id, sekolahId);
  }

  if (destroyed) {
    return { message: 'Data berhasil dihapus', status: 202 };
  }
  return { error: 'Data gagal dihapus', status: 500 };
}

async function importExcel(dataArray, sekolahId) {
  const arr = Array.isArray(dataArray) ? dataArray : [];
  if (!arr.length) {
    return { message: 'Tidak ada data yang diimpor', status: 200 };
  }

  // Filter valid rows
  const validRows = arr.filter(v => v.username !== '' && v.name !== '' && v.password !== '');
  if (!validRows.length) {
    return { message: 'Tidak ada data valid yang diimpor', status: 200 };
  }

  const tr = await repo.model.sequelize.transaction();
  try {
    // Pre-fetch existing usernames in one query
    const usernames = validRows.map(v => v.username);
    const existing = await repo.findAllByUsernamesInSekolah(usernames, sekolahId, { transaction: tr });
    const existingMap = new Map(existing.map(p => [p.username, p]));

    let count = 0;
    const updatedPesertaIds = [];
    for (const v of validRows) {
      const { username, name, jk, password, ruang } = v;
      const found = existingMap.get(username);
      if (found) {
        await repo.updateById(found.id, {
          username, name, jk, password, password_plain: password, ruang, token: null
        }, { transaction: tr });
        updatedPesertaIds.push(String(found.id));
      } else {
        await repo.createForSekolah({
          username, name, jk, password, password_plain: password, ruang, sekolahId
        }, { transaction: tr });
      }
      count++;
    }
    await tr.commit();

    // Revoke cached auth for updated existing participants immediately
    if (updatedPesertaIds.length) {
      const ids = Array.from(new Set(updatedPesertaIds));
      await Promise.all(ids.flatMap(id => [
        cacheDel(`auth:peserta:${id}`),
        cacheSet(`auth:peserta:token:${id}`, '__REVOKED__', 300)
      ])).catch(() => {});
    }

    return { message: count + ' data berhasil diimpor', status: 201 };
  } catch (error) {
    await tr.rollback();
    throw error;
  }
}

async function getRuangs(sekolahId) {
  const data = await repo.findDistinctRuangs(sekolahId);
  return { data, status: 200 };
}

async function getPesertasByRuang(ruang, sekolahId) {
  const data = await repo.findByRuangAndSekolah(ruang, sekolahId, { includePasswordPlain: true });
  return { data, status: 200 };
}

async function resetLogin(id, sekolahId) {
  const peserta = await repo.findByIdAndSekolah(id, sekolahId);
  if (!peserta) {
    return { error: 'Data peserta tidak ditemukan', status: 404 };
  }
  await repo.resetTokenById(id);
  // Force immediate logout on next request (avoid cache->DB race).
  // Do NOT clear exam session keys here, reset login should not reset/stop exam state.
  await Promise.all([
    cacheDel(`auth:peserta:${id}`),
    cacheSet(`auth:peserta:token:${id}`, '__REVOKED__', 300)
  ]).catch(() => {});
  return { message: 'Data login ' + peserta.name + ' berhasil direset', status: 202 };
}

async function resetAll(sekolahId) {
  await repo.resetAllTokensBySekolah(sekolahId);
  const pesertas = await repo.findAll({ where: { sekolahId }, attributes: ['id'], raw: true });
  const ids = pesertas.map(p => p.id);
  await Promise.all(ids.flatMap(id => [
    cacheDel(`auth:peserta:${id}`),
    cacheSet(`auth:peserta:token:${id}`, '__REVOKED__', 300)
  ])).catch(() => {});
  return { message: 'Semua data login berhasil direset', status: 202 };
}

module.exports = { list, findOne, save, remove, importExcel, getRuangs, getPesertasByRuang, resetLogin, resetAll };
