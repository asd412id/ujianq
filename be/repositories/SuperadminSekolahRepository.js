const BaseRepository = require('./BaseRepository');
const { Op, Sequelize } = require('sequelize');
const { getPagination, getPagingData } = require('../utils/Pagination');

class SuperadminSekolahRepository extends BaseRepository {
  constructor(model, userModel, soalModel, soalKategoriModel) {
    super(model);
    this.User = userModel;
    this.Soal = soalModel;
    this.SoalKategori = soalKategoriModel;
  }

  async getSekolahCount() {
    return this.count();
  }

  async getOperatorCount() {
    return this.User.count({ where: { role: 'OPERATOR' } });
  }

  async getTotalStorageUsedBytes() {
    return (await this.model.sum('storageUsedBytes')) || 0;
  }

  async getTotalMaxStorageBytes() {
    return (await this.model.sum('maxStorageBytes')) || 0;
  }

  async findAllPaginated({ page, size, search }) {
    const safeSearch = String(search || '');
    const { limit, offset } = getPagination(page, size);

    const datas = await this.findAndCountAll({
      subQuery: false,
      where: {
        [Op.or]: [
          {
            name: {
              [Op.substring]: safeSearch
            }
          }
        ]
      },
      attributes: [
        'id',
        'name',
        'maxStorageBytes',
        'storageUsedBytes',
        [
          Sequelize.literal("(SELECT COUNT(*) FROM users u WHERE u.sekolahId = sekolahs.id AND u.role = 'OPERATOR')"),
          'operatorCount'
        ],
        [
          Sequelize.literal("(SELECT COUNT(*) FROM users u WHERE u.sekolahId = sekolahs.id AND u.role = 'PENILAI')"),
          'penilaiCount'
        ]
      ],
      order: [['name', 'asc']],
      limit,
      offset
    });

    return getPagingData(datas, page, size);
  }

  async findForSelect({ search, limit }) {
    const safeSearch = String(search || '');
    return this.findAll({
      where: {
        name: {
          [Op.substring]: safeSearch
        }
      },
      attributes: [
        'id',
        ['name', 'text']
      ],
      order: [['name', 'asc']],
      limit
    });
  }

  async createWithOperator({ name, maxStorageBytes, operatorName, operatorEmail, operatorPassword }, transaction) {
    const sekolah = await this.create({ name, maxStorageBytes }, { transaction });

    const hasOperator = operatorEmail && operatorPassword && operatorName;
    if (hasOperator) {
      await this.User.create({
        name: operatorName,
        email: operatorEmail,
        password: operatorPassword,
        role: 'OPERATOR',
        sekolahId: sekolah.id
      }, { transaction });
    }

    return sekolah;
  }

  async updateById(id, data, transaction) {
    return this.update(data, {
      where: { id },
      transaction
    });
  }

  async destroyById(id, transaction) {
    return this.destroy({
      where: { id },
      transaction
    });
  }

  async findSoalsBySekolahId(sekolahId, transaction) {
    return this.Soal.findAll({
      include: [
        {
          model: this.SoalKategori,
          required: true,
          where: { sekolahId },
          attributes: []
        }
      ],
      attributes: ['id'],
      raw: true,
      transaction
    });
  }
}

module.exports = SuperadminSekolahRepository;
