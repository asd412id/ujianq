const BaseRepository = require('./BaseRepository');
const { Op } = require('sequelize');

class UserRepository extends BaseRepository {
  constructor(model, sekolahModel, pesertaModel) {
    super(model);
    this.Sekolah = sekolahModel;
    this.Peserta = pesertaModel;
  }

  async findByEmail(email) {
    return this.findOne({ where: { email } });
  }

  async findByEmailExcludingId(email, id) {
    return this.findOne({
      where: {
        email,
        id: { [Op.ne]: id }
      }
    });
  }

  async createSekolahWithUser(data) {
    return this.Sekolah.create(data, { include: [this.model] });
  }

  async findPesertaByUsername(username) {
    return this.Peserta.findOne({ where: { username } });
  }

  async updateById(id, data) {
    return this.update(data, { where: { id }, individualHooks: true });
  }

  async findByPkWithSekolah(id) {
    return this.model.scope('hidePassword').findByPk(id, {
      include: [this.Sekolah]
    });
  }

  async findAllUsers(where) {
    return this.model.scope('hidePassword').findAll({
      where,
      order: [['name', 'asc']],
      include: this.Sekolah
    });
  }

  async updateInstance(instance, data) {
    return instance.update(data);
  }

  async findAllUsersExcludingSuperadmin(sekolahId, isSuperadmin) {
    const where = {
      role: { [Op.ne]: 'SUPERADMIN' }
    };
    if (!isSuperadmin) {
      where.sekolahId = sekolahId;
    }
    return this.model.scope('hidePassword').findAll({
      where,
      order: [['name', 'asc']],
      include: this.Sekolah
    });
  }
}

module.exports = UserRepository;
