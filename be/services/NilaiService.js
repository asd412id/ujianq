const db = require('../configs/Database');
const NilaiRepository = require('../repositories/NilaiRepository');
const PesertaLogin = require('../models/PesertaLoginModel');
const Peserta = require('../models/PesertaModel');
const Jadwal = require('../models/JadwalModel');
const PesertaTest = require('../models/PesertaTestModel');
const SoalItem = require('../models/SoalItemModel');

const repo = new NilaiRepository(PesertaLogin, Peserta, Jadwal, PesertaTest, SoalItem);

async function getNilais(loginId, sekolahId) {
  const login = await repo.findLoginWithDetails(loginId, sekolahId);
  if (!login) {
    return { error: 'Data tidak ditemukan', status: 404 };
  }
  return { data: login, status: 200 };
}

async function setNilai(data, loginId, sekolahId) {
  const keys = Object.keys(data);
  if (!keys.length) {
    return { message: 'Tidak ada perubahan nilai', status: 200 };
  }

  const login = await repo.findLoginBySekolah(loginId, sekolahId);
  if (!login) {
    return { error: 'Data tidak ditemukan', status: 404 };
  }

  const tr = await db.transaction();
  try {
    for (const testId of keys) {
      const ptest = await repo.findPesertaTestWithOwnership(testId, loginId, sekolahId);
      if (!ptest) continue;
      const rawVal = parseFloat(data[testId]);
      const nilai = Number.isFinite(rawVal) ? parseFloat(rawVal.toFixed(2)) : 0;
      await repo.updateInstance(ptest, { nilai }, { transaction: tr });
    }
    await repo.updateInstance(login, { checked: true }, { transaction: tr });
    await tr.commit();
    return { message: 'Nilai berhasil diupdate', status: 200 };
  } catch (error) {
    await tr.rollback();
    throw error;
  }
}

async function getNilaiByJadwal(jid, ruang, sekolahId) {
  return repo.findNilaiByJadwalAndRuang(jid, ruang, sekolahId);
}

module.exports = { getNilais, setNilai, getNilaiByJadwal };
