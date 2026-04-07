const { col, fn, Op, literal } = require("sequelize");
const Jadwal = require("../models/JadwalModel.js");
const { getPagination, getPagingData } = require("../utils/Pagination.js");
const Peserta = require("../models/PesertaModel.js");
const Soal = require("../models/SoalModel.js");
const db = require("../configs/Database.js");

const User = require("../models/UserModel.js");
const SoalItem = require("../models/SoalItemModel.js");
const JadwalKategori = require("../models/JadwalKategoriModel.js");
const Mapel = require("../models/MapelModel.js");
const PesertaLogin = require("../models/PesertaLoginModel.js");
const PesertaTest = require("../models/PesertaTestModel.js");

module.exports.getJadwals = async (req, res) => {
  const { page, size, search } = req.query;
  const safeSearch = String(search || '');
  const { limit, offset } = getPagination(page, size);

  try {
    const isOperatorLike = req.user.role === 'OPERATOR' || req.user.role === 'SUPERADMIN';
    const datas = isOperatorLike ? await Jadwal.findAndCountAll({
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
        jadwalKategoryId: req.params.jid
      },
      include: [
        {
          model: Peserta,
          attributes: [
            'username',
            'name',
            ['ruang', 'text']
          ],
          through: {
            attributes: []
          }
        },
        {
          model: JadwalKategori,
          attributes: [
            'name',
            'desc',
          ]
        },
        {
          model: User,
          required: false,
          attributes: [
            'id',
            ['name', 'text']
          ],
          through: {
            attributes: []
          }
        },
        {
          model: Soal,
          attributes: [
            'id',
            [
              literal(
                "CASE WHEN soals.desc IS NULL OR soals.desc = '' THEN soals.name ELSE concat(soals.name, ' (', soals.desc, ')') END"
              ),
              'text'
            ]
          ],
          through: {
            attributes: []
          },
          include: [Mapel]
        }
      ],
      order: [
        ['active', 'desc'],
        ['start', 'desc'],
        ['name', 'asc'],
        ['desc', 'asc'],
        [Peserta, 'username', 'asc']
      ],
      group: ['id'],
      distinct: true,
      limit: limit,
      offset: offset
    }) : await Jadwal.findAndCountAll({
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
        jadwalKategoryId: req.params.jid,
      },
      include: [
        {
          model: Peserta,
          attributes: [
            'username',
            'name',
            ['ruang', 'text']
          ],
          through: {
            attributes: []
          }
        },
        {
          model: JadwalKategori,
          attributes: [
            'name',
            'desc',
          ]
        },
        {
          model: User,
          required: true,
          attributes: [
            'id',
            ['name', 'text']
          ],
          where: {
            id: {
              [Op.eq]: req.user.id
            }
          },
          through: {
            attributes: []
          }
        },
        {
          model: Soal,
          attributes: [
            'id',
            [
              literal(
                "CASE WHEN soals.desc IS NULL OR soals.desc = '' THEN soals.name ELSE concat(soals.name, ' (', COALESCE(soals.desc, ''), ')') END"
              ),
              'text'
            ]
          ],
          through: {
            attributes: []
          },
          include: [Mapel]
        }
      ],
      order: [
        ['active', 'desc'],
        ['start', 'desc'],
        ['name', 'asc'],
        ['desc', 'asc'],
        [Peserta, 'username', 'asc']
      ],
      group: ['id'],
      distinct: true,
      limit: limit,
      offset: offset
    });
    return res.status(200).json(getPagingData(datas, page, size));
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

