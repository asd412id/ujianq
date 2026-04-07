const BaseRepository = require('./BaseRepository');
const { Op, fn, col } = require('sequelize');

class MapelRepository extends BaseRepository {
  constructor(model, userModel) {
    super(model);
    this.User = userModel;
  }

  async findAllPaginated({ sekolahId, search, page, size }) {
    const safeSearch = String(search || '');
    return this.findPaginated({
      page,
      size,
      where: {
        [Op.or]: [
          { name: { [Op.substring]: safeSearch } },
          { desc: { [Op.substring]: safeSearch } }
        ],
        sekolahId
      },
      subQuery: false,
      order: [['name', 'asc']]
    });
  }

  async findAllPaginatedByUser({ sekolahId, userId, search, page, size }) {
    const safeSearch = String(search || '');
    return this.findPaginated({
      page,
      size,
      where: {
        [Op.or]: [
          { name: { [Op.substring]: safeSearch } },
          { desc: { [Op.substring]: safeSearch } }
        ],
        sekolahId,
        '$users.id$': { [Op.eq]: userId }
      },
      subQuery: false,
      include: [{ model: this.User, attributes: [] }],
      distinct: true,
      order: [['name', 'asc']]
    });
  }

  async findByIdAndSekolah(id, sekolahId) {
    return this.findOne({ where: { id, sekolahId } });
  }

  async updateByIdAndSekolah(id, sekolahId, data) {
    return this.update(data, { where: { id, sekolahId } });
  }

  async createForSekolah(data, sekolahId) {
    return this.create({ ...data, sekolahId });
  }

  async destroyByIdAndSekolah(id, sekolahId) {
    return this.destroy({ where: { id, sekolahId } });
  }
}

module.exports = MapelRepository;
