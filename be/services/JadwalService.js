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
const { cacheDel } = require('../utils/RedisCache');
const { isRedisReady } = require('../configs/Redis');
const examStore = require('../utils/ExamRedisStore');

const repo = new JadwalRepository(Jadwal, Peserta, Soal, User, JadwalKategori, Mapel, SoalItem, PesertaLogin, PesertaTest);

async function list({ jadwalKategoryId, page, size, search, user }) {
  const isOperatorLike = user.role === 'OPERATOR' || user.role === 'SUPERADMIN';
  if (isOperatorLike) {
    return repo.findAllPaginatedOperator({ jadwalKategoryId, search, page, size });
  }
  return repo.findAllPaginatedPenilai({ jadwalKategoryId, search, page, size, userId: user.id });
}

async function findOne(id, jadwalKategoryId, sekolahId) {
  return repo.findByIdAndKategori(id, jadwalKategoryId, { sekolahId });
}

async function save({ id, name, desc, start, end, duration, soal_count, shuffle, show_score, partial_scoring, strict_page, active, soals, ruangs, penilais, jadwalKategoryId, user }) {
  if (!name || !start || !end || !duration || !soal_count || !Array.isArray(soals) || !soals.length || !Array.isArray(ruangs) || !ruangs.length) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }

  const parsedDuration = parseInt(duration, 10);
  const parsedSoalCount = parseInt(soal_count, 10);
  if (!Number.isFinite(parsedDuration) || parsedDuration < 1) {
    return { error: 'Durasi harus minimal 1 menit', status: 406 };
  }
  if (!Number.isFinite(parsedSoalCount) || parsedSoalCount < 1) {
    return { error: 'Jumlah soal harus minimal 1', status: 406 };
  }

  const strt = new Date(start);
  const ed = new Date(end);
  if (isNaN(strt.getTime()) || isNaN(ed.getTime())) {
    return { error: 'Format tanggal tidak valid', status: 406 };
  }
  if (ed <= strt) {
    return { error: 'Tanggal selesai harus setelah tanggal mulai', status: 406 };
  }

  const s = soals.map(v => v?.id).filter(Boolean);
  const r = ruangs.map(v => v?.text).filter(Boolean);
  if (!s.length || !r.length) {
    return { error: 'Data soal atau ruang tidak valid', status: 406 };
  }
  const u = Array.isArray(penilais) ? penilais.map(v => v.id) : [];

  const tr = await db.transaction();
  try {
    const sCount = await repo.countSoalItems(s, { transaction: tr });

    // Guard: soal banks must contain at least 1 soal item
    if (sCount < 1) {
      await tr.rollback();
      return { error: 'Bank soal yang dipilih tidak memiliki soal. Tambahkan soal ke bank soal terlebih dahulu.', status: 406 };
    }

    const effectiveSoalCount = parsedSoalCount <= sCount ? parsedSoalCount : sCount;
    const isCapped = effectiveSoalCount < parsedSoalCount;

    const pesertas = await repo.findPesertasByRuangs(r, user.sekolahId, { transaction: tr });

    if (id) {
      await repo.updateByIdAndKategori(id, jadwalKategoryId, {
        name,
        desc,
        start: strt,
        end: ed,
        duration: parsedDuration,
        soal_count: effectiveSoalCount,
        shuffle,
        show_score,
        partial_scoring: partial_scoring !== false,
        strict_page,
        active
      }, { transaction: tr, sekolahId: user.sekolahId });

      const jadwal = await repo.findByIdAndKategori(id, jadwalKategoryId, { transaction: tr, sekolahId: user.sekolahId });
      if (!jadwal) {
        await tr.rollback();
        return { error: 'Data tidak ditemukan', status: 404 };
      }
      await repo.setJadwalSoals(jadwal, s, { transaction: tr });
      await repo.setJadwalPesertas(jadwal, pesertas, { transaction: tr });
      if (user.role === 'OPERATOR' || user.role === 'SUPERADMIN') {
        await repo.setJadwalUsers(jadwal, u, { transaction: tr });
      }
    } else {
      // Verify jadwalKategoryId belongs to user's sekolah
      const kategori = await JadwalKategori.findOne({ where: { id: jadwalKategoryId, sekolahId: user.sekolahId }, transaction: tr });
      if (!kategori) {
        await tr.rollback();
        return { error: 'Kategori jadwal tidak ditemukan', status: 404 };
      }
      const jadwal = await repo.createJadwal({
        name,
        desc,
        start: strt,
        end: ed,
        duration: parsedDuration,
        soal_count: effectiveSoalCount,
        shuffle,
        show_score,
        partial_scoring: partial_scoring !== false,
        strict_page,
        active,
        jadwalKategoryId,
      }, { transaction: tr });
      await repo.addJadwalPesertas(jadwal, pesertas, { transaction: tr });
      await repo.addJadwalSoals(jadwal, s, { transaction: tr });
      await repo.addJadwalUsers(jadwal, u, { transaction: tr });
    }
    await tr.commit();
    // Invalidate cached soal item IDs for this jadwal (used in shuffle mode).
    // Only needed for updates — new jadwals have no cached data yet.
    if (id && isRedisReady()) {
      cacheDel(`soal:jadwal:${id}:itemIds`).catch(() => {});
    }
    if (isCapped) {
      return {
        message: `Data berhasil disimpan. Jumlah soal disesuaikan dari ${parsedSoalCount} menjadi ${effectiveSoalCount} sesuai total soal yang tersedia di bank soal.`,
        status: 201
      };
    }
    return { message: 'Data berhasil disimpan', status: 201 };
  } catch (error) {
    await tr.rollback();
    throw error;
  }
}

async function remove(id, jadwalKategoryId, sekolahId) {
  await repo.destroyByIdAndKategori(id, jadwalKategoryId, { sekolahId });
  return { message: 'Data berhasil dihapus', status: 202 };
}

async function getRuangs(jadwalId, sekolahId) {
  return repo.findRuangsByJadwal(jadwalId, sekolahId);
}

async function monitor(jadwalId, ruang, search, sekolahId) {
  // Try Redis cache first (only when no search filter for simplicity)
  if (isRedisReady() && !search) {
    const cached = await examStore.getMonitorData(jadwalId, ruang);
    if (cached && cached.length) {
      // Transform Redis flat shape to match Sequelize nested shape expected by frontend
      return cached.map(e => ({
        id: e.pesertaId || e.loginId,
        name: e.name || '',
        username: e.username || '',
        token: null,
        peserta_logins: e.start ? [{
          id: e.loginId,
          start: e.start,
          end: e.end || null,
          peserta_tests: [{
            total_soal: e.totalSoal || 0,
            dikerja: e.dikerja || 0,
            total_nilai: e.totalNilai || 0,
          }]
        }] : [],
        jadwals: [{ duration: Number(e.duration) || 0 }]
      }));
    }
  }
  // Fallback: DB query
  return repo.findMonitorPesertas({ jadwalId, ruang, search, sekolahId });
}

async function stopUjian(loginId, jadwalId, sekolahId) {
  const tr = await db.transaction();
  try {
    const login = await repo.findPesertaLogin(loginId, jadwalId, sekolahId, { transaction: tr, lock: tr.LOCK.UPDATE });
    if (!login) {
      await tr.rollback();
      return { error: 'Data tidak ditemukan', status: 404 };
    }
    await repo.updateLoginEnd(login, { transaction: tr });
    await tr.commit();
    return { message: 'Ujian berhasil dihentikan', status: 202 };
  } catch (error) {
    await tr.rollback();
    throw error;
  }
}

async function resetUjian(loginId, jadwalId, sekolahId) {
  const tr = await db.transaction();
  try {
    const login = await repo.findPesertaLogin(loginId, jadwalId, sekolahId, { transaction: tr, lock: tr.LOCK.UPDATE });
    if (!login) {
      await tr.rollback();
      return { error: 'Data tidak ditemukan', status: 404 };
    }
    await repo.destroyLogin(login, { transaction: tr });
    await tr.commit();
    return { message: 'Ujian berhasil direset', status: 202 };
  } catch (error) {
    await tr.rollback();
    throw error;
  }
}

async function resetLogin(jadwalId, sekolahId) {
  const tr = await db.transaction();
  let pesertaIds;
  try {
    pesertaIds = await repo.findPesertaIdsByJadwal(jadwalId, sekolahId, { transaction: tr });
    await repo.clearPesertaTokens(pesertaIds, sekolahId, { transaction: tr });
    await tr.commit();
  } catch (error) {
    await tr.rollback();
    throw error;
  }
  // Invalidate auth cache AFTER transaction commits (non-critical, outside transaction scope)
  await Promise.all(pesertaIds.map(id => cacheDel(`auth:peserta:${id}`))).catch(() => {});
  return { message: 'Data login berhasil direset', status: 202 };
}

module.exports = { list, findOne, save, remove, getRuangs, monitor, stopUjian, resetUjian, resetLogin };
