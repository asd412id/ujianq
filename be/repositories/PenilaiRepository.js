const BaseRepository = require('./BaseRepository');
const { Op } = require('sequelize');

class PenilaiRepository extends BaseRepository {
  constructor(userModel, mapelModel) {
    super(userModel);
    this.Mapel = mapelModel;
  }

  async findAllPaginated({ sekolahId, search, page, size }) {
    const safeSearch = String(search || '');
    return this.findPaginated({
      page,
      size,
      where: {
        [Op.or]: [
          { name: { [Op.substring]: safeSearch } },
          { email: { [Op.substring]: safeSearch } }
        ],
        role: 'PENILAI',
        sekolahId
      },
      include: [{
        model: this.Mapel,
        attributes: ['id', ['name', 'text']]
      }],
      distinct: true,
      order: [['name', 'asc']]
    });
  }

  scopeHidePassword() {
    return this.model.scope('hidePassword');
  }

  async findAllPaginatedHidePassword({ sekolahId, search, page, size }) {
    const safeSearch = String(search || '');
    const { getPagination, getPagingData } = require('../utils/Pagination');
    const { limit, offset } = getPagination(page, size);

    const datas = await this.model.scope('hidePassword').findAndCountAll({
      where: {
        [Op.or]: [
          { name: { [Op.substring]: safeSearch } },
          { email: { [Op.substring]: safeSearch } }
        ],
        role: 'PENILAI',
        sekolahId
      },
      include: [{
        model: this.Mapel,
        attributes: ['id', ['name', 'text']]
      }],
      distinct: true,
      order: [['name', 'asc']],
      limit,
      offset
    });
    return getPagingData(datas, page, size);
  }

  async findPenilaiByIdAndSekolah(id, sekolahId) {
    return this.model.scope('hidePassword').findOne({
      where: { id, role: 'PENILAI', sekolahId }
    });
  }

  async findByEmail(email, excludeId) {
    const where = { email };
    if (excludeId) {
      where.id = { [Op.ne]: excludeId };
    }
    return this.findOne({ where });
  }

  async updateByIdAndSekolah(id, sekolahId, data, options = {}) {
    return this.model.update(data, {
      where: { id, sekolahId },
      individualHooks: true,
      ...options
    });
  }

  async findPenilaiRawByIdAndSekolah(id, sekolahId, options) {
    return this.findOne({
      where: { id, sekolahId, role: 'PENILAI' },
      ...(options?.transaction ? { transaction: options.transaction } : {})
    });
  }

  async createPenilai(data, options = {}) {
    return this.create(data, options);
  }

  async destroyByIdAndSekolah(id, sekolahId) {
    return this.destroy({ where: { id, sekolahId } });
  }

  async setMapels(penilai, mapelIds, options = {}) {
    return penilai.setMapels(mapelIds, options);
  }

  async addMapels(penilai, mapelIds, options = {}) {
    return penilai.addMapels(mapelIds, options);
  }
}

module.exports = PenilaiRepository;
