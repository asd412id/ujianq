const { extname } = require('path');
const { existsSync, rmSync, mkdirSync } = require('fs');
const path = require('path');
const SekolahRepository = require('../repositories/SekolahRepository');
const Sekolah = require('../models/SekolahModel');
const Mapel = require('../models/MapelModel');
const User = require('../models/UserModel');
const Peserta = require('../models/PesertaModel');
const Soal = require('../models/SoalModel');
const SoalKategori = require('../models/SoalKategoriModel');
const Jadwal = require('../models/JadwalModel');
const JadwalKategori = require('../models/JadwalKategoriModel');
const { isOperatorLike } = require('../utils/ResponseHelper');
const { assertSekolahStorageQuota, applySekolahStorageDelta, getFileSizeSafe, isWithin } = require('../utils/StorageUsage');

const repo = new SekolahRepository(Sekolah, Mapel, User, Peserta, Soal, SoalKategori, Jadwal, JadwalKategori);

async function getData(sekolahId) {
  return repo.findById(sekolahId);
}

async function update({ sekolahId, name, opt, files }) {
  if (!name) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }

  let jopt = { opt: null, address: null };
  try {
    const parsed = opt ? JSON.parse(opt) : null;
    if (parsed && typeof parsed === 'object') {
      jopt = parsed;
    }
  } catch (e) {
    return { error: 'Format data pengaturan tidak valid', status: 406 };
  }

  const sekolah = await repo.findById(sekolahId);
  if (!sekolah) {
    return { error: 'Data sekolah tidak ditemukan', status: 406 };
  }

  jopt['kop'] = sekolah.opt?.kop;

  if (files && Object.keys(files).length) {
    const kop = files.kop;
    if (!kop) {
      return { error: 'File kop tidak ditemukan', status: 406 };
    }

    if (kop.size > 2 * 1024 * 1024) {
      return { error: 'File kop tidak boleh lebih dari 2MB', status: 406 };
    }

    const ext = extname(kop.name);
    const allowedExt = ['.jpg', '.jpeg', '.png'];
    if (!allowedExt.includes(ext)) {
      return { error: 'File kop hanya boleh berekstensi jpg, jpeg, atau png', status: 406 };
    }

    const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
    let removedBytes = 0;
    let oldFullPath = null;
    if (basePath && typeof sekolah.opt?.kop === 'string' && sekolah.opt.kop.startsWith('/assets/kop/')) {
      const assetsBase = path.resolve(basePath, 'assets');
      const allowedBase = path.resolve(assetsBase, 'kop');
      const fullPath = path.resolve(basePath, '.' + sekolah.opt.kop);
      if (isWithin(allowedBase, fullPath) && existsSync(fullPath)) {
        removedBytes = await getFileSizeSafe(fullPath);
        oldFullPath = fullPath;
      }
    }

    await assertSekolahStorageQuota({ sekolahId, bytesToAdd: kop.size, bytesToRemove: removedBytes });

    if (oldFullPath && existsSync(oldFullPath)) {
      rmSync(oldFullPath);
    }

    if (!process.env.APP_ASSETS_PATH) {
      return { error: 'APP_ASSETS_PATH belum dikonfigurasi', status: 500 };
    }

    mkdirSync(path.resolve(process.env.APP_ASSETS_PATH, 'assets', 'kop'), { recursive: true });

    const kopName = `/assets/kop/${kop.md5}-${Date.now()}${ext}`;
    await kop.mv(`${process.env.APP_ASSETS_PATH}${kopName}`);
    jopt['kop'] = kopName;

    const delta = kop.size - removedBytes;
    if (delta) {
      await applySekolahStorageDelta(sekolahId, delta);
    }
  }

  const result = await repo.updateSekolah(sekolah, { name, opt: jopt });
  if (result) {
    return { message: 'Data berhasil disimpan', status: 202 };
  }
  return { error: 'Data gagal disimpan', status: 500 };
}

async function getStatus({ user }) {
  const sekolah = await repo.findByIdWithStorage(user.sekolahId);
  const isOp = isOperatorLike(user);

  const mapel = await repo.countMapel(user.sekolahId);
  const penilai = await repo.countPenilai(user.sekolahId);
  const peserta = await repo.countPeserta(user.sekolahId);
  const soal = isOp
    ? await repo.countSoalAll(user.sekolahId)
    : await repo.countSoalByUser(user.sekolahId, user.id);
  const jadwal = isOp
    ? await repo.countJadwalAll(user.sekolahId)
    : await repo.countJadwalByUser(user.sekolahId, user.id);

  return {
    data: {
      mapel,
      penilai,
      peserta,
      soal,
      jadwal,
      maxStorageBytes: sekolah?.maxStorageBytes ?? 0,
      storageUsedBytes: sekolah?.storageUsedBytes ?? 0
    }
  };
}

module.exports = { getData, update, getStatus };
