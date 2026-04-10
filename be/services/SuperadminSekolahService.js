const path = require('path');
const { existsSync, rmSync } = require('fs');
const SuperadminSekolahRepository = require('../repositories/SuperadminSekolahRepository');
const Sekolah = require('../models/SekolahModel.js');
const User = require('../models/UserModel.js');
const Soal = require('../models/SoalModel.js');
const SoalKategori = require('../models/SoalKategoriModel.js');
const db = require('../configs/Database.js');
const { syncSekolahStorageUsedBytes, isWithin } = require('../utils/StorageUsage.js');
const { cacheGet, cacheSet } = require('../utils/RedisCache');

const repo = new SuperadminSekolahRepository(Sekolah, User, Soal, SoalKategori);

async function getStats() {
  const cacheKey = 'superadmin:stats';
  const cached = await cacheGet(cacheKey);
  if (cached) return { data: cached, status: 200 };

  const [sekolahCount, operatorCount, totalStorageUsedBytes, totalMaxStorageBytes] = await Promise.all([
    repo.getSekolahCount(),
    repo.getOperatorCount(),
    repo.getTotalStorageUsedBytes(),
    repo.getTotalMaxStorageBytes()
  ]);
  const data = { sekolahCount, operatorCount, totalStorageUsedBytes, totalMaxStorageBytes };
  await cacheSet(cacheKey, data, 60);
  return {
    data,
    status: 200
  };
}

async function list({ page, size, search }) {
  const data = await repo.findAllPaginated({ page, size, search });
  return { data, status: 200 };
}

async function select({ search, limit }) {
  const parsedLimit = Number(limit);
  const safeLimit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 50) : 20;
  const data = await repo.findForSelect({ search, limit: safeLimit });
  return { data, status: 200 };
}

async function findOne(id) {
  const { sekolah, usedBytes } = await syncSekolahStorageUsedBytes(id);
  return { data: { ...sekolah.toJSON(), storageUsedBytes: usedBytes }, status: 200 };
}

async function save({ id, name, maxStorageBytes, operatorName, operatorEmail, operatorPassword }) {
  if (!name) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }

  const parsedMax = Number(maxStorageBytes);
  const safeMax = Number.isFinite(parsedMax) && parsedMax >= 0 ? parsedMax : 0;

  const tr = await db.transaction();
  try {
    if (id) {
      await repo.updateById(id, { name, maxStorageBytes: safeMax }, tr);
      await tr.commit();
      return { message: 'Data berhasil disimpan', status: 201 };
    }

    await repo.createWithOperator({
      name,
      maxStorageBytes: safeMax,
      operatorName,
      operatorEmail,
      operatorPassword
    }, tr);

    await tr.commit();
    return { message: 'Data berhasil disimpan', status: 201 };
  } catch (error) {
    await tr.rollback();
    throw error;
  }
}

async function remove(id) {
  const tr = await db.transaction();
  try {
    const sekolah = await repo.findByPk(id, { transaction: tr });
    if (!sekolah) {
      await tr.rollback();
      return { error: 'Data sekolah tidak ditemukan', status: 404 };
    }

    const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
    const assetsBase = basePath ? path.resolve(basePath, 'assets') : null;

    // Collect file paths to delete AFTER commit
    const filesToDelete = [];

    if (basePath && assetsBase && typeof sekolah.opt?.kop === 'string' && sekolah.opt.kop.startsWith('/assets/kop/')) {
      const allowedKopBase = path.resolve(assetsBase, 'kop');
      const fullKop = path.resolve(basePath, '.' + sekolah.opt.kop);
      if (isWithin(allowedKopBase, fullKop) && existsSync(fullKop)) {
        filesToDelete.push({ path: fullKop, recursive: false });
      }
    }

    if (basePath && assetsBase) {
      const soals = await repo.findSoalsBySekolahId(id, tr);
      for (const s of soals) {
        const dir = path.resolve(assetsBase, String(s.id));
        if (isWithin(assetsBase, dir) && existsSync(dir)) {
          filesToDelete.push({ path: dir, recursive: true });
        }
      }
    }

    await repo.destroyById(id, tr);
    await tr.commit();

    // Delete files after successful commit
    for (const f of filesToDelete) {
      try {
        rmSync(f.path, { recursive: f.recursive, force: true });
      } catch (e) {
        console.error('[SuperadminSekolahService] Failed to delete asset:', f.path, e.message);
      }
    }

    return { message: 'Data berhasil dihapus', status: 202 };
  } catch (error) {
    await tr.rollback();
    throw error;
  }
}

module.exports = { getStats, list, select, findOne, save, remove };
