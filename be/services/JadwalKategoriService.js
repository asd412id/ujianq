const db = require('../configs/Database');
const JadwalKategoriRepository = require('../repositories/JadwalKategoriRepository');
const JadwalKategori = require('../models/JadwalKategoriModel');
const Jadwal = require('../models/JadwalModel');
const SoalKategori = require('../models/SoalKategoriModel');

const repo = new JadwalKategoriRepository(JadwalKategori, Jadwal, SoalKategori);

async function list({ sekolahId, page, size, search }) {
  return repo.findAllPaginated({ sekolahId, search, page, size });
}

async function findOne(id, sekolahId) {
  return repo.findByIdAndSekolah(id, sekolahId);
}

async function save({ id, name, desc, soal_kategories, sekolahId }) {
  if (!name) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }

  const safeSoalKategories = Array.isArray(soal_kategories) ? soal_kategories : [];
  const sk = safeSoalKategories.map(v => v.id);

  const tr = await db.transaction();
  try {
    if (id) {
      await repo.updateByIdAndSekolah(id, sekolahId, { name, desc }, { transaction: tr });
      const jk = await repo.findByIdAndSekolah(id, sekolahId, { transaction: tr });
      if (!jk) {
        await tr.rollback();
        return { error: 'Data tidak ditemukan', status: 404 };
      }
      await repo.setSoalKategories(jk, sk, { transaction: tr });
    } else {
      const jk = await repo.createForSekolah({ name, desc }, sekolahId, { transaction: tr });
      await repo.addSoalKategories(jk, sk, { transaction: tr });
    }
    await tr.commit();
    return { message: 'Data berhasil disimpan', status: 201 };
  } catch (error) {
    await tr.rollback();
    throw error;
  }
}

async function remove(id, sekolahId) {
  await repo.destroyByIdAndSekolah(id, sekolahId);
  return { message: 'Data berhasil dihapus', status: 202 };
}

module.exports = { list, findOne, save, remove };
