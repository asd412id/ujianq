const path = require('path');
const { promises: fsp, existsSync } = require('fs');
const Soal = require('../models/SoalModel.js');
const SoalKategori = require('../models/SoalKategoriModel.js');
const Sekolah = require('../models/SekolahModel.js');

const getBasePath = () => {
  const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
  if (!basePath) {
    throw new Error('APP_ASSETS_PATH belum dikonfigurasi');
  }
  return basePath;
};

const isWithin = (base, target) => {
  const safeBase = path.resolve(base);
  const safeTarget = path.resolve(target);
  return safeTarget === safeBase || safeTarget.startsWith(safeBase + path.sep);
};

const getFileSizeSafe = async (fullPath) => {
  try {
    const st = await fsp.stat(fullPath);
    return st.size;
  } catch {
    return 0;
  }
};

const getDirSizeSafe = async (dirPath) => {
  try {
    const stat = await fsp.stat(dirPath);
    if (!stat.isDirectory()) return stat.size;

    const entries = await fsp.readdir(dirPath, { withFileTypes: true });
    const sizes = await Promise.all(
      entries.map((entry) => {
        const full = path.join(dirPath, entry.name);
        if (entry.isDirectory()) return getDirSizeSafe(full);
        if (entry.isFile()) return getFileSizeSafe(full);
        return 0;
      })
    );
    return sizes.reduce((sum, s) => sum + s, 0);
  } catch {
    return 0;
  }
};

const getSoalIdsBySekolah = async (sekolahId) => {
  const soals = await Soal.findAll({
    include: [
      {
        model: SoalKategori,
        required: true,
        where: {
          sekolahId
        },
        attributes: []
      }
    ],
    attributes: ['id'],
    raw: true
  });

  return soals.map((s) => String(s.id));
};

const getSekolahStorageUsedBytes = async (sekolahId) => {
  const sekolah = await Sekolah.findByPk(sekolahId);
  if (!sekolah) {
    throw new Error('Data sekolah tidak ditemukan');
  }

  const basePath = getBasePath();
  const assetsBase = path.resolve(basePath, 'assets');

  let total = 0;

  if (typeof sekolah.opt?.kop === 'string' && sekolah.opt.kop.startsWith('/assets/kop/')) {
    const allowedKopBase = path.resolve(assetsBase, 'kop');
    const fullKop = path.resolve(basePath, '.' + sekolah.opt.kop);
    if (isWithin(allowedKopBase, fullKop)) {
      total += await getFileSizeSafe(fullKop);
    }
  }

  const soalIds = await getSoalIdsBySekolah(sekolahId);
  const dirSizes = await Promise.all(
    soalIds.map((soalId) => {
      const targetDir = path.resolve(assetsBase, soalId);
      if (isWithin(assetsBase, targetDir)) return getDirSizeSafe(targetDir);
      return 0;
    })
  );
  total += dirSizes.reduce((sum, s) => sum + s, 0);

  return { sekolah, usedBytes: total };
};

const syncSekolahStorageUsedBytes = async (sekolahId) => {
  const { sekolah, usedBytes } = await getSekolahStorageUsedBytes(sekolahId);
  const current = Number(sekolah.storageUsedBytes) || 0;
  const next = Number(usedBytes) || 0;
  if (current !== next) {
    await sekolah.update({ storageUsedBytes: next });
  }
  return { sekolah, usedBytes: next };
};

const applySekolahStorageDelta = async (sekolahId, deltaBytes) => {
  const { fn, col, literal } = Sekolah.sequelize;
  const delta = Math.trunc(Number(deltaBytes) || 0);
  if (!delta) {
    return;
  }

  await Sekolah.update({
    storageUsedBytes: fn('GREATEST', literal('storageUsedBytes + ' + String(Number.isFinite(delta) ? delta : 0)), 0)
  }, {
    where: {
      id: sekolahId
    }
  });
};

const assertSekolahStorageQuota = async ({ sekolahId, bytesToAdd = 0, bytesToRemove = 0 }) => {
  const add = Number(bytesToAdd) || 0;
  const remove = Number(bytesToRemove) || 0;
  if (add <= 0 && remove <= 0) {
    return;
  }

  const sekolah = await Sekolah.findByPk(sekolahId, { attributes: ['id', 'maxStorageBytes', 'storageUsedBytes'] });
  if (!sekolah) {
    throw new Error('Data sekolah tidak ditemukan');
  }

  const usedBytes = Number(sekolah.storageUsedBytes) || 0;
  const maxBytes = Number(sekolah.maxStorageBytes) || 0;
  if (maxBytes <= 0) {
    return;
  }

  const after = Math.max(0, usedBytes - remove) + add;
  if (after > maxBytes) {
    throw new Error('Kuota penyimpanan sekolah tidak mencukupi');
  }
};

module.exports = {
  getSekolahStorageUsedBytes,
  syncSekolahStorageUsedBytes,
  assertSekolahStorageQuota,
  applySekolahStorageDelta,
  getFileSizeSafe,
  getDirSizeSafe,
  isWithin
};
