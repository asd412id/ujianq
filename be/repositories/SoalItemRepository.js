const BaseRepository = require('./BaseRepository');
const { Op } = require('sequelize');

class SoalItemRepository extends BaseRepository {
  async findAllPaginated({ soalId, search, page, size }) {
    const safeSearch = String(search || '');
    return this.findPaginated({
      page,
      size,
      where: {
        [Op.or]: [
          { text: { [Op.substring]: safeSearch } },
          { options: { [Op.substring]: safeSearch } },
          { labels: { [Op.substring]: safeSearch } }
        ],
        soalId
      },
      subQuery: false,
      order: [['num', 'asc']]
    });
  }

  async findByIdAndSoal(id, soalId) {
    return this.findOne({ where: { id, soalId } });
  }

  async updateByIdAndSoal(id, soalId, data) {
    return this.update(data, { where: { id, soalId } });
  }

  async createForSoal(data) {
    return this.create(data);
  }

  async destroyByIdAndSoal(id, soalId) {
    return this.destroy({ where: { id, soalId } });
  }

  async destroyBySoal(soalId) {
    return this.destroy({ where: { soalId } });
  }
}

module.exports = SoalItemRepository;
