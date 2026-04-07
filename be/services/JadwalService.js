const db = require('../configs/Database');
const JadwalRepository = require('../repositories/JadwalRepository');
const Jadwal = require('../models/JadwalModel');
const Peserta = require('../models/PesertaModel');
const Soal = require('../models/SoalModel');
const User = require('../models/UserModel');
const JadwalKategori = require('../models/JadwalKategoriModel');
const Mapel = require('../models/MapelModel');
const SoalItem = require('../models/SoalItemModel');
const PesertaLogin = require('../models/PesertaLoginModel');
const PesertaTest = require('../models/PesertaTestModel');

const repo = new JadwalRepository(Jadwal, Peserta, Soal, User, JadwalKategori, Mapel, SoalItem, PesertaLogin, PesertaTest);

async function list({ jadwalKategoryId, page, size, search, user }) {
  const isOperatorLike = user.role === 'OPERATOR' || user.role === 'SUPERADMIN';
  if (isOperatorLike) {
    return repo.findAllPaginatedOperator({ jadwalKategoryId, search, page, size });
  }
  return repo.findAllPaginatedPenilai({ jadwalKategoryId, search, page, size, userId: user.id });
}

async function findOne(id, jadwalKategoryId) {
  return repo.findByIdAndKategori(id, jadwalKategoryId);
}

async function save({ id, name, desc, start, end, duration, soal_count, shuffle, show_score, strict_page, active, soals, ruangs, penilais, jadwalKategoryId, user }) {
  if (!name || !start || !end || !duration || !soal_count || !Array.isArray(soals) || !soals.length || !Array.isArray(ruangs) || !ruangs.length) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }

  const s = soals.map(v => v.id);
  const r = ruangs.map(v => v.text);
  const u = penilais.map(v => v.id);
  const strt = new Date(start);
  const ed = new Date(end);

  const sCount = await repo.countSoalItems(s);

  const tr = await db.transaction();
  try {
    const pesertas = await repo.findPesertasByRuangs(r, user.sekolahId);

    if (id) {
      await repo.updateByIdAndKategori(id, jadwalKategoryId, {
        name,
        desc,
        start: strt,
        end: ed,
        duration,
        soal_count: (soal_count <= sCount ? soal_count : sCount),
        shuffle,
        show_score,
        strict_page,
        active
      }, { transaction: tr });

      const jadwal = await repo.findByIdAndKategori(id, jadwalKategoryId);
      if (!jadwal) {
        await tr.rollback();
        return { error: 'Data tidak ditemukan', status: 404 };
      }
      await jadwal.setSoals(s, { transaction: tr });
      await jadwal.setPesertas(pesertas, { transaction: tr });
      if (user.role === 'OPERATOR' || user.role === 'SUPERADMIN') {
        await jadwal.setUsers(u, { transaction: tr });
      }
    } else {
      const jadwal = await Jadwal.create({
        name,
        desc,
        start: strt,
        end: ed,
        duration,
        soal_count: (soal_count <= sCount ? soal_count : sCount),
        shuffle,
        show_score,
        strict_page,
        active,
        jadwalKategoryId,
      }, { transaction: tr });
      await jadwal.addPesertas(pesertas, { transaction: tr });
      await jadwal.addSoals(s, { transaction: tr });
      await jadwal.addUsers(u, { transaction: tr });
    }
    await tr.commit();
    return { message: 'Data berhasil disimpan', status: 201 };
  } catch (error) {
    await tr.rollback();
    throw error;
  }
}

async function remove(id, jadwalKategoryId) {
  await repo.destroyByIdAndKategori(id, jadwalKategoryId);
  return { message: 'Data berhasil dihapus', status: 202 };
}

async function getRuangs(jadwalId, sekolahId) {
  return repo.findRuangsByJadwal(jadwalId, sekolahId);
}

async function getRuangsSearch(jadwalId, search) {
  return repo.findPesertasWithSearch({ jadwalId, search });
}

async function monitor(jadwalId, ruang, search) {
  return repo.findMonitorPesertas({ jadwalId, ruang, search });
}

async function stopUjian(loginId, jadwalId, sekolahId) {
  const login = await repo.findPesertaLogin(loginId, jadwalId, sekolahId);
  if (!login) {
    return { error: 'Data tidak ditemukan', status: 404 };
  }
  await login.update({ end: new Date() });
  return { message: 'Ujian berhasil dihentikan', status: 202 };
}

async function resetUjian(loginId, jadwalId, sekolahId) {
  const login = await repo.findPesertaLogin(loginId, jadwalId, sekolahId);
  if (!login) {
    return { error: 'Data tidak ditemukan', status: 404 };
  }
  await login.destroy();
  return { message: 'Ujian berhasil direset', status: 202 };
}

async function resetLogin(jadwalId, sekolahId) {
  const pesertaIds = await repo.findPesertaIdsByJadwal(jadwalId, sekolahId);
  await repo.clearPesertaTokens(pesertaIds, sekolahId);
  return { message: 'Data login berhasil direset', status: 202 };
}

module.exports = { list, findOne, save, remove, getRuangs, getRuangsSearch, monitor, stopUjian, resetUjian, resetLogin };
