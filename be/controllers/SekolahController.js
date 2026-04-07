const Sekolah = require("../models/SekolahModel.js");
const { extname } = require('path');
const { existsSync, rmSync, mkdirSync } = require("fs");
const path = require('path');
const Mapel = require("../models/MapelModel.js");
const User = require("../models/UserModel.js");
const Peserta = require("../models/PesertaModel.js");
const Soal = require("../models/SoalModel.js");
const SoalKategori = require("../models/SoalKategoriModel.js");
const JadwalKategori = require("../models/JadwalKategoriModel.js");
const Jadwal = require("../models/JadwalModel.js");
const { assertSekolahStorageQuota, applySekolahStorageDelta, getFileSizeSafe, isWithin } = require('../utils/StorageUsage.js');
require('dotenv').config();


module.exports.getData = async (req, res) => {
  try {
    const sekolah = await Sekolah.findByPk(req.user.sekolahId);
    return res.status(200).json(sekolah);
  } catch (error) {
    return res.status(500).json({ message: 'Tidak dapat memuat data: ' + error.message });
  }
}

module.exports.updateSekolah = async (req, res) => {
  try {
    const { name, opt } = req.body;
    if (!name) {
      return res.status(406).json({ message: 'Data yang dikirim tidak lengkap' });
    }

    let jopt = { opt: null, address: null };
    try {
      const parsed = opt ? JSON.parse(opt) : null;
      if (parsed && typeof parsed === 'object') {
        jopt = parsed;
      }
    } catch (e) { void e; }

    let kopName = '';
    const sekolah = await Sekolah.findByPk(req.user.sekolahId);
    if (!sekolah) {
      return res.status(406).json({ message: 'Data sekolah tidak ditemukan' });
    }

    jopt['kop'] = sekolah.opt?.kop;

    if (req.files && Object.keys(req.files).length) {
      const kop = req.files.kop;
      if (!kop) {
        return res.status(406).json({ message: 'File kop tidak ditemukan' });
      }

      if (kop.size > 2 * 1024 * 1024) {
        return res.status(406).json({ message: 'File kop tidak boleh lebih dari 2MB' });
      }

      const ext = extname(kop.name);
      const allowedExt = ['.jpg', '.jpeg', '.png'];
      if (!allowedExt.includes(ext)) {
        return res.status(406).json({ message: 'File kop hanya boleh berekstensi jpg, jpeg, atau png' });
      }

      const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
      let removedBytes = 0;
      let oldFullPath = null;
      if (basePath && typeof sekolah.opt?.kop === 'string' && sekolah.opt.kop.startsWith('/assets/kop/')) {
        const assetsBase = path.resolve(basePath, 'assets');
        const allowedBase = path.resolve(assetsBase, 'kop');
        const fullPath = path.resolve(basePath, '.' + sekolah.opt.kop);
        if (isWithin(allowedBase, fullPath) && existsSync(fullPath)) {
          removedBytes = getFileSizeSafe(fullPath);
          oldFullPath = fullPath;
        }
      }

      await assertSekolahStorageQuota({ sekolahId: req.user.sekolahId, bytesToAdd: kop.size, bytesToRemove: removedBytes });

      if (oldFullPath && existsSync(oldFullPath)) {
        rmSync(oldFullPath);
      }

      if (!process.env.APP_ASSETS_PATH) {
        return res.status(500).json({ message: 'APP_ASSETS_PATH belum dikonfigurasi' });
      }

      mkdirSync(path.resolve(process.env.APP_ASSETS_PATH, 'assets', 'kop'), { recursive: true });

      kopName = `/assets/kop/${kop.md5}-${Date.now()}${ext}`;
      await kop.mv(`${process.env.APP_ASSETS_PATH}${kopName}`);
      jopt['kop'] = kopName;

      const delta = kop.size - removedBytes;
      if (delta) {
        await applySekolahStorageDelta(req.user.sekolahId, delta);
      }
    }

    const update = await sekolah.update({ name, opt: jopt });
    if (update) {
      return res.status(202).json({ message: 'Data berhasil disimpan' });
    }
    return res.status(500).json({ message: 'Data gagal disimpan' });
  } catch (error) {
    return res.status(500).json({ message: 'Data gagal disimpan: ' + error.message });
  }
}

module.exports.getStatus = async (req, res) => {
  try {
    const sekolah = await Sekolah.findByPk(req.user.sekolahId, { attributes: ['id', 'maxStorageBytes', 'storageUsedBytes'] });
    const isOperatorLike = req.user.role === 'OPERATOR' || req.user.role === 'SUPERADMIN';

    const mapel = await Mapel.count({
      where: {
        sekolahId: req.user.sekolahId
      }
    });

    const penilai = await User.count({
      where: {
        role: 'PENILAI',
        sekolahId: req.user.sekolahId
      }
    });
    const peserta = await Peserta.count({
      where: {
        sekolahId: req.user.sekolahId
      }
    });
    const soal = isOperatorLike ? await Soal.count({
      include: [
        {
          model: SoalKategori,
          required: true,
          where: {
            sekolahId: req.user.sekolahId
          },
          attributes: []
        }
      ]
    }) : await Soal.count({
      include: [
        {
          model: SoalKategori,
          required: true,
          where: {
            sekolahId: req.user.sekolahId
          },
          attributes: []
        },
        {
          model: User,
          required: true,
          where: {
            id: req.user.id
          },
          attributes: []
        }
      ]
    });
    const jadwal = isOperatorLike ? await Jadwal.count({
      include: [
        {
          model: JadwalKategori,
          required: true,
          where: {
            sekolahId: req.user.sekolahId
          },
          attributes: []
        }
      ]
    }) : await Jadwal.count({
      include: [
        {
          model: JadwalKategori,
          required: true,
          where: {
            sekolahId: req.user.sekolahId
          },
          attributes: []
        },
        {
          model: User,
          required: true,
          where: {
            id: req.user.id
          },
          attributes: []
        }
      ]
    });

    return res.json({
      mapel,
      penilai,
      peserta,
      soal,
      jadwal,
      maxStorageBytes: sekolah?.maxStorageBytes ?? 0,
      storageUsedBytes: sekolah?.storageUsedBytes ?? 0
    });
  } catch (error) {
    res.status(500).json({ message: 'Tidak dapat memuat data: ' + error.message });
  }
}