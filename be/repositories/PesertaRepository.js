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

  async findByUsernameInSekolah(username, sekolahId, excludeId, options = {}) {
    const where = { username, sekolahId };
    if (excludeId) where.id = { [Op.ne]: excludeId };
    return this.findOne({ where, ...options });
  }

  async updateByIdAndSekolah(id, sekolahId, data) {
    return this.update(data, {
      where: { id, sekolahId },
      individualHooks: true
    });
  }

  async createForSekolah(data, options = {}) {
    return this.create(data, options);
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

  async findByRuangAndSekolah(ruang, sekolahId, { includePasswordPlain = false } = {}) {
    const exclude = includePasswordPlain ? ['password'] : ['password', 'password_plain'];
    return this.findAll({
      attributes: { exclude },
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

  async findAllByUsernamesInSekolah(usernames, sekolahId, options = {}) {
    if (!usernames.length) return [];
    return this.findAll({
      where: { username: { [Op.in]: usernames }, sekolahId },
      ...options
    });
  }

  async findByUsernameExact(username) {
    return this.findOne({
      where: {
        username: { [Op.eq]: username }
      }
    });
  }

  async updateById(id, data, options = {}) {
    return this.update(data, {
      where: { id },
      individualHooks: true,
      ...options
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
