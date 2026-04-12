const BaseRepository = require('./BaseRepository');
const { Op, fn, col, literal } = require('sequelize');

class NilaiRepository extends BaseRepository {
  constructor(pesertaLoginModel, pesertaModel, jadwalModel, pesertaTestModel, soalItemModel) {
    super(pesertaLoginModel);
    this.Peserta = pesertaModel;
    this.Jadwal = jadwalModel;
    this.PesertaTest = pesertaTestModel;
    this.SoalItem = soalItemModel;
  }

  async findLoginWithDetails(loginId, sekolahId) {
    return this.findOne({
      where: { id: loginId },
      include: [
        {
          model: this.Peserta,
          required: true,
          where: { sekolahId },
          attributes: ['id', 'name', 'ruang']
        },
        { model: this.Jadwal, attributes: ['name'] },
        {
          model: this.PesertaTest,
          separate: true,
          order: [['num', 'asc']],
          include: [{
            model: this.SoalItem,
            attributes: ['id', 'soalId', 'type', 'num', 'bobot', 'text', 'options', 'corrects']
          }]
        }
      ]
    });
  }

  async findLoginBySekolah(loginId, sekolahId) {
    return this.findOne({
      where: { id: loginId },
      attributes: ['id', 'total_bobot'],
      include: [{
        model: this.Peserta,
        required: true,
        attributes: [],
        where: { sekolahId }
      }]
    });
  }

  async findPesertaTestsByIdsWithOwnership(testIds, loginId, sekolahId) {
    if (!testIds.length) return [];
    return this.PesertaTest.findAll({
      where: { id: testIds },
      include: [{
        model: this.model,
        required: true,
        attributes: ['id'],
        where: { id: loginId },
        include: [{
          model: this.Peserta,
          required: true,
          attributes: [],
          where: { sekolahId }
        }]
      }]
    });
  }

  async updateInstance(instance, data, options = {}) {
    return instance.update(data, options);
  }

  async findNilaiByJadwalAndRuang(jid, ruang, sekolahId) {
    const where = { ruang };
    where.sekolahId = sekolahId;
    return this.Peserta.findAll({
      where,
      attributes: { exclude: ['password', 'password_plain'] },
      include: [
        {
          model: this.Jadwal,
          required: true,
          where: { id: jid },
          attributes: []
        },
        {
          model: this.model,
          required: false,
          where: { jadwalId: jid },
          include: [{
            model: this.PesertaTest,
            attributes: [
              [literal('ROUND(SUM(`nilai`), 2)'), 'nilai'],
              [fn('count', col('peserta_logins->peserta_tests.id')), 'total_soal']
            ]
          }]
        }
      ],
      group: ['id'],
      order: [['username', 'asc'], ['name', 'asc']]
    });
  }
}

module.exports = NilaiRepository;