module.exports.getJadwal = async (req, res) => {
  try {
    const data = await Jadwal.findOne({
      where: {
        id: req.params.id,
        jadwalKategoryId: req.params.jid
      }
    });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
}

module.exports.store = async (req, res) => {
  const { name, desc, start, end, duration, soal_count, shuffle, show_score, strict_page, active, soals, ruangs, penilais } = req.body;
  if (!name || !start || !end || !duration || !soal_count || !Array.isArray(soals) || !soals.length || !Array.isArray(ruangs) || !ruangs.length) {
    return sendStatus(res, 406, 'Data yang dikirim tidak lengkap');
  }

  const s = soals.map(v => v.id);
  const r = ruangs.map(v => v.text);
  const u = penilais.map(v => v.id);
  const strt = new Date(start);
  const ed = new Date(end);

  const sCount = await SoalItem.count({
    attributes: ['id'],
    include: [
      {
        model: Soal,
        required: true,
        where: {
          id: {
            [Op.in]: s
          }
        },
        attributes: []
      }
    ]
  });

  const tr = await db.transaction();
  try {
    const pesertas = await Peserta.findAll({
      where: {
        ruang: {
          [Op.in]: r
        },
        sekolahId: req.user.sekolahId
      },
      attributes: ['id']
    });

    if (req.params?.id) {
      await Jadwal.update({
        name,
        desc,
        start: strt,
        end: ed,
        duration,
        soal_count: (soal_count <= sCount ? soal_count : sCount),
        shuffle,
        show_score,
        strict_page,
        active
      },
        {
          where: {
            id: req.params.id,
            jadwalKategoryId: req.params.jid
          },
          transaction: tr
        }
      );
      const jadwal = await Jadwal.findOne({
        where: {
          id: req.params.id,
          jadwalKategoryId: req.params.jid
        }
      });
      if (!jadwal) {
        await tr.rollback();
        return sendStatus(res, 404, 'Data tidak ditemukan');
      }
      await jadwal.setSoals(s, { transaction: tr });
      await jadwal.setPesertas(pesertas, { transaction: tr });
      if (req.user.role === 'OPERATOR' || req.user.role === 'SUPERADMIN') {
        await jadwal.setUsers(u, { transaction: tr });
      }
    } else {
      const jadwal = await Jadwal.create({
        name,
        desc,
        start: strt,
        end: ed,
        duration,
        soal_count: (soal_count <= sCount ? soal_count : sCount),
        shuffle,
        show_score,
        strict_page,
        active,
        jadwalKategoryId: req.params.jid,
      }, { transaction: tr });
      await jadwal.addPesertas(pesertas, { transaction: tr });
      await jadwal.addSoals(s, { transaction: tr });
      await jadwal.addUsers(u, { transaction: tr });
    }
    await tr.commit();
    return sendStatus(res, 201, 'Data berhasil disimpan');
  } catch (error) {
    await tr.rollback();
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
}

module.exports.destroy = async (req, res) => {
  try {
    await Jadwal.destroy({
      where: {
        id: req.params.id,
        jadwalKategoryId: req.params.jid
      }
    });
    return sendStatus(res, 202, 'Data berhasil dihapus');
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal dihapus');
  }
}

module.exports.getRuangs = async (req, res) => {
  try {
    const ruangs = [...(await Peserta.findAll({
      where: {
        sekolahId: req.user.sekolahId
      },
      attributes: ['ruang'],
      group: ['ruang'],
      include: [
        {
          model: Jadwal,
          required: true,
          where: {
            id: req.params.id
          },
          through: {
            attributes: []
          }
        }
      ],
      order: [
        ['ruang', 'asc']
      ],
      raw: true
    }))].map(e => e.ruang);
    return res.json(ruangs);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mengambil data');
  }
}

module.exports.getRuangsSearch = async (req, res) => {
  const { search } = req.query;
  const safeSearch = String(search || '');
  try {
    const data = await Peserta.findAll({
      where: {
        [Op.or]: [
          {
            username: {
              [Op.substring]: safeSearch
            }
          },
          {
            name: {
              [Op.substring]: safeSearch
            }
          }
        ]
      },
      include: [
        {
          model: Jadwal,
          required: true,
          attributes: ['duration'],
          where: {
            id: req.params.id
          },
          through: {
            attributes: []
          }
        },
        {
          model: PesertaLogin,
          required: false,
          where: {
            jadwalId: req.params.id
          },
          include: [
            {
              model: PesertaTest,
              required: false,
              attributes: [
                [fn('sum', col('nilai')), 'total_nilai'],
                [fn('count', col('username')), 'total_soal'],
                [literal("SUM(CASE WHEN jawaban IS NULL OR jawaban = 'null' OR jawaban = '{}' THEN 0 WHEN type IN ('IS','U') THEN (CASE WHEN jawaban LIKE '%\\\"answer\\\":\\\"\\\"%' THEN 0 ELSE 1 END) WHEN type IN ('PG','PGK') THEN (CASE WHEN jawaban LIKE '%:true%' THEN 1 ELSE 0 END) WHEN type = 'BS' THEN (CASE WHEN jawaban LIKE '%:true%' OR jawaban LIKE '%:false%' THEN 1 ELSE 0 END) WHEN type = 'JD' THEN (CASE WHEN jawaban LIKE '%:\\\"%' THEN 1 ELSE 0 END) ELSE 0 END)"), 'dikerja']
              ]
            }
          ]
        }
      ],
      order: [
        ['username', 'asc'],
        ['name', 'asc']
      ],
      group: ['username']
    });
    return res.json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mengambil data: ' + error.message);
  }
}

module.exports.monitor = async (req, res) => {
  const { search } = req.query;
  const safeSearch = String(search || '');
  const { id, ruang } = req.params;
  try {
    const pesertas = await Peserta.findAll({
      where: {
        ruang: ruang,
        [Op.or]: [
          {
            username: {
              [Op.substring]: safeSearch
            }
          },
          {
            name: {
              [Op.substring]: safeSearch
            }
          }
        ]
      },
      include: [
        {
          model: Jadwal,
          required: true,
          attributes: ['duration'],
          where: {
            id: id
          },
          through: {
            attributes: []
          }
        },
        {
          model: PesertaLogin,
          required: false,
          where: {
            jadwalId: id
          },
          include: [
            {
              model: PesertaTest,
              required: false,
              attributes: [
                [fn('sum', col('nilai')), 'total_nilai'],
                [fn('count', col('username')), 'total_soal'],
                [literal("SUM(CASE WHEN jawaban IS NULL OR jawaban = 'null' OR jawaban = '{}' THEN 0 WHEN type IN ('IS','U') THEN (CASE WHEN jawaban LIKE '%\\\"answer\\\":\\\"\\\"%' THEN 0 ELSE 1 END) WHEN type IN ('PG','PGK') THEN (CASE WHEN jawaban LIKE '%:true%' THEN 1 ELSE 0 END) WHEN type = 'BS' THEN (CASE WHEN jawaban LIKE '%:true%' OR jawaban LIKE '%:false%' THEN 1 ELSE 0 END) WHEN type = 'JD' THEN (CASE WHEN jawaban LIKE '%:\\\"%' THEN 1 ELSE 0 END) ELSE 0 END)"), 'dikerja']
              ]
            }
          ]
        }
      ],
      order: [
        ['username', 'asc'],
        ['name', 'asc']
      ],
      group: ['username']
    });
    return res.json(pesertas);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mengambil data: ' + error.message);
  }
}

module.exports.stopUjian = async (req, res) => {
  const { loginid } = req.params;
  try {
    const login = await PesertaLogin.findOne({
      where: {
        id: loginid,
        jadwalId: req.params.id
      },
      include: [
        {
          model: Peserta,
          required: true,
          attributes: [],
          where: {
            sekolahId: req.user.sekolahId
          }
        }
      ]
    });
    if (!login) {
      return sendStatus(res, 404, 'Data tidak ditemukan');
    }
    await login.update({ end: new Date() });
    return sendStatus(res, 202, 'Ujian berhasil dihentikan');
  } catch (error) {
    return sendStatus(res, 500, 'Gagal menghentikan ujian: ' + error.message);
  }
}

module.exports.resetUjian = async (req, res) => {
  const { loginid } = req.params;
  try {
    const login = await PesertaLogin.findOne({
      where: {
        id: loginid,
        jadwalId: req.params.id
      },
      include: [
        {
          model: Peserta,
          required: true,
          attributes: [],
          where: {
            sekolahId: req.user.sekolahId
          }
        }
      ]
    });
    if (!login) {
      return sendStatus(res, 404, 'Data tidak ditemukan');
    }
    await login.destroy();
    return sendStatus(res, 202, 'Ujian berhasil direset');
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mereset ujian: ' + error.message);
  }
}

module.exports.resetLogin = async (req, res) => {
  const { id } = req.params;
  try {
    const pesertas = [...(await Peserta.findAll({
      where: {
        sekolahId: req.user.sekolahId
      },
      attributes: ['id'],
      group: ['id'],
      include: [
        {
          model: Jadwal,
          required: true,
          where: {
            id: id
          },
          through: {
            attributes: []
          }
        }
      ],
      raw: true
    }))].map(e => e.id);

    await Peserta.update({ token: null }, {
      where: {
        id: {
          [Op.in]: pesertas
        },
        sekolahId: req.user.sekolahId
      }
    });
    return sendStatus(res, 202, 'Data login berhasil direset');
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mereset data: ' + error.message);
  }
}

const sendStatus = (res, status, text) => {
  return res.status(status).json({ message: text });
}