const { Op, fn, col, literal } = require("sequelize");
const JadwalKategori = require("../models/JadwalKategoriModel.js");
const Mapel = require("../models/MapelModel.js");
const Peserta = require("../models/PesertaModel.js");
const Sekolah = require("../models/SekolahModel.js");
const SoalKategori = require("../models/SoalKategoriModel.js");
const Soal = require("../models/SoalModel.js");
const User = require("../models/UserModel.js");

const getSearchLimit = (req) => {
  const parsed = Number(req.query?.limit);
  const limit = Number.isFinite(parsed) && parsed > 0 ? parsed : 20;
  return Math.min(limit, 50);
};

module.exports.soal = async (req, res) => {
  const { search } = req.query;
  const safeSearch = String(search || '');
  try {
    const limit = getSearchLimit(req);
    const isOperatorLike = req.user.role === 'OPERATOR' || req.user.role === 'SUPERADMIN';
    const data = isOperatorLike ? await Soal.findAll({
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
          },
          {
            '$mapel.name$': {
              [Op.substring]: safeSearch
            }
          },
          {
            '$mapel.desc$': {
              [Op.substring]: safeSearch
            }
          }
        ],
        '$mapel.sekolahId$': { [Op.eq]: req.user.sekolahId }
      },
      attributes: [
        'id',
        [
          literal(
            "CASE WHEN soals.desc IS NULL OR soals.desc = '' THEN soals.name ELSE concat(soals.name, ' (', soals.desc, ')') END"
          ),
          'text'
        ]
      ],
      include: [
        {
          model: Mapel,
          required: true,
          attributes: []
        }
      ],
      order: [
        ['name', 'asc']
      ],
      limit
    }) : await Soal.findAll({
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
          },
          {
            '$mapel.name$': {
              [Op.substring]: safeSearch
            }
          },
          {
            '$mapel.desc$': {
              [Op.substring]: safeSearch
            }
          }
        ],
        '$mapel.sekolahId$': { [Op.eq]: req.user.sekolahId },
        userId: { [Op.eq]: req.user.id }
      },
      attributes: [
        'id',
        [
          literal(
            "CASE WHEN soals.desc IS NULL OR soals.desc = '' THEN soals.name ELSE concat(soals.name, ' (', soals.desc, ')') END"
          ),
          'text'
        ]
      ],
      include: [
        {
          model: Mapel,
          required: true,
          attributes: []
        }
      ],
      order: [
        ['name', 'asc']
      ],
      limit
    });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

module.exports.soalByJadwal = async (req, res) => {
  const { search } = req.query;
  const safeSearch = String(search || '');
  const { jid } = req.params;
  try {
    const limit = getSearchLimit(req);
    const isOperatorLike = req.user.role === 'OPERATOR' || req.user.role === 'SUPERADMIN';

    const kategoriCount = await SoalKategori.count({
      distinct: true,
      col: 'id',
      include: [
        {
          model: JadwalKategori,
          as: 'jadwal_kategories',
          required: true,
          attributes: [],
          where: {
            id: jid
          }
        }
      ],
      where: {
        sekolahId: { [Op.eq]: req.user.sekolahId }
      }
    });

    const shouldFilterByKategori = Number(kategoriCount) > 0;

    if (!shouldFilterByKategori) {
      const data = isOperatorLike ? await Soal.findAll({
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
            },
            {
              '$mapel.name$': {
                [Op.substring]: safeSearch
              }
            },
            {
              '$mapel.desc$': {
                [Op.substring]: safeSearch
              }
            }
          ],
          '$mapel.sekolahId$': { [Op.eq]: req.user.sekolahId }
        },
        attributes: [
          'id',
          [
            literal(
              "CASE WHEN soals.desc IS NULL OR soals.desc = '' THEN soals.name ELSE concat(soals.name, ' (', soals.desc, ')') END"
            ),
            'text'
          ]
        ],
        include: [
          {
            model: Mapel,
            required: true,
            attributes: []
          }
        ],
        order: [
          ['name', 'asc']
        ],
        limit
      }) : await Soal.findAll({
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
            },
            {
              '$mapel.name$': {
                [Op.substring]: safeSearch
              }
            },
            {
              '$mapel.desc$': {
                [Op.substring]: safeSearch
              }
            }
          ],
          '$mapel.sekolahId$': { [Op.eq]: req.user.sekolahId },
          userId: { [Op.eq]: req.user.id }
        },
        attributes: [
          'id',
          [
            literal(
              "CASE WHEN soals.desc IS NULL OR soals.desc = '' THEN soals.name ELSE concat(soals.name, ' (', soals.desc, ')') END"
            ),
            'text'
          ]
        ],
        include: [
          {
            model: Mapel,
            required: true,
            attributes: []
          }
        ],
        order: [
          ['name', 'asc']
        ],
        limit
      });
      return res.status(200).json(data);
    }

    const data = isOperatorLike ? await Soal.findAll({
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
          },
          {
            '$mapel.name$': {
              [Op.substring]: safeSearch
            }
          },
          {
            '$mapel.desc$': {
              [Op.substring]: safeSearch
            }
          }
        ],
        '$mapel.sekolahId$': { [Op.eq]: req.user.sekolahId }
      },
      attributes: [
        'id',
        [
          literal(
            "CASE WHEN soals.desc IS NULL OR soals.desc = '' THEN soals.name ELSE concat(soals.name, ' (', soals.desc, ')') END"
          ),
          'text'
        ]
      ],
      include: [
        {
          model: Mapel,
          required: true,
          attributes: []
        },
        {
          model: SoalKategori,
          required: true,
          attributes: [],
          include: [
            {
              model: JadwalKategori,
              as: 'jadwal_kategories',
              attributes: [],
              where: {
                id: jid
              }
            }
          ]
        }
      ],
      order: [
        ['name', 'asc']
      ],
      limit
    }) : await Soal.findAll({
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
          },
          {
            '$mapel.name$': {
              [Op.substring]: safeSearch
            }
          },
          {
            '$mapel.desc$': {
              [Op.substring]: safeSearch
            }
          }
        ],
        '$mapel.sekolahId$': { [Op.eq]: req.user.sekolahId },
        userId: { [Op.eq]: req.user.id }
      },
      attributes: [
        'id',
        [
          literal(
            "CASE WHEN soals.desc IS NULL OR soals.desc = '' THEN soals.name ELSE concat(soals.name, ' (', soals.desc, ')') END"
          ),
          'text'
        ]
      ],
      include: [
        {
          model: Mapel,
          required: true,
          attributes: []
        },
        {
          model: SoalKategori,
          required: true,
          attributes: [],
          include: [
            {
              model: JadwalKategori,
              as: 'jadwal_kategories',
              attributes: [],
              where: {
                id: jid
              }
            }
          ]
        }
      ],
      order: [
        ['name', 'asc']
      ],
      limit
    });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

