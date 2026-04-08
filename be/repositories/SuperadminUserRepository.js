const BaseRepository = require('./BaseRepository');
const { Op } = require('sequelize');
const { getPagination, getPagingData } = require('../utils/Pagination');

class SuperadminUserRepository extends BaseRepository {
  constructor(model, sekolahModel) {
    super(model);
    this.Sekolah = sekolahModel;
  }

  async findAllPaginated({ page, size, search }) {
    const safeSearch = String(search || '');
    const { limit, offset } = getPagination(page, size);

    const datas = await this.model.scope('hidePassword').findAndCountAll({
      subQuery: false,
      where: {
        role: {
          [Op.ne]: 'SUPERADMIN'
        },
        [Op.or]: [
          { name: { [Op.substring]: safeSearch } },
          { email: { [Op.substring]: safeSearch } },
          { '$sekolah.name$': { [Op.substring]: safeSearch } },
          { role: { [Op.substring]: safeSearch } }
        ]
      },
      include: [
        {
          model: this.Sekolah,
          attributes: ['id', 'name'],
          required: false
        }
      ],
      distinct: true,
      order: [['name', 'asc']],
      limit,
      offset
    });

    return getPagingData(datas, page, size);
  }

  async findByEmail(email) {
    return this.findOne({ where: { email } });
  }

  async findByEmailExcluding(email, excludeId) {
    return this.findOne({
      where: {
        email,
        id: { [Op.ne]: excludeId }
      }
    });
  }

  async findSekolahById(id) {
    return this.Sekolah.findByPk(id, { attributes: ['id'] });
  }

  async createUser(data) {
    return this.create(data);
  }

  async findByPkWithSekolah(id) {
    return this.model.scope('hidePassword').findByPk(id, {
      include: [this.Sekolah]
    });
  }

  async destroyInstance(instance) {
    return instance.destroy();
  }

  async updateInstance(instance, data) {
    return instance.update(data);
  }
}

module.exports = SuperadminUserRepository;
