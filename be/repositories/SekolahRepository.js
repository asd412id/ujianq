const BaseRepository = require('./BaseRepository');

class SekolahRepository extends BaseRepository {
  constructor(model, mapelModel, userModel, pesertaModel, soalModel, soalKategoriModel, jadwalModel, jadwalKategoriModel) {
    super(model);
    this.Mapel = mapelModel;
    this.User = userModel;
    this.Peserta = pesertaModel;
    this.Soal = soalModel;
    this.SoalKategori = soalKategoriModel;
    this.Jadwal = jadwalModel;
    this.JadwalKategori = jadwalKategoriModel;
  }

  async findById(id, options = {}) {
    return this.findByPk(id, options);
  }

  async findByIdWithStorage(id) {
    return this.findByPk(id, { attributes: ['id', 'maxStorageBytes', 'storageUsedBytes'] });
  }

  async updateSekolah(instance, data) {
    return instance.update(data);
  }

  async countMapel(sekolahId) {
    return this.Mapel.count({ where: { sekolahId } });
  }

  async countPenilai(sekolahId) {
    return this.User.count({ where: { role: 'PENILAI', sekolahId } });
  }

  async countPeserta(sekolahId) {
    return this.Peserta.count({ where: { sekolahId } });
  }

  async countSoalAll(sekolahId) {
    return this.Soal.count({
      include: [{
        model: this.SoalKategori,
        required: true,
        where: { sekolahId },
        attributes: []
      }]
    });
  }

  async countSoalByUser(sekolahId, userId) {
    return this.Soal.count({
      include: [
        {
          model: this.SoalKategori,
          required: true,
          where: { sekolahId },
          attributes: []
        },
        {
          model: this.User,
          required: true,
          where: { id: userId },
          attributes: []
        }
      ]
    });
  }

  async countJadwalAll(sekolahId) {
    return this.Jadwal.count({
      include: [{
        model: this.JadwalKategori,
        required: true,
        where: { sekolahId },
        attributes: []
      }]
    });
  }

  async countJadwalByUser(sekolahId, userId) {
    return this.Jadwal.count({
      include: [
        {
          model: this.JadwalKategori,
          required: true,
          where: { sekolahId },
          attributes: []
        },
        {
          model: this.User,
          required: true,
          where: { id: userId },
          attributes: []
        }
      ]
    });
  }
}

module.exports = SekolahRepository;
