const BaseRepository = require('./BaseRepository');
const { Op } = require('sequelize');
const { getPagination, getPagingData } = require('../utils/Pagination');

class PesertaRepository extends BaseRepository {
  constructor(model, sekolahModel) {
    super(model);
    this.Sekolah = sekolahModel;
  }

  async findAllPaginated({ sekolahId, page, size, search }) {
    const safeSearch = String(search || '');
    const { limit, offset } = getPagination(page, size);

    const datas = await this.model.scope('hidePassword').findAndCountAll({
      where: {
        [Op.or]: [
          { name: { [Op.substring]: safeSearch } },
          { username: { [Op.substring]: safeSearch } },
          { ruang: { [Op.substring]: safeSearch } }
        ],
        sekolahId
      },
      order: [
        ['username', 'asc'],
        ['name', 'asc']
      ],
      limit,
      offset
    });

    return getPagingData(datas, page, size);
  }

  async findByIdAndSekolah(id, sekolahId) {
    return this.model.scope('hidePassword').findOne({
      where: { id, sekolahId }
    });
  }

  async findByUsernameInSekolah(username, sekolahId, excludeId) {
    return this.findOne({
      where: {
        username,
        sekolahId,
        id: { [Op.ne]: excludeId }
      }
    });
  }

  async updateByIdAndSekolah(id, sekolahId, data) {
    return this.update(data, {
      where: { id, sekolahId },
      individualHooks: true
    });
  }

  async createForSekolah(data) {
    return this.create(data);
  }

  async destroyByIdAndSekolah(id, sekolahId) {
    return this.destroy({ where: { id, sekolahId } });
  }

  async destroyAllBySekolah(sekolahId) {
    return this.destroy({ where: { sekolahId } });
  }

  async destroyByRuangAndSekolah(ruang, sekolahId) {
    return this.destroy({ where: { ruang, sekolahId } });
  }

  async findDistinctRuangs(sekolahId) {
    const results = await this.findAll({
      where: { sekolahId },
      attributes: ['ruang'],
      group: ['ruang'],
      order: [['ruang', 'asc']],
      raw: true
    });
    return results.map(e => e.ruang);
  }

  async findByRuangAndSekolah(ruang, sekolahId) {
    return this.findAll({
      attributes: { exclude: ['password', 'password_plain'] },
      where: {
        ruang: { [Op.eq]: ruang },
        sekolahId
      },
      order: [
        ['username', 'asc'],
        ['name', 'asc']
      ]
    });
  }

  async findByUsernameExact(username) {
    return this.findOne({
      where: {
        username: { [Op.eq]: username }
      }
    });
  }

  async updateById(id, data) {
    return this.update(data, {
      where: { id },
      individualHooks: true
    });
  }

  async resetTokenById(id) {
    const peserta = await this.findByPk(id);
    if (!peserta) return null;
    await peserta.update({ token: null });
    return peserta;
  }

  async resetAllTokensBySekolah(sekolahId) {
    return this.update({ token: null }, { where: { sekolahId } });
  }
}

module.exports = PesertaRepository;
