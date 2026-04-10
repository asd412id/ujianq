const BaseRepository = require('./BaseRepository');
const { Op } = require('sequelize');
const Soal = require('../models/SoalModel');
const SoalKategori = require('../models/SoalKategoriModel');

class SoalItemRepository extends BaseRepository {
  async findAllPaginated({ soalId, sekolahId, search, page, size }) {
    const safeSearch = String(search || '');
    const include = sekolahId
      ? [{
          model: Soal,
          required: true,
          attributes: [],
          include: [{
            model: SoalKategori,
            required: true,
            attributes: [],
            where: { sekolahId }
          }]
        }]
      : [];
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
      include,
      subQuery: false,
      order: [['num', 'asc']]
    });
  }

  async findByIdAndSoal(id, soalId, options = {}) {
    const include = options.sekolahId
      ? [{
          model: Soal,
          required: true,
          attributes: [],
          include: [{
            model: SoalKategori,
            required: true,
            attributes: [],
            where: { sekolahId: options.sekolahId }
          }]
        }]
      : [];
    return this.findOne({ where: { id, soalId }, include });
  }

  async updateByIdAndSoal(id, soalId, data) {
    return this.update(data, { where: { id, soalId } });
  }

  async createForSoal(data, options = {}) {
    return this.create(data, options);
  }

  async destroyByIdAndSoal(id, soalId) {
    return this.destroy({ where: { id, soalId } });
  }

  async destroyBySoal(soalId, options = {}) {
    return this.destroy({ where: { soalId }, ...options });
  }
}

module.exports = SoalItemRepository;
