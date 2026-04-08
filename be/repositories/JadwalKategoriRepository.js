const BaseRepository = require('./BaseRepository');
const { Op, literal } = require('sequelize');

class JadwalKategoriRepository extends BaseRepository {
  constructor(model, jadwalModel, soalKategoriModel) {
    super(model);
    this.Jadwal = jadwalModel;
    this.SoalKategori = soalKategoriModel;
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
      include: [
        {
          model: this.Jadwal,
          required: false,
          attributes: ['id']
        },
        {
          model: this.SoalKategori,
          as: 'soal_kategories',
          attributes: [
            'id',
            [
              literal(
                "CASE WHEN soal_kategories.desc IS NULL OR soal_kategories.desc = '' THEN soal_kategories.name ELSE concat(soal_kategories.name, ' (', soal_kategories.desc, ')') END"
              ),
              'name'
            ]
          ],
          through: { attributes: [] }
        }
      ],
      order: [['createdAt', 'desc']],
      group: ['id'],
      distinct: true
    });
  }

  async findByIdAndSekolah(id, sekolahId, options = {}) {
    return this.findOne({ where: { id, sekolahId }, ...options });
  }

  async updateByIdAndSekolah(id, sekolahId, data, options = {}) {
    return this.update(data, { where: { id, sekolahId }, ...options });
  }

  async createForSekolah(data, sekolahId, options = {}) {
    return this.create({ ...data, sekolahId }, options);
  }

  async destroyByIdAndSekolah(id, sekolahId) {
    return this.destroy({ where: { id, sekolahId } });
  }

  async setSoalKategories(instance, ids, options = {}) {
    return instance.setSoal_kategories(ids, options);
  }

  async addSoalKategories(instance, ids, options = {}) {
    return instance.addSoal_kategories(ids, options);
  }
}

module.exports = JadwalKategoriRepository;
