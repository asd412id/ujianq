const { existsSync, rmSync } = require('fs');
const path = require('path');
const SoalKategoriRepository = require('../repositories/SoalKategoriRepository');
const SoalKategori = require('../models/SoalKategoriModel');
const Soal = require('../models/SoalModel');
const { syncSekolahStorageUsedBytes } = require('../utils/StorageUsage');

const repo = new SoalKategoriRepository(SoalKategori, Soal);

async function list({ sekolahId, page, size, search }) {
  return repo.findAllPaginated({ sekolahId, search, page, size });
}

async function findOne(id, sekolahId) {
  return repo.findByIdAndSekolah(id, sekolahId);
}

async function save({ id, name, desc, sekolahId }) {
  if (!name) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }
  if (id) {
    await repo.updateByIdAndSekolah(id, sekolahId, { name, desc });
  } else {
    await repo.createForSekolah({ name, desc }, sekolahId);
  }
  return { message: 'Data berhasil disimpan', status: 201 };
}

async function remove(id, sekolahId) {
  const soals = await repo.findSoalsByKategoriId(id, sekolahId);

  const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
  const assetsBase = basePath ? path.resolve(basePath, 'assets') : null;

  // Collect directories to delete
  const dirsToDelete = [];
  if (soals.length && assetsBase) {
    soals.forEach(v => {
      const targetDir = path.resolve(assetsBase, String(v.id));
      if (targetDir.startsWith(assetsBase + path.sep) && existsSync(targetDir)) {
        dirsToDelete.push(targetDir);
      }
    });
  }

  // DB delete first, then filesystem
  await repo.destroyByIdAndSekolah(id, sekolahId);

  for (const dir of dirsToDelete) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch (e) {
      console.error('[SoalKategoriService] Failed to delete asset dir:', dir, e.message);
    }
  }

  await syncSekolahStorageUsedBytes(sekolahId);
  return { message: 'Data berhasil dihapus', status: 202 };
}

module.exports = { list, findOne, save, remove };
