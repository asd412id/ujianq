const { Op } = require('sequelize');
const { getPagination, getPagingData } = require('../utils/Pagination');

class BaseRepository {
  constructor(model) {
    this.model = model;
  }

  async findAll(options = {}) {
    return this.model.findAll(options);
  }

  async findAndCountAll(options = {}) {
    return this.model.findAndCountAll(options);
  }

  async findByPk(id, options = {}) {
    return this.model.findByPk(id, options);
  }

  async findOne(options = {}) {
    return this.model.findOne(options);
  }

  async create(data, options = {}) {
    return this.model.create(data, options);
  }

  async update(data, options = {}) {
    if (!options.where || Object.keys(options.where).length === 0) {
      throw new Error('BaseRepository.update requires a WHERE clause');
    }
    return this.model.update(data, options);
  }

  async destroy(options = {}) {
    if (!options.where || Object.keys(options.where).length === 0) {
      throw new Error('BaseRepository.destroy requires a WHERE clause');
    }
    return this.model.destroy(options);
  }

  async count(options = {}) {
    return this.model.count(options);
  }

  async bulkCreate(records, options = {}) {
    return this.model.bulkCreate(records, options);
  }

  /**
   * Paginated findAndCountAll with search on a single field.
   * @param {object} params - { page, size, search, searchField, where, ...sequelizeOpts }
   * @returns {{ totalItems, datas, totalPages, currentPage }}
   */
  async findPaginated({ page, size, search, searchField, where = {}, ...opts }) {
    const { limit, offset } = getPagination(page, size);
    const searchWhere = search && searchField
      ? { [searchField]: { [Op.substring]: search } }
      : {};
    const mergedWhere = { ...where, ...searchWhere };

    const data = await this.model.findAndCountAll({
      where: mergedWhere,
      limit,
      offset,
      ...opts
    });
    return getPagingData(data, page, size);
  }
}

module.exports = BaseRepository;
