const BaseRepository = require('./BaseRepository');
const { Op, literal, fn, col } = require('sequelize');

class JadwalRepository extends BaseRepository {
  constructor(model, pesertaModel, soalModel, userModel, jadwalKategoriModel, mapelModel, soalItemModel, pesertaLoginModel, pesertaTestModel) {
    super(model);
    this.Peserta = pesertaModel;
    this.Soal = soalModel;
    this.User = userModel;
    this.JadwalKategori = jadwalKategoriModel;
    this.Mapel = mapelModel;
    this.SoalItem = soalItemModel;
    this.PesertaLogin = pesertaLoginModel;
    this.PesertaTest = pesertaTestModel;
  }

  async findAllPaginatedOperator({ jadwalKategoryId, search, page, size }) {
    const safeSearch = String(search || '');
    const { getPagination, getPagingData } = require('../utils/Pagination');
    const { limit, offset } = getPagination(page, size);

    const datas = await this.model.findAndCountAll({
      where: {
        [Op.or]: [
          { name: { [Op.substring]: safeSearch } },
          { desc: { [Op.substring]: safeSearch } }
        ],
        jadwalKategoryId
      },
      include: [
        {
          model: this.Peserta,
          attributes: ['username', 'name', ['ruang', 'text']],
          through: { attributes: [] }
        },
        {
          model: this.JadwalKategori,
          attributes: ['name', 'desc']
        },
        {
          model: this.User,
          required: false,
          attributes: ['id', ['name', 'text']],
          through: { attributes: [] }
        },
        {
          model: this.Soal,
          attributes: [
            'id',
            [
              literal(
                "CASE WHEN soals.desc IS NULL OR soals.desc = '' THEN soals.name ELSE concat(soals.name, ' (', soals.desc, ')') END"
              ),
              'text'
            ]
          ],
          through: { attributes: [] },
          include: [this.Mapel]
        }
      ],
      order: [
        ['active', 'desc'],
        ['start', 'desc'],
        ['name', 'asc'],
        ['desc', 'asc'],
        [this.Peserta, 'username', 'asc']
      ],
      group: ['id'],
      distinct: true,
      limit,
      offset
    });
    return getPagingData(datas, page, size);
  }

  async findAllPaginatedPenilai({ jadwalKategoryId, search, page, size, userId }) {
    const safeSearch = String(search || '');
    const { getPagination, getPagingData } = require('../utils/Pagination');
    const { limit, offset } = getPagination(page, size);

    const datas = await this.model.findAndCountAll({
      where: {
        [Op.or]: [
          { name: { [Op.substring]: safeSearch } },
          { desc: { [Op.substring]: safeSearch } }
        ],
        jadwalKategoryId
      },
      include: [
        {
          model: this.Peserta,
          attributes: ['username', 'name', ['ruang', 'text']],
          through: { attributes: [] }
        },
        {
          model: this.JadwalKategori,
          attributes: ['name', 'desc']
        },
        {
          model: this.User,
          required: true,
          attributes: ['id', ['name', 'text']],
          where: {
            id: { [Op.eq]: userId }
          },
          through: { attributes: [] }
        },
        {
          model: this.Soal,
          attributes: [
            'id',
            [
              literal(
                "CASE WHEN soals.desc IS NULL OR soals.desc = '' THEN soals.name ELSE concat(soals.name, ' (', COALESCE(soals.desc, ''), ')') END"
              ),
              'text'
            ]
          ],
          through: { attributes: [] },
          include: [this.Mapel]
        }
      ],
      order: [
        ['active', 'desc'],
        ['start', 'desc'],
        ['name', 'asc'],
        ['desc', 'asc'],
        [this.Peserta, 'username', 'asc']
      ],
      group: ['id'],
      distinct: true,
      limit,
      offset
    });
    return getPagingData(datas, page, size);
  }

  async findByIdAndKategori(id, jadwalKategoryId) {
    return this.findOne({ where: { id, jadwalKategoryId } });
  }

  async updateByIdAndKategori(id, jadwalKategoryId, data, options = {}) {
    return this.update(data, { where: { id, jadwalKategoryId }, ...options });
  }

  async destroyByIdAndKategori(id, jadwalKategoryId) {
    return this.destroy({ where: { id, jadwalKategoryId } });
  }

  async countSoalItems(soalIds) {
    return this.SoalItem.count({
      attributes: ['id'],
      include: [
        {
          model: this.Soal,
          required: true,
          where: {
            id: { [Op.in]: soalIds }
          },
          attributes: []
        }
      ]
    });
  }

  async findPesertasByRuangs(ruangs, sekolahId) {
    return this.Peserta.findAll({
      where: {
        ruang: { [Op.in]: ruangs },
        sekolahId
      },
      attributes: ['id']
    });
  }

  async findRuangsByJadwal(jadwalId, sekolahId) {
    const rows = await this.Peserta.findAll({
      where: { sekolahId },
      attributes: ['ruang'],
      group: ['ruang'],
      include: [
        {
          model: this.model,
          required: true,
          where: { id: jadwalId },
          through: { attributes: [] }
        }
      ],
      order: [['ruang', 'asc']],
      raw: true
    });
    return rows.map(e => e.ruang);
  }

  async findPesertasWithSearch({ jadwalId, search }) {
    const safeSearch = String(search || '');
    return this.Peserta.findAll({
      where: {
        [Op.or]: [
          { username: { [Op.substring]: safeSearch } },
          { name: { [Op.substring]: safeSearch } }
        ]
      },
      include: [
        {
          model: this.model,
          required: true,
          attributes: ['duration'],
          where: { id: jadwalId },
          through: { attributes: [] }
        },
        {
          model: this.PesertaLogin,
          required: false,
          where: { jadwalId },
          include: [
            {
              model: this.PesertaTest,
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
  }

  async findMonitorPesertas({ jadwalId, ruang, search }) {
    const safeSearch = String(search || '');
    return this.Peserta.findAll({
      where: {
        ruang,
        [Op.or]: [
          { username: { [Op.substring]: safeSearch } },
          { name: { [Op.substring]: safeSearch } }
        ]
      },
      include: [
        {
          model: this.model,
          required: true,
          attributes: ['duration'],
          where: { id: jadwalId },
          through: { attributes: [] }
        },
        {
          model: this.PesertaLogin,
          required: false,
          where: { jadwalId },
          include: [
            {
              model: this.PesertaTest,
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
  }

  async findPesertaLogin(loginId, jadwalId, sekolahId) {
    return this.PesertaLogin.findOne({
      where: {
        id: loginId,
        jadwalId
      },
      include: [
        {
          model: this.Peserta,
          required: true,
          attributes: [],
          where: { sekolahId }
        }
      ]
    });
  }

  async findPesertaIdsByJadwal(jadwalId, sekolahId) {
    const rows = await this.Peserta.findAll({
      where: { sekolahId },
      attributes: ['id'],
      group: ['id'],
      include: [
        {
          model: this.model,
          required: true,
          where: { id: jadwalId },
          through: { attributes: [] }
        }
      ],
      raw: true
    });
    return rows.map(e => e.id);
  }

  async clearPesertaTokens(pesertaIds, sekolahId) {
    return this.Peserta.update({ token: null }, {
      where: {
        id: { [Op.in]: pesertaIds },
        sekolahId
      }
    });
  }
}

module.exports = JadwalRepository;
