const { existsSync, rmSync } = require("fs");
const path = require('path');
const { col, fn, Op } = require("sequelize");
const Mapel = require("../models/MapelModel.js");
const SoalItem = require("../models/SoalItemModel.js");
const SoalKategori = require("../models/SoalKategoriModel.js");
const Soal = require("../models/SoalModel.js");
const User = require("../models/UserModel.js");
const { getPagination, getPagingData } = require("../utils/Pagination.js");
const { syncSekolahStorageUsedBytes } = require('../utils/StorageUsage.js');

module.exports.getSoals = async (req, res) => {
  const { page, size, search } = req.query;
  const safeSearch = String(search || '');
  const { limit, offset } = getPagination(page, size);

  try {
    const isOperatorLike = req.user.role === 'OPERATOR' || req.user.role === 'SUPERADMIN';
    const datas = isOperatorLike ? await Soal.findAndCountAll({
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
        soalKategoryId: req.params.katid
      },
      attributes: {
        include: [
          [fn('count', col('soal_items.id')), 'soal_count']
        ]
      },
      include: [
        {
          model: SoalItem,
          attributes: []
        },
        {
          model: Mapel,
          attributes: ['name']
        }
      ],
      order: [
        ['name', 'asc']
      ],
      distinct: true,
      group: ['id'],
      limit: limit,
      offset: offset
    }) : await Soal.findAndCountAll({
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
        soalKategoryId: req.params.katid,
        userId: { [Op.eq]: req.user.id }
      },
      attributes: {
        include: [
          [fn('count', col('soal_items.id')), 'soal_count']
        ]
      },
      include: [
        {
          model: SoalItem,
          attributes: []
        },
        {
          model: Mapel,
          attributes: ['name']
        }
      ],
      order: [
        ['name', 'asc']
      ],
      distinct: true,
      group: ['id'],
      limit: limit,
      offset: offset
    });

    return res.status(200).json(getPagingData(datas, page, size));
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

module.exports.getSoal = async (req, res) => {
  try {
    const data = await Soal.findOne({
      where: {
        id: req.params.id,
        soalKategoryId: req.params.katid
      },
      include: [SoalKategori, SoalItem],
      order: [
        [SoalItem, 'num', 'asc']
      ]
    });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
}

module.exports.store = async (req, res) => {
  let { name, desc, mapelId, userId } = req.body;
  if (!name || !mapelId) {
    return sendStatus(res, 406, 'Data yang dikirim tidak lengkap');
  }

  try {
    const isOperatorLike = req.user.role === 'OPERATOR' || req.user.role === 'SUPERADMIN';
    if (req.params?.id) {
      if (!isOperatorLike) {
        await Soal.update({ name, desc, mapelId: mapelId, userId: req.user.id }, {
          where: {
            id: req.params.id,
            soalKategoryId: req.params.katid
          }
        });
      } else {
        await Soal.update({ name, desc, mapelId: mapelId, userId: (userId !== '' ? userId : null) }, {
          where: {
            id: req.params.id,
            soalKategoryId: req.params.katid
          }
        });
      }
    } else {
      if (!isOperatorLike) {
        await Soal.create({ name, desc, mapelId: mapelId, userId: req.user.id, soalKategoryId: req.params.katid });
      } else {
        await Soal.create({ name, desc, mapelId: mapelId, userId: (userId !== '' ? userId : null), soalKategoryId: req.params.katid });
      }
    }
    return sendStatus(res, 201, 'Data berhasil disimpan');
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
}

module.exports.destroy = async (req, res) => {
  try {
    const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
    if (basePath) {
      const assetsBase = path.resolve(basePath, 'assets');
      const targetDir = path.resolve(assetsBase, String(req.params.id));
      if ((targetDir.startsWith(assetsBase + path.sep) || targetDir === assetsBase) && existsSync(targetDir)) {
        rmSync(targetDir, { recursive: true, force: true });
      }
    }
    await Soal.destroy({
      where: {
        id: req.params.id,
        soalKategoryId: req.params.katid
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