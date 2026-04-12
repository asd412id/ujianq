const BaseRepository = require('./BaseRepository');
const { Op, literal, fn, col } = require('sequelize');

class UjianRepository extends BaseRepository {
  constructor(jadwalModel, pesertaModel, pesertaLoginModel, pesertaTestModel, soalItemModel, soalModel, jadwalKategoriModel, jadwalSoalModel) {
    super(jadwalModel);
    this.Jadwal = jadwalModel;
    this.Peserta = pesertaModel;
    this.PesertaLogin = pesertaLoginModel;
    this.PesertaTest = pesertaTestModel;
    this.SoalItem = soalItemModel;
    this.Soal = soalModel;
    this.JadwalKategori = jadwalKategoriModel;
    this.JadwalSoal = jadwalSoalModel;
  }

  async findAlreadyTakenJadwalIds(pesertaId) {
    const rows = await this.Jadwal.findAll({
      subQuery: false,
      where: {
        '$pesertas.id$': { [Op.eq]: pesertaId },
        active: true,
        start: { [Op.lte]: new Date() },
        end: { [Op.gte]: new Date() }
      },
      attributes: ['id'],
      include: [
        {
          model: this.Peserta,
          attributes: []
        },
        {
          model: this.PesertaLogin,
          attributes: [],
          required: true,
          where: { pesertaId }
        }
      ],
      raw: true
    });
    return rows.map(v => v.id);
  }

  async findAvailableUjians({ pesertaId, excludeIds, page, size }) {
    const { getPagination, getPagingData } = require('../utils/Pagination');
    const { limit, offset } = getPagination(page, size);

    const datas = await this.Jadwal.findAndCountAll({
      subQuery: false,
      where: {
        id: { [Op.notIn]: excludeIds },
        '$pesertas.id$': { [Op.eq]: pesertaId },
        active: true,
        start: { [Op.lte]: new Date() },
        end: { [Op.gte]: new Date() }
      },
      include: [
        {
          model: this.Peserta,
          attributes: []
        },
        {
          model: this.JadwalKategori,
          attributes: ['name', 'desc']
        }
      ],
      order: [['start', 'asc']],
      group: ['id'],
      limit,
      offset,
      distinct: true
    });
    return getPagingData(datas, page, size);
  }

  async findActiveJadwalForPeserta(jadwalId, pesertaId) {
    return this.Jadwal.findOne({
      subQuery: false,
      where: {
        id: jadwalId,
        active: true,
        start: { [Op.lte]: new Date() },
        end: { [Op.gte]: new Date() },
        '$pesertas.id$': { [Op.eq]: pesertaId }
      },
      include: [
        {
          model: this.Peserta,
          required: true,
          attributes: []
        }
      ]
    });
  }

  async findPesertaLogin(jadwalId, pesertaId) {
    return this.PesertaLogin.findOne({
      where: { jadwalId, pesertaId }
    });
  }

  async findSoalItemIdsByJadwal(jadwalId) {
    const itemRows = await this.SoalItem.findAll({
      subQuery: false,
      attributes: ['id'],
      include: [{
        model: this.Soal,
        required: true,
        attributes: [],
        include: [{
          model: this.Jadwal,
          required: true,
          attributes: [],
          through: { attributes: [] },
          where: { id: jadwalId }
        }]
      }],
      raw: true
    });
    return itemRows.map(r => r.id).filter(Boolean);
  }

  async findSoalItemsByIds(ids, attrs) {
    return this.SoalItem.findAll({
      where: { id: { [Op.in]: ids } },
      attributes: attrs
    });
  }

  async findSoalItemsOrdered(jadwalId, attrs, soalCount) {
    return this.SoalItem.findAll({
      subQuery: false,
      distinct: true,
      where: {
        '$soal.jadwals.id$': { [Op.eq]: jadwalId }
      },
      attributes: attrs,
      include: [
        {
          model: this.Soal,
          attributes: [],
          include: [
            {
              model: this.Jadwal,
              attributes: [],
              through: { attributes: [] }
            }
          ]
        }
      ],
      order: [
        ['num', 'asc'],
        ['id', 'asc']
      ],
      limit: soalCount
    });
  }

  async createPesertaLoginWithTests(data, includes, transaction) {
    return this.PesertaLogin.create(data, { include: includes, transaction });
  }

  async findPesertaLoginByPk(id, opts) {
    return this.PesertaLogin.findByPk(id, opts);
  }

  async findPesertaLoginForLateSubmit(loginId, pesertaId) {
    return this.PesertaLogin.findOne({
      where: {
        id: loginId,
        pesertaId,
        end: { [Op.ne]: null }
      },
      include: [{
        model: this.Jadwal,
        required: true,
        attributes: ['duration']
      }],
      attributes: ['id', 'start', 'end', 'total_bobot', 'partial_scoring']
    });
  }

  async findPesertaTestsByIds(ids, loginId, transaction) {
    return this.PesertaTest.findAll({
      where: {
        id: { [Op.in]: ids },
        pesertaLoginId: loginId
      },
      attributes: ['id', 'num', 'type', 'corrects', 'relations', 'answer', 'bobot'],
      transaction,
      lock: transaction ? transaction.LOCK.UPDATE : undefined
    });
  }

  async findPesertaLoginForSave(loginId, pesertaId, opts, transaction) {
    const whereClause = { id: loginId, pesertaId };
    if (!opts.allowClosed) {
      whereClause.end = { [Op.eq]: null };
    }
    return this.PesertaLogin.findOne({
      where: whereClause,
      attributes: ['id', 'current_number', 'total_bobot', 'partial_scoring'],
      transaction,
      lock: transaction ? transaction.LOCK.UPDATE : undefined
    });
  }

  async updatePesertaLoginCurrentNumber(loginId, pesertaId, safeNum, opts, transaction) {
    const updateWhere = { id: loginId, pesertaId };
    if (!opts.allowClosed) {
      updateWhere.end = { [Op.eq]: null };
    }
    return this.PesertaLogin.update(
      { current_number: fn('GREATEST', col('current_number'), safeNum) },
      { where: updateWhere, transaction }
    );
  }

  async closePesertaLogin(loginId, pesertaId) {
    const where = { id: loginId, end: null };
    if (pesertaId) where.pesertaId = pesertaId;
    return this.PesertaLogin.update({ end: new Date() }, { where });
  }

  async stopPesertaLogin(loginId, pesertaId) {
    return this.PesertaLogin.update({ end: new Date() }, {
      where: { id: loginId, pesertaId, end: null }
    });
  }

  async updatePesertaTest(test, data, options = {}) {
    return test.update(data, options);
  }

  async findSelesaiPaginated({ pesertaId, page, size }) {
    const { getPagination, getPagingData } = require('../utils/Pagination');
    const { limit, offset } = getPagination(page, size);

    const recentAttemptExpr = literal('`peserta_logins`.`start` > DATE_SUB(NOW(), INTERVAL `jadwal`.`duration` MINUTE)');

    const datas = await this.PesertaLogin.findAndCountAll({
      subQuery: false,
      where: {
        pesertaId,
        [Op.or]: [
          { [Op.and]: [recentAttemptExpr] },
          { end: { [Op.ne]: null } }
        ]
      },
      attributes: {
        include: [
          [literal('ROUND(SUM(`peserta_tests`.`nilai`), 2)'), 'nilai'],
          [fn('count', col('peserta_tests.id')), 'total_soal']
        ]
      },
      include: [
        {
          model: this.Jadwal,
          attributes: ['name', 'desc', 'duration', 'show_score', 'soal_count'],
          include: [
            {
              model: this.JadwalKategori,
              attributes: ['name', 'desc']
            }
          ]
        },
        {
          model: this.PesertaTest,
          attributes: []
        }
      ],
      order: [
        ['end', 'desc'],
        ['start', 'desc']
      ],
      group: ['id'],
      limit,
      offset,
      distinct: true
    });
    return getPagingData(datas, page, size);
  }
}

module.exports = UjianRepository;
