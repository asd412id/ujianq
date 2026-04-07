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
    return this.findOne({
      where: {
        email,
        id: { [Op.ne]: excludeId }
      }
    });
  }

  async updateByIdAndSekolah(id, sekolahId, data) {
    return this.model.update(data, {
      where: { id, sekolahId },
      individualHooks: true
    });
  }

  async findPenilaiRawByIdAndSekolah(id, sekolahId) {
    return this.findOne({
      where: { id, sekolahId, role: 'PENILAI' }
    });
  }

  async createPenilai(data) {
    return this.create(data);
  }

  async destroyByIdAndSekolah(id, sekolahId) {
    return this.destroy({ where: { id, sekolahId } });
  }
}

module.exports = PenilaiRepository;
