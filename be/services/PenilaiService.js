const db = require('../configs/Database');
const PenilaiRepository = require('../repositories/PenilaiRepository');
const User = require('../models/UserModel');
const Mapel = require('../models/MapelModel');

const repo = new PenilaiRepository(User, Mapel);

async function list({ sekolahId, page, size, search }) {
  return repo.findAllPaginatedHidePassword({ sekolahId, search, page, size });
}

async function findOne(id, sekolahId) {
  return repo.findPenilaiByIdAndSekolah(id, sekolahId);
}

async function save({ id, name, email, password, confirm_password, mapels, sekolahId }) {
  // Email uniqueness check
  const checkEmail = await repo.findByEmail(email, id);
  if (checkEmail) {
    return { error: `Email "${email}" sudah digunakan`, status: 406 };
  }

  if (password && password !== confirm_password) {
    return { error: 'Perulangan password tidak benar', status: 406 };
  }

  const safeMapels = Array.isArray(mapels) ? mapels : [];
  const m = safeMapels.map(v => v.id);

  const tr = await db.transaction();
  try {
    if (id) {
      if (!name || !email || !safeMapels.length) {
        await tr.rollback();
        return { error: 'Data yang dikirim tidak lengkap', status: 406 };
      }
      const data = { name, email };
      if (password) data.password = password;
      await repo.updateByIdAndSekolah(id, sekolahId, data, { transaction: tr });

      const penilai = await repo.findPenilaiRawByIdAndSekolah(id, sekolahId, { transaction: tr });
      if (!penilai) {
        await tr.rollback();
        return { error: 'Data tidak ditemukan', status: 404 };
      }
      await repo.setMapels(penilai, m, { transaction: tr });
    } else {
      if (!name || !email || !password || !safeMapels.length) {
        await tr.rollback();
        return { error: 'Data yang dikirim tidak lengkap', status: 406 };
      }
      const penilai = await repo.createPenilai({
        name, email, password, role: 'PENILAI', sekolahId
      }, { transaction: tr });
      await repo.addMapels(penilai, m, { transaction: tr });
    }
    await tr.commit();
    return { message: 'Data berhasil disimpan', status: 201 };
  } catch (error) {
    await tr.rollback();
    throw error;
  }
}

async function remove(id, sekolahId) {
  const destroyed = await repo.destroyByIdAndSekolah(id, sekolahId);
  if (destroyed) {
    return { message: 'Data berhasil dihapus', status: 202 };
  }
  return { error: 'Data gagal dihapus', status: 500 };
}

module.exports = { list, findOne, save, remove };
