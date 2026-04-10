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

  const totalBobot = parseFloat(login.total_bobot) || 0;

  const tr = await db.transaction();
  try {
    // Batch: load all PesertaTest records in one query instead of N+1
    const ptests = await repo.findPesertaTestsByIdsWithOwnership(keys, loginId, sekolahId);
    const ptestMap = new Map(ptests.map(pt => [String(pt.id), pt]));

    const updates = [];
    for (const testId of keys) {
      const ptest = ptestMap.get(testId);
      if (!ptest) continue;
      const rawVal = parseFloat(data[testId]);
      let nilai = Number.isFinite(rawVal) ? parseFloat(rawVal.toFixed(2)) : 0;
      // Clamp to max allowed score for this question (weighted proportion)
      if (totalBobot > 0) {
        const bobot = parseFloat(ptest.bobot) || 0;
        const maxNilai = parseFloat(((bobot / totalBobot) * 100).toFixed(2));
        nilai = Math.min(nilai, maxNilai);
      }
      // Always enforce non-negative
      nilai = Math.max(0, nilai);
      updates.push(repo.updateInstance(ptest, { nilai }, { transaction: tr }));
    }
    await Promise.all(updates);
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
