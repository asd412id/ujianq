const BaseRepository = require('./BaseRepository');
const { Op, literal, fn, col } = require('sequelize');
const { getPagination, getPagingData } = require('../utils/Pagination');

const DIKERJA_SQL = "SUM(CASE WHEN `peserta_logins->peserta_tests`.`jawaban` IS NULL OR `peserta_logins->peserta_tests`.`jawaban` = 'null' OR `peserta_logins->peserta_tests`.`jawaban` = '{}' THEN 0 WHEN `peserta_logins->peserta_tests`.`type` IN ('IS','U') THEN (CASE WHEN `peserta_logins->peserta_tests`.`jawaban` LIKE '%\\\"answer\\\":\\\"\\\"%' THEN 0 ELSE 1 END) WHEN `peserta_logins->peserta_tests`.`type` IN ('PG','PGK') THEN (CASE WHEN `peserta_logins->peserta_tests`.`jawaban` LIKE '%:true%' THEN 1 ELSE 0 END) WHEN `peserta_logins->peserta_tests`.`type` = 'BS' THEN (CASE WHEN `peserta_logins->peserta_tests`.`jawaban` LIKE '%:true%' OR `peserta_logins->peserta_tests`.`jawaban` LIKE '%:false%' THEN 1 ELSE 0 END) WHEN `peserta_logins->peserta_tests`.`type` = 'JD' THEN (CASE WHEN `peserta_logins->peserta_tests`.`jawaban` LIKE '%:\\\"%' THEN 1 ELSE 0 END) ELSE 0 END)";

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

  async findByIdAndKategori(id, jadwalKategoryId, options = {}) {
    const include = options.sekolahId
      ? [{
          model: this.JadwalKategori,
          required: true,
          attributes: [],
          where: { sekolahId: options.sekolahId }
        }]
      : [];
    const { sekolahId, ...rest } = options;
    return this.findOne({ where: { id, jadwalKategoryId }, include, ...rest });
  }

  async updateByIdAndKategori(id, jadwalKategoryId, data, options = {}) {
    // Sequelize Model.update() does not support include, so we use a
    // find-then-update pattern to enforce sekolahId ownership.
    const record = await this.findByIdAndKategori(id, jadwalKategoryId, options);
    if (!record) return [0];
    const { sekolahId, ...rest } = options;
    await record.update(data, rest);
    return [1];
  }

  async destroyByIdAndKategori(id, jadwalKategoryId, options = {}) {
    // Sequelize Model.destroy() does not support include, so we use a
    // find-then-destroy pattern to enforce sekolahId ownership.
    const record = await this.findByIdAndKategori(id, jadwalKategoryId, options);
    if (!record) return 0;
    const { sekolahId, ...rest } = options;
    await record.destroy(rest);
    return 1;
  }

  async countSoalItems(soalIds, options = {}) {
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
      ],
      ...options
    });
  }

  async findPesertasByRuangs(ruangs, sekolahId, options = {}) {
    return this.Peserta.findAll({
      where: {
        ruang: { [Op.in]: ruangs },
        sekolahId
      },
      attributes: ['id'],
      ...options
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

  async findPesertasWithSearch({ jadwalId, search, sekolahId }) {
    const safeSearch = String(search || '');
    const pesertaWhere = {
      [Op.or]: [
        { username: { [Op.substring]: safeSearch } },
        { name: { [Op.substring]: safeSearch } }
      ]
    };
    if (sekolahId) pesertaWhere.sekolahId = sekolahId;
    return this.Peserta.findAll({
      subQuery: false,
      where: pesertaWhere,
      attributes: { exclude: ['password', 'password_plain'] },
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
                [literal('ROUND(SUM(`peserta_logins->peserta_tests`.`nilai`), 2)'), 'total_nilai'],
                [fn('count', col('`peserta_logins->peserta_tests`.`id`')), 'total_soal'],
                [literal(DIKERJA_SQL), 'dikerja']
              ]
            }
          ]
        }
      ],
      order: [
        ['username', 'asc'],
        ['name', 'asc']
      ],
      group: ['pesertas.id']
    });
  }

  async findMonitorPesertas({ jadwalId, ruang, search, sekolahId }) {
    const safeSearch = String(search || '');
    const pesertaWhere = {
      ruang,
      [Op.or]: [
        { username: { [Op.substring]: safeSearch } },
        { name: { [Op.substring]: safeSearch } }
      ]
    };
    if (sekolahId) pesertaWhere.sekolahId = sekolahId;
    return this.Peserta.findAll({
      subQuery: false,
      where: pesertaWhere,
      attributes: { exclude: ['password', 'password_plain'] },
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
                [literal('ROUND(SUM(`peserta_logins->peserta_tests`.`nilai`), 2)'), 'total_nilai'],
                [fn('count', col('`peserta_logins->peserta_tests`.`id`')), 'total_soal'],
                [literal(DIKERJA_SQL), 'dikerja']
              ]
            }
          ]
        }
      ],
      order: [
        ['username', 'asc'],
        ['name', 'asc']
      ],
      group: ['pesertas.id']
    });
  }

  async findPesertaLogin(loginId, jadwalId, sekolahId, options = {}) {
    return this.PesertaLogin.findOne({
      where: {
        id: loginId,
        jadwalId
      },
      include: [
        {
          model: this.Peserta,
          required: true,
          attributes: ['ruang'],
          where: { sekolahId }
        }
      ],
      ...options
    });
  }

  async findPesertaIdsByJadwal(jadwalId, sekolahId, options = {}) {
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
      raw: true,
      ...options
    });
    return rows.map(e => e.id);
  }

  async clearPesertaTokens(pesertaIds, sekolahId, options = {}) {
    return this.Peserta.update({ token: null }, {
      where: {
        id: { [Op.in]: pesertaIds },
        sekolahId
      },
      ...options
    });
  }

  async createJadwal(data, options = {}) {
    return this.model.create(data, options);
  }

  async setJadwalSoals(jadwal, soalIds, options = {}) {
    return jadwal.setSoals(soalIds, options);
  }

  async setJadwalPesertas(jadwal, pesertaIds, options = {}) {
    return jadwal.setPesertas(pesertaIds, options);
  }

  async setJadwalUsers(jadwal, userIds, options = {}) {
    return jadwal.setUsers(userIds, options);
  }

  async addJadwalPesertas(jadwal, pesertaIds, options = {}) {
    return jadwal.addPesertas(pesertaIds, options);
  }

  async addJadwalSoals(jadwal, soalIds, options = {}) {
    return jadwal.addSoals(soalIds, options);
  }

  async addJadwalUsers(jadwal, userIds, options = {}) {
    return jadwal.addUsers(userIds, options);
  }

  async updateLoginEnd(login, options = {}) {
    return login.update({ end: new Date() }, options);
  }

  async destroyLogin(login, options = {}) {
    return login.destroy(options);
  }
}

module.exports = JadwalRepository;
