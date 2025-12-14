const { Op, Sequelize } = require('sequelize');
const path = require('path');
const { existsSync, rmSync } = require('fs');
const db = require('../configs/Database.js');
const Sekolah = require('../models/SekolahModel.js');
const User = require('../models/UserModel.js');
const Soal = require('../models/SoalModel.js');
const SoalKategori = require('../models/SoalKategoriModel.js');
const { getPagination, getPagingData } = require('../utils/Pagination.js');
const { syncSekolahStorageUsedBytes, isWithin } = require('../utils/StorageUsage.js');

module.exports.getStats = async (req, res) => {
  try {
    const sekolahCount = await Sekolah.count();
    const operatorCount = await User.count({ where: { role: 'OPERATOR' } });
    const totalStorageUsedBytes = (await Sekolah.sum('storageUsedBytes')) || 0;
    const totalMaxStorageBytes = (await Sekolah.sum('maxStorageBytes')) || 0;
    return res.status(200).json({
      sekolahCount,
      operatorCount,
      totalStorageUsedBytes,
      totalMaxStorageBytes
    });
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.getSekolahs = async (req, res) => {
  const { page, size, search } = req.query;
  const safeSearch = String(search || '');
  const { limit, offset } = getPagination(page, size);

  try {
    const datas = await Sekolah.findAndCountAll({
      subQuery: false,
      where: {
        [Op.or]: [
          {
            name: {
              [Op.substring]: safeSearch
            }
          }
        ]
      },
      attributes: [
        'id',
        'name',
        'maxStorageBytes',
        'storageUsedBytes',
        [
          Sequelize.literal("(SELECT COUNT(*) FROM users u WHERE u.sekolahId = sekolahs.id AND u.role = 'OPERATOR')"),
          'operatorCount'
        ],
        [
          Sequelize.literal("(SELECT COUNT(*) FROM users u WHERE u.sekolahId = sekolahs.id AND u.role = 'PENILAI')"),
          'penilaiCount'
        ]
      ],
      order: [['name', 'asc']],
      limit,
      offset
    });

    return res.status(200).json(getPagingData(datas, page, size));
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.selectSekolahs = async (req, res) => {
  const { search } = req.query;
  const safeSearch = String(search || '');
  const parsedLimit = Number(req.query?.limit);
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 50) : 20;

  try {
    const datas = await Sekolah.findAll({
      where: {
        name: {
          [Op.substring]: safeSearch
        }
      },
      attributes: [
        'id',
        ['name', 'text']
      ],
      order: [['name', 'asc']],
      limit
    });
    return res.status(200).json(datas);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.getSekolah = async (req, res) => {
  try {
    const { sekolah, usedBytes } = await syncSekolahStorageUsedBytes(req.params.id);
    return res.status(200).json({ ...sekolah.toJSON(), storageUsedBytes: usedBytes });
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.store = async (req, res) => {
  const { name } = req.body;
  if (!name) {
    return sendStatus(res, 406, 'Data yang dikirim tidak lengkap');
  }

  const maxStorageBytes = req.body.maxStorageBytes;
  const parsedMax = Number(maxStorageBytes);
  const safeMax = Number.isFinite(parsedMax) && parsedMax >= 0 ? parsedMax : 0;

  const operatorName = req.body.operatorName;
  const operatorEmail = req.body.operatorEmail;
  const operatorPassword = req.body.operatorPassword;

  const tr = await db.transaction();
  try {
    if (req.params?.id) {
      await Sekolah.update({ name, maxStorageBytes: safeMax }, {
        where: {
          id: req.params.id
        },
        transaction: tr
      });
      await tr.commit();
      return sendStatus(res, 201, 'Data berhasil disimpan');
    }

    const sekolah = await Sekolah.create({ name, maxStorageBytes: safeMax }, { transaction: tr });

    const hasOperator = operatorEmail && operatorPassword && operatorName;
    if (hasOperator) {
      await User.create({
        name: operatorName,
        email: operatorEmail,
        password: operatorPassword,
        role: 'OPERATOR',
        sekolahId: sekolah.id
      }, { transaction: tr });
    }

    await tr.commit();
    return sendStatus(res, 201, 'Data berhasil disimpan');
  } catch (error) {
    await tr.rollback();
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
};

module.exports.destroy = async (req, res) => {
  const sekolahId = req.params.id;

  const tr = await db.transaction();
  try {
    const sekolah = await Sekolah.findByPk(sekolahId, { transaction: tr });
    if (!sekolah) {
      await tr.rollback();
      return sendStatus(res, 404, 'Data sekolah tidak ditemukan');
    }

    const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
    const assetsBase = basePath ? path.resolve(basePath, 'assets') : null;

    if (basePath && assetsBase && typeof sekolah.opt?.kop === 'string' && sekolah.opt.kop.startsWith('/assets/kop/')) {
      const allowedKopBase = path.resolve(assetsBase, 'kop');
      const fullKop = path.resolve(basePath, '.' + sekolah.opt.kop);
      if (isWithin(allowedKopBase, fullKop) && existsSync(fullKop)) {
        rmSync(fullKop, { force: true });
      }
    }

    if (basePath && assetsBase) {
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
        raw: true,
        transaction: tr
      });

      for (const s of soals) {
        const dir = path.resolve(assetsBase, String(s.id));
        if (isWithin(assetsBase, dir) && existsSync(dir)) {
          rmSync(dir, { recursive: true, force: true });
        }
      }
    }

    await Sekolah.destroy({
      where: {
        id: sekolahId
      },
      transaction: tr
    });

    await tr.commit();
    return sendStatus(res, 202, 'Data berhasil dihapus');
  } catch (error) {
    await tr.rollback();
    return sendStatus(res, 500, 'Data gagal dihapus: ' + error.message);
  }
};

const sendStatus = (res, status, text) => {
  return res.status(status).json({ message: text });
};
