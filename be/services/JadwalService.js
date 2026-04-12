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
const { cacheDel, cacheSet } = require('../utils/RedisCache');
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
  // Always query DB first — this returns ALL peserta (standby + active)
  const dbRows = await repo.findMonitorPesertas({ jadwalId, ruang, search, sekolahId });

  // Enrich with real-time Redis data for active exams (more up-to-date than DB)
  if (isRedisReady() && !search) {
    const cached = await examStore.getMonitorData(jadwalId, ruang);
    if (cached && cached.length) {
      const redisMap = new Map();
      for (const e of cached) {
        if (e.pesertaId) redisMap.set(String(e.pesertaId), e);
      }
      const plain = dbRows.map(r => (typeof r.toJSON === 'function' ? r.toJSON() : { ...r }));
      for (const row of plain) {
        const entry = redisMap.get(String(row.id));
        if (!entry || !entry.start) continue;
        // Overwrite peserta_logins with fresher Redis data
        row.peserta_logins = [{
          id: entry.loginId,
          start: entry.start,
          end: entry.end || null,
          peserta_tests: [{
            total_soal: entry.totalSoal || 0,
            dikerja: entry.dikerja || 0,
            total_nilai: entry.totalNilai || 0,
          }]
        }];
        if (entry.duration != null) {
          row.jadwals = [{ duration: Number(entry.duration) || 0 }];
        }
      }
      return plain;
    }
  }

  return dbRows;
}

async function stopUjian(loginId, jadwalId, sekolahId) {
  const tr = await db.transaction();
  let login;
  try {
    login = await repo.findPesertaLogin(loginId, jadwalId, sekolahId, { transaction: tr, lock: tr.LOCK.UPDATE });
    if (!login) {
      await tr.rollback();
      return { error: 'Data tidak ditemukan', status: 404 };
    }
    const { flushExamToDb } = require('./UjianService');
    await flushExamToDb(loginId);
    await repo.updateLoginEnd(login, { transaction: tr });
    await tr.commit();
  } catch (error) {
    await tr.rollback();
    throw error;
  }
  // Sync Redis after DB commit (stop exam only, do not logout account)
  const session = await examStore.getExamSession(loginId).catch(() => null);
  const ruang = session?.ruang || login.pesertum?.ruang || '';
  await examStore.markExamEnded(loginId, login.pesertaId, jadwalId, ruang).catch(() => {});
  return { message: 'Ujian berhasil dihentikan', status: 202 };
}

async function resetUjian(loginId, jadwalId, sekolahId) {
  const tr = await db.transaction();
  let login;
  try {
    login = await repo.findPesertaLogin(loginId, jadwalId, sekolahId, { transaction: tr, lock: tr.LOCK.UPDATE });
    if (!login) {
      await tr.rollback();
      return { error: 'Data tidak ditemukan', status: 404 };
    }
    await repo.destroyLogin(login, { transaction: tr });
    await tr.commit();
  } catch (error) {
    await tr.rollback();
    throw error;
  }
  // Clean up only exam session state in Redis after DB commit.
  // Do NOT revoke auth token here: reset ujian should not force account logout.
  const session = await examStore.getExamSession(loginId).catch(() => null);
  const ruang = session?.ruang || login.pesertum?.ruang || '';
  await examStore.cleanupExam(loginId, login.pesertaId).catch(() => {});
  await examStore.removeMonitorEntry(jadwalId, ruang, login.pesertaId).catch(() => {});
  return { message: 'Ujian berhasil direset', status: 202 };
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
  // Invalidate auth cache AFTER transaction commits so peserta is logged out.
  // Do NOT clear exam session keys here, because reset login should not reset/stop exam data.
  const REVOKED = '__REVOKED__';
  const TTL = 300;
  await Promise.all(pesertaIds.flatMap(id => [
    cacheDel(`auth:peserta:${id}`),
    cacheSet(`auth:peserta:token:${id}`, REVOKED, TTL),
  ])).catch(() => {});
  return { message: 'Data login berhasil direset', status: 202 };
}

module.exports = { list, findOne, save, remove, getRuangs, monitor, stopUjian, resetUjian, resetLogin };