module.exports.ruang = async (req, res) => {
  const { search } = req.query;
  const safeSearch = String(search || '');
  try {
    const limit = getSearchLimit(req);
    const data = await Peserta.findAll({
      where: {
        [Op.or]: [
          {
            ruang: {
              [Op.substring]: safeSearch
            }
          }
        ],
        sekolahId: { [Op.eq]: req.user.sekolahId }
      },
      attributes: [
        ['ruang', 'id'],
        ['ruang', 'text']
      ],
      group: 'ruang',
      order: [
        ['ruang', 'asc']
      ],
      limit
    });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

module.exports.soalKategori = async (req, res) => {
  const { search } = req.query;
  const safeSearch = String(search || '');
  try {
    const limit = getSearchLimit(req);
    const data = await SoalKategori.findAll({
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
        sekolahId: { [Op.eq]: req.user.sekolahId }
      },
      attributes: [
        'id',
        [
          literal(
            "CASE WHEN `desc` IS NULL OR `desc` = '' THEN `name` ELSE concat(`name`, ' (', `desc`, ')') END"
          ),
          'name'
        ]
      ],
      order: [
        ['name', 'asc']
      ],
      limit
    });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

module.exports.mapel = async (req, res) => {
  const { search } = req.query;
  const safeSearch = String(search || '');
  try {
    const limit = getSearchLimit(req);
    const data = await Mapel.findAll({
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
        sekolahId: { [Op.eq]: req.user.sekolahId }
      },
      attributes: [
        'id',
        ['name', 'text']
      ],
      order: [
        ['name', 'asc']
      ],
      limit
    });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

module.exports.penilai = async (req, res) => {
  const { search } = req.query;
  const safeSearch = String(search || '');
  try {
    const limit = getSearchLimit(req);
    const data = await User.findAll({
      where: {
        [Op.or]: [
          {
            name: {
              [Op.substring]: safeSearch
            }
          },
          {
            email: {
              [Op.substring]: safeSearch
            }
          },
          {
            '$mapels.name$': {
              [Op.substring]: safeSearch
            }
          },
          {
            '$mapels.desc$': {
              [Op.substring]: safeSearch
            }
          }
        ],
        role: 'PENILAI',
        sekolahId: { [Op.eq]: req.user.sekolahId }
      },
      distinct: true,
      attributes: [
        'id',
        ['name', 'text']
      ],
      include: [
        {
          model: Mapel,
          attributes: [],
        }
      ],
      order: [
        ['name', 'asc']
      ],
      limit
    });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

const sendStatus = (res, status, text) => {
  return res.status(status).json({ message: text });
}