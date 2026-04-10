const BaseRepository = require('./BaseRepository');
const { Op, fn, col } = require('sequelize');

class SoalKategoriRepository extends BaseRepository {
  constructor(model, soalModel) {
    super(model);
    this.Soal = soalModel;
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
      attributes: {
        include: [[fn('count', col('soals.id')), 'soal_count']]
      },
      include: [{ model: this.Soal, attributes: [] }],
      order: [['createdAt', 'desc']],
      group: ['id'],
      distinct: true,
      subQuery: false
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

  async findSoalsByKategoriId(kategoriId, sekolahId) {
    const where = { soalKategoryId: kategoriId };
    const include = sekolahId
      ? [{
          model: this.model,
          required: true,
          attributes: [],
          where: { sekolahId }
        }]
      : [];
    return this.Soal.findAll({
      where,
      attributes: ['id'],
      include
    });
  }
}

module.exports = SoalKategoriRepository;
