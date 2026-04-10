const { existsSync, rmSync } = require('fs');
const path = require('path');
const SoalRepository = require('../repositories/SoalRepository');
const Soal = require('../models/SoalModel');
const SoalItem = require('../models/SoalItemModel');
const Mapel = require('../models/MapelModel');
const SoalKategori = require('../models/SoalKategoriModel');
const { isOperatorLike } = require('../utils/ResponseHelper');
const { syncSekolahStorageUsedBytes } = require('../utils/StorageUsage');
const User = require('../models/UserModel');

const repo = new SoalRepository(Soal, SoalItem, Mapel, SoalKategori);

async function list({ user, katId, page, size, search }) {
  if (isOperatorLike(user)) {
    return repo.findAllPaginated({ katId, search, page, size });
  }
  return repo.findAllPaginatedByUser({ katId, userId: user.id, search, page, size });
}

async function findOne(id, katId, sekolahId) {
  return repo.findByIdAndKategori(id, katId, { sekolahId });
}

async function save({ id, katId, name, desc, mapelId, userId, user }) {
  if (!name || !mapelId) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }

  const isOp = isOperatorLike(user);

  // Resolve the userId: non-operators always use their own id;
  // operators may assign to another user but only within same sekolah
  let resolvedUserId;
  if (!isOp) {
    resolvedUserId = user.id;
  } else {
    resolvedUserId = (userId !== '' && userId != null) ? userId : null;
    if (resolvedUserId && resolvedUserId !== user.id) {
      const target = await User.findByPk(resolvedUserId, { attributes: ['id', 'sekolahId'] });
      if (!target || String(target.sekolahId) !== String(user.sekolahId)) {
        return { error: 'User yang dipilih tidak valid', status: 406 };
      }
    }
  }

  if (id) {
    await repo.updateByIdAndKategori(id, katId, { name, desc, mapelId, userId: resolvedUserId });
  } else {
    await repo.createForKategori({ name, desc, mapelId, userId: resolvedUserId }, katId);
  }
  return { message: 'Data berhasil disimpan', status: 201 };
}

async function remove(id, katId, sekolahId) {
  // DB delete first, then filesystem cleanup
  await repo.destroyByIdAndKategori(id, katId);

  const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
  if (basePath) {
    const assetsBase = path.resolve(basePath, 'assets');
    const targetDir = path.resolve(assetsBase, String(id));
    if (targetDir.startsWith(assetsBase + path.sep) && existsSync(targetDir)) {
      try {
        rmSync(targetDir, { recursive: true, force: true });
      } catch (e) {
        console.error('[SoalService] Failed to delete asset dir:', targetDir, e.message);
      }
    }
  }
  await syncSekolahStorageUsedBytes(sekolahId);
  return { message: 'Data berhasil dihapus', status: 202 };
}

module.exports = { list, findOne, save, remove };
