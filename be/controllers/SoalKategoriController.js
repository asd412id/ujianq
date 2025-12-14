const { existsSync, rmSync } = require("fs");
const path = require('path');
const { col, fn, Op } = require("sequelize");
const SoalKategori = require("../models/SoalKategoriModel.js");
const Soal = require("../models/SoalModel.js");
const { getPagination, getPagingData } = require("../utils/Pagination.js");
const { syncSekolahStorageUsedBytes } = require('../utils/StorageUsage.js');

module.exports.getSoalKategoris = async (req, res) => {
  const { page, size, search } = req.query;
  const safeSearch = String(search || '');
  const { limit, offset } = getPagination(page, size);

  try {
    const datas = await SoalKategori.findAndCountAll({
      subQuery: false,
      where: {
        [Op.or]: [
          {
            name: {
              [Op.substring]: safeSearch
            }
          },
          {
            desc: {
              [Op.substring]: safeSearch
            }
          }
        ],
        sekolahId: req.user.sekolahId
      },
      attributes: {
        include: [
          [fn('count', col('soals.id')), 'soal_count']
        ]
      },
      include: [
        {
          model: Soal,
          attributes: []
        }
      ],
      order: [
        ['createdAt', 'desc']
      ],
      group: ['id'],
      limit: limit,
      offset: offset,
      distinct: true
    });
    return res.status(200).json(getPagingData(datas, page, size));
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

module.exports.getSoalKategori = async (req, res) => {
  try {
    const data = await SoalKategori.findOne({
      where: {
        id: req.params.id,
        sekolahId: req.user.sekolahId
      }
    });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
}

module.exports.store = async (req, res) => {
  const { name, desc } = req.body;
  if (!name) {
    return sendStatus(res, 406, 'Data yang dikirim tidak lengkap');
  }

  try {
    if (req.params?.id) {
      await SoalKategori.update({ name, desc }, {
        where: {
          id: req.params.id,
          sekolahId: req.user.sekolahId
        }
      });
    } else {
      await SoalKategori.create({ name, desc, sekolahId: req.user.sekolahId });
    }
    return sendStatus(res, 201, 'Data berhasil disimpan');
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan');
  }
}

module.exports.destroy = async (req, res) => {
  try {
    const soals = await Soal.findAll({
      where: {
        soalKategoryId: req.params.id
      },
      attributes: ['id']
    });

    const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
    const assetsBase = basePath ? path.resolve(basePath, 'assets') : null;

    if (soals.length) {
      soals.forEach(v => {
        if (!assetsBase) return;
        const targetDir = path.resolve(assetsBase, String(v.id));
        if ((targetDir.startsWith(assetsBase + path.sep) || targetDir === assetsBase) && existsSync(targetDir)) {
          rmSync(targetDir, { recursive: true, force: true });
        }
      });
    }

    await SoalKategori.destroy({
      where: {
        id: req.params.id,
        sekolahId: req.user.sekolahId
      }
    });

    await syncSekolahStorageUsedBytes(req.user.sekolahId);
    return sendStatus(res, 202, 'Data berhasil dihapus');
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal dihapus');
  }
}

const sendStatus = (res, status, text) => {
  return res.status(status).json({ message: text });
}