const BaseRepository = require('./BaseRepository');
const { Op, fn, col } = require('sequelize');
const { getPagination, getPagingData } = require('../utils/Pagination');

class SoalRepository extends BaseRepository {
  constructor(model, soalItemModel, mapelModel, soalKategoriModel) {
    super(model);
    this.SoalItem = soalItemModel;
    this.Mapel = mapelModel;
    this.SoalKategori = soalKategoriModel;
  }

  async findAllPaginated({ katId, search, page, size }) {
    const safeSearch = String(search || '');
    const { limit, offset } = getPagination(page, size);
    const data = await this.model.findAndCountAll({
      subQuery: false,
      where: {
        [Op.or]: [
          { name: { [Op.substring]: safeSearch } },
          { desc: { [Op.substring]: safeSearch } }
        ],
        soalKategoryId: katId
      },
      attributes: {
        include: [
          [fn('count', col('soal_items.id')), 'soal_count']
        ]
      },
      include: [
        { model: this.SoalItem, attributes: [] },
        { model: this.Mapel, attributes: ['name'] }
      ],
      order: [['name', 'asc']],
      distinct: true,
      group: ['id'],
      limit,
      offset
    });
    return getPagingData(data, page, size);
  }

  async findAllPaginatedByUser({ katId, userId, search, page, size }) {
    const safeSearch = String(search || '');
    const { limit, offset } = getPagination(page, size);
    const data = await this.model.findAndCountAll({
      subQuery: false,
      where: {
        [Op.or]: [
          { name: { [Op.substring]: safeSearch } },
          { desc: { [Op.substring]: safeSearch } }
        ],
        soalKategoryId: katId,
        userId: { [Op.eq]: userId }
      },
      attributes: {
        include: [
          [fn('count', col('soal_items.id')), 'soal_count']
        ]
      },
      include: [
        { model: this.SoalItem, attributes: [] },
        { model: this.Mapel, attributes: ['name'] }
      ],
      order: [['name', 'asc']],
      distinct: true,
      group: ['id'],
      limit,
      offset
    });
    return getPagingData(data, page, size);
  }

  async findByIdAndKategori(id, katId, options = {}) {
    const where = { id, soalKategoryId: katId };
    return this.findOne({
      where,
      include: [
        {
          model: this.SoalKategori,
          ...(options.sekolahId ? { where: { sekolahId: options.sekolahId } } : {})
        },
        this.SoalItem
      ],
      order: [[this.SoalItem, 'num', 'asc']]
    });
  }

  async updateByIdAndKategori(id, katId, data) {
    return this.update(data, { where: { id, soalKategoryId: katId } });
  }

  async createForKategori(data, katId) {
    return this.create({ ...data, soalKategoryId: katId });
  }

  async destroyByIdAndKategori(id, katId) {
    return this.destroy({ where: { id, soalKategoryId: katId } });
  }
}

module.exports = SoalRepository;
