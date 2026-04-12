const db = require('../configs/Database');
const stripTags = require('striptags');
const stringSimilarity = require('string-similarity');
const { shuffle, shuffleSeeded } = require('../utils/Helpers');
const { sanitizePlainText } = require('../utils/SanitizeHtml');
const UjianRepository = require('../repositories/UjianRepository');
const { cacheGet, cacheSet } = require('../utils/RedisCache');
const { isRedisReady } = require('../configs/Redis');
const examStore = require('../utils/ExamRedisStore');
const { getExamFlushQueue } = require('../queues');
const Jadwal = require('../models/JadwalModel');
const Peserta = require('../models/PesertaModel');
const PesertaLogin = require('../models/PesertaLoginModel');
const PesertaTest = require('../models/PesertaTestModel');
const SoalItem = require('../models/SoalItemModel');
const Soal = require('../models/SoalModel');
const JadwalKategori = require('../models/JadwalKategoriModel');
const JadwalSoal = require('../models/JadwalSoalModel');

const repo = new UjianRepository(Jadwal, Peserta, PesertaLogin, PesertaTest, SoalItem, Soal, JadwalKategori, JadwalSoal);

const getCachedSoalItemIdsForJadwal = async (jadwalId, jadwalEnd) => {
  const cacheKey = `soal:jadwal:${jadwalId}:itemIds`;

  const cached = await cacheGet(cacheKey);
  if (Array.isArray(cached) && cached.length) {
    return cached;
  }

  const ids = await repo.findSoalItemIdsByJadwal(jadwalId);
  if (!ids.length) return [];

  const now = Date.now();
  const endTs = jadwalEnd ? new Date(jadwalEnd).getTime() : NaN;
  const MAX_CACHE_TTL_S = 24 * 60 * 60; // 24h safety cap
  const ttlMs = Number.isFinite(endTs) ? Math.max(endTs - now, 60000) : (10 * 60 * 1000);
  const ttlS = Math.min(Math.ceil(ttlMs / 1000), MAX_CACHE_TTL_S);
  await cacheSet(cacheKey, ids, ttlS);

  return ids;
};

const populateSoal = (data) => {
  if (!Array.isArray(data) || !data.length) {
    return Promise.resolve([]);
  }
  const items = [];
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (v.shuffle) {
      v.options = [...(shuffle(v.options || []))];
      v.relations = [...(shuffle(v.relations || []))];
    }
    items.push({
      type: v.type,
      num: i,
      text: v.text,
      options: v.options,
      labels: v.labels,
      corrects: v.corrects,
      relations: v.relations,
      answer: v.answer,
      bobot: v.bobot,
      jawaban: null,
      soalItemId: v.id
    });
  }
  return Promise.resolve(items);
};

// Small tolerance (ms) for client-server clock skew on answeredAt validation
const CLOCK_SKEW_TOLERANCE_MS = 5000;

// Window (ms) after exam close during which late submissions are accepted.
// Client may have been offline when cron auto-closed the exam.
const LATE_SUBMIT_WINDOW_MS = parseInt(process.env.LATE_SUBMIT_WINDOW_MS, 10) || 30 * 60 * 1000;

// Debounce interval for DB flush jobs (ms)
const FLUSH_DEBOUNCE_MS = parseInt(process.env.EXAM_FLUSH_DEBOUNCE_MS, 10) || 3000;

// ── Shared scoring logic (works on plain objects, no DB dependency) ──

function scoreAnswer(test, incomingPayload, totalBobot, partialScoring) {
  const safeType = test.type;
  let nilai = 0;
  let benar = 0;
  let newJawaban = null;
  const bobot = parseFloat(test.bobot) || 0;
  const maxNilai = totalBobot > 0 ? (bobot / totalBobot) * 100 : bobot;

  if (safeType === 'PG' || safeType === 'PGK' || safeType === 'BS' || safeType === 'JD') {
    const corrects = test.corrects || {};
    const allowedKeys = Object.keys(corrects);
    const incoming = (incomingPayload?.jawaban && typeof incomingPayload.jawaban === 'object' && incomingPayload.jawaban.corrects && typeof incomingPayload.jawaban.corrects === 'object') ? incomingPayload.jawaban.corrects : {};
    const normalized = {};

    if (safeType === 'PG') {
      let chosenKey = null;
      for (const k of allowedKeys) {
        if (incoming[k] === true) { chosenKey = k; break; }
      }
      for (const k of allowedKeys) {
        normalized[k] = chosenKey !== null && k === chosenKey;
      }
    } else if (safeType === 'PGK') {
      for (const k of allowedKeys) {
        normalized[k] = incoming[k] === true;
      }
    } else if (safeType === 'BS') {
      for (const k of allowedKeys) {
        const val = incoming[k];
        normalized[k] = (val === true || val === false) ? val : null;
      }
    } else if (safeType === 'JD') {
      const relationKeys = Array.isArray(test.relations) ? test.relations.map(r => r?.key).filter(Boolean) : [];
      for (const k of allowedKeys) {
        const val = incoming[k];
        normalized[k] = relationKeys.includes(val) ? val : null;
      }
    }

    for (const k of Object.keys(corrects)) {
      if (corrects[k] === normalized[k]) benar++;
    }

    const denom = Object.keys(corrects).length || 1;
    nilai = (benar / denom) * maxNilai;
    if (safeType === 'PG' && Math.abs(nilai - maxNilai) > 0.001) {
      nilai = 0;
    }
    if (safeType === 'PGK') {
      const selectedCount = Object.values(normalized).filter(v => v === true).length;
      const correctCount = Object.values(corrects).filter(v => v === true).length;
      if (selectedCount === 0 || selectedCount > correctCount) {
        nilai = 0;
      }
    }
    if (!partialScoring && (safeType === 'PGK' || safeType === 'BS' || safeType === 'JD')) {
      if (benar < denom) nilai = 0;
    }
    newJawaban = { corrects: normalized };
  } else if (safeType === 'IS' || safeType === 'U') {
    const pesertaAnswer = sanitizePlainText(incomingPayload?.jawaban?.answer ?? '');
    const kunciAnswer = sanitizePlainText(test.answer ?? '');
    const n = stringSimilarity.compareTwoStrings(stripTags(pesertaAnswer).toLowerCase(), stripTags(kunciAnswer).toLowerCase());
    nilai = n * maxNilai;
    newJawaban = { answer: pesertaAnswer };
  } else {
    return null;
  }

  const safeNilai = Number.isFinite(nilai) ? Math.max(0, nilai) : 0;
  return {
    nilai: safeNilai,
    jawaban: newJawaban,
  };
}

// ── Redis-first save jawaban ──

function isAnsweredAtAccepted(answerPayload, examEndMs, requireAnsweredAt = false) {
  if (!(typeof examEndMs === 'number' && examEndMs > 0)) return true;
  const answeredAt = answerPayload?.answeredAt;
  if (typeof answeredAt !== 'number' || !Number.isFinite(answeredAt)) {
    return requireAnsweredAt ? false : true;
  }
  return answeredAt <= examEndMs + CLOCK_SKEW_TOLERANCE_MS;
}

async function saveJawabanRedis(data, loginId, pesertaId, examEndMs, session, opts = {}) {
  const payload = data && typeof data === 'object' ? data : {};
  const keys = Object.keys(payload);
  if (!keys.length) return;

  const totalBobot = session.totalBobot || session.total_bobot || 0;
  const partialScoring = session.partialScoring !== undefined ? session.partialScoring : session.partial_scoring !== false;

  // Load test data from Redis
  const allTests = await examStore.getExamTests(loginId);
  if (!allTests) {
    // Redis miss — fallback to DB
    await saveJawabanDb(data, loginId, pesertaId, examEndMs);
    return;
  }

  // Deduplicate testIds to prevent double-scoring on repeated keys
  const uniqueKeys = [...new Set(keys)];

  let maxTouchedNum = null;

  for (const testId of uniqueKeys) {
    const test = allTests[testId];
    if (!test) continue;

    const v = payload[testId];
    if (!v || typeof v !== 'object') continue;

    // Validate answeredAt
    if (!isAnsweredAtAccepted(v, examEndMs, opts.requireAnsweredAt === true)) continue;

    const result = scoreAnswer(test, v, totalBobot, partialScoring);
    if (!result) continue;

    // Update test in Redis
    const updatedTest = { ...test, nilai: result.nilai, jawaban: result.jawaban };
    await examStore.saveAnswer(loginId, testId, updatedTest);

    // Update local snapshot so subsequent iterations on the same test are correct
    allTests[testId] = updatedTest;

    if (typeof test.num === 'number') {
      if (maxTouchedNum === null || test.num > maxTouchedNum) {
        maxTouchedNum = test.num;
      }
    }
  }

  // Update current number
  if (maxTouchedNum !== null) {
    const safeNum = Number.isFinite(maxTouchedNum) ? maxTouchedNum : 0;
    await examStore.updateCurrentNumber(loginId, safeNum);
  }

  // Recompute totalNilai/dikerja from the FRESH allTests state (post-saves)
  // This avoids race conditions where concurrent writes corrupt the aggregate
  let totalNilai = 0;
  let dikerja = 0;
  for (const [, t] of Object.entries(allTests)) {
    totalNilai += parseFloat(t.nilai) || 0;
    if (t.jawaban) dikerja++;
  }

  // Update monitor aggregate (ruang is cached in session during warmUp)
  if (session.jadwalId && session.ruang) {
    await examStore.updateMonitor(session.jadwalId, session.ruang, String(pesertaId), {
      totalNilai: Number(parseFloat(totalNilai).toFixed(2)),
      dikerja,
      currentNumber: maxTouchedNum !== null ? maxTouchedNum : undefined,
    });
  }

  // Enqueue debounced DB flush (unique jobId per call to avoid BullMQ duplicate rejection)
  try {
    const q = getExamFlushQueue();
    await q.add('flush', { loginId }, {
      delay: FLUSH_DEBOUNCE_MS,
      removeOnComplete: { age: 60, count: 10 },
      removeOnFail: { age: 3600, count: 50 },
    });
  } catch (err) {
    console.warn('[UjianService] Failed to enqueue flush job:', err.message);
  }
}

// ── DB-only save jawaban (fallback / legacy) ──

const saveJawabanDb = async (data, loginId, pesertaId, examEndMs, opts = {}) => {
  const payload = data && typeof data === 'object' ? data : {};
  const keys = Object.keys(payload);
  if (!keys.length) return;

  const tr = await db.transaction();
  try {
    const login = await repo.findPesertaLoginForSave(loginId, pesertaId, opts, tr);
    if (!login) {
      await tr.commit();
      return;
    }

    const tests = await repo.findPesertaTestsByIds(keys, loginId, tr);
    const totalBobot = parseFloat(login.total_bobot) || 0;
    const partialScoring = login.partial_scoring !== false;

    let maxTouchedNum = null;

    for (const test of tests) {
      const v = payload[String(test.id)];
      if (!v || typeof v !== 'object') continue;

      if (!isAnsweredAtAccepted(v, examEndMs, opts.requireAnsweredAt === true)) continue;

      const result = scoreAnswer(test, v, totalBobot, partialScoring);
      if (!result) continue;

      await repo.updatePesertaTest(test, { nilai: result.nilai, jawaban: result.jawaban }, { transaction: tr });

      if (typeof test.num === 'number') {
        if (maxTouchedNum === null || test.num > maxTouchedNum) {
          maxTouchedNum = test.num;
        }
      }
    }

    if (maxTouchedNum !== null) {
      const safeNum = Number.isFinite(maxTouchedNum) ? maxTouchedNum : 0;
      await repo.updatePesertaLoginCurrentNumber(loginId, pesertaId, safeNum, opts, tr);
    }

    await tr.commit();
  } catch (error) {
    await tr.rollback();
    throw error;
  }
};

async function listUjians({ pesertaId, page, size }) {
  const excludeIds = await repo.findAlreadyTakenJadwalIds(pesertaId);
  return repo.findAvailableUjians({ pesertaId, excludeIds, page, size });
}

async function getTes({ jadwalId, pesertaId }) {
  const jadwal = await repo.findActiveJadwalForPeserta(jadwalId, pesertaId);
  if (!jadwal) {
    return { error: 'Jadwal tidak ditemukan', status: 404 };
  }

  const existingLogin = await repo.findPesertaLogin(jadwalId, pesertaId);
  if (existingLogin) {
    return { error: 'Anda telah mengikuti ujian ini!', status: 406 };
  }

  // Flush stale Redis exam state for this peserta before creating a new session.
  // This avoids old active pointers / monitor entries surviving reset actions.
  if (isRedisReady()) {
    try {
      const staleLoginId = await examStore.getActiveLoginId(pesertaId);
      if (staleLoginId) {
        const staleSession = await examStore.getExamSession(staleLoginId);
        await examStore.cleanupExam(staleLoginId, pesertaId);
        if (staleSession?.jadwalId && staleSession?.ruang) {
          await examStore.removeMonitorEntry(staleSession.jadwalId, staleSession.ruang, pesertaId);
        }
      }
    } catch (err) {
      console.warn('[UjianService] Redis stale cleanup failed:', err.message);
    }
  }

  const soalAttrs = [
    'id', 'type', 'num', 'text', 'bobot', 'options', 'labels',
    'corrects', 'relations', 'answer', 'shuffle',
  ];

  let soals = [];

  if (jadwal.shuffle) {
    const ids = await getCachedSoalItemIdsForJadwal(jadwal.id, jadwal.end);
    if (!ids.length) {
      return { error: 'Soal tidak tersedia pada jadwal', status: 404 };
    }
    const seed = `${jadwal.id}:${pesertaId}`;
    const pickedCount = Math.min(jadwal.soal_count || 0, ids.length);
    const picked = shuffleSeeded([...ids], seed).slice(0, pickedCount);
    if (picked.length) {
      soals = await repo.findSoalItemsByIds(picked, soalAttrs);
      const idx = new Map(picked.map((v, i) => [String(v), i]));
      soals.sort((a, b) => {
        return (idx.get(String(a.id)) ?? 0) - (idx.get(String(b.id)) ?? 0);
      });
    }
  } else {
    soals = await repo.findSoalItemsOrdered(jadwal.id, soalAttrs, jadwal.soal_count);
  }

  if (!soals.length) {
    return { error: 'Soal tidak tersedia pada jadwal', status: 404 };
  }

  const items = await populateSoal(soals);
  const totalBobot = items.reduce((sum, item) => sum + (parseFloat(item.bobot) || 0), 0);
  const tr = await db.transaction();
  try {
    const login = await repo.createPesertaLoginWithTests({
      start: new Date(),
      jadwalId: jadwal.id,
      pesertaId,
      total_bobot: totalBobot,
      partial_scoring: jadwal.partial_scoring !== false,
      peserta_tests: items
    }, [PesertaTest], tr);
    await tr.commit();

    const plogin = await repo.findPesertaLoginByPk(login.id, {
      include: [
        {
          model: Jadwal,
          attributes: ['name', 'start', 'end', 'duration', 'show_score', 'strict_page']
        },
        {
          model: PesertaTest,
          attributes: ['id', 'type', 'num', 'text', 'options', 'labels', 'relations', 'jawaban']
        }
      ],
      order: [
        [PesertaTest, 'num', 'asc'],
        [PesertaTest, 'id', 'asc']
      ]
    });

    // Warm-up Redis cache for this exam session (non-blocking)
    const pesertaRow = await Peserta.findByPk(pesertaId, { attributes: ['name', 'username', 'ruang'], raw: true });
    examStore.warmUpExam({
      loginId: login.id,
      pesertaId,
      jadwalId: jadwal.id,
      start: login.start,
      duration: jadwal.duration,
      totalBobot,
      partialScoring: jadwal.partial_scoring !== false,
      showScore: !!jadwal.show_score,
      strictPage: !!jadwal.strict_page,
      jadwalName: jadwal.name,
      jadwalEnd: jadwal.end,
      ruang: pesertaRow?.ruang || '',
      pesertaName: pesertaRow?.name || '',
      pesertaUsername: pesertaRow?.username || '',
      // Merge PesertaTest UUIDs (from DB) into items (which have scoring fields but no UUIDs).
      // items and plogin.peserta_tests are both sorted by num ASC so index mapping is safe.
      tests: items.map((item, idx) => ({
        ...item,
        id: (plogin.peserta_tests || [])[idx]?.id,
      })),
    }).catch(err => console.warn('[UjianService] Redis warmup failed:', err.message));

    return { data: { ...plogin.toJSON(), server_time: Date.now() } };
  } catch (error) {
    await tr.rollback();
    if (error?.name === 'SequelizeUniqueConstraintError') {
      return { error: 'Anda telah mengikuti ujian ini!', status: 406 };
    }
    throw error;
  }
}

async function saveJawaban({ data, loginId, pesertaId, login, autoClose }) {
  let examEndMs = 0;
  if (login) {
    const start = new Date(login.start);
    const duration = login.jadwal?.duration ?? login.duration ?? 0;
    examEndMs = start.getTime() + (duration * 60 * 1000);
  }

  // Redis-first path
  if (isRedisReady() && login?._fromRedis) {
    const session = await examStore.getExamSession(loginId);
    if (session) {
      await saveJawabanRedis(data, loginId, pesertaId, examEndMs, session);

      if (autoClose) {
        try {
          await flushAndClose(loginId, pesertaId, session);
        } catch (err) {
          return { error: err.message, status: 500 };
        }
        return { message: 'Data disimpan, ujian ditutup otomatis (waktu habis)', status: 202 };
      }
      return { message: 'Data berhasil disimpan', status: 202 };
    }
  }

  // Fallback: DB-only path
  await saveJawabanDb(data, loginId, pesertaId, examEndMs);

  if (autoClose) {
    await repo.closePesertaLogin(loginId, pesertaId);
    return { message: 'Data disimpan, ujian ditutup otomatis (waktu habis)', status: 202 };
  }
  return { message: 'Data berhasil disimpan', status: 202 };
}

// Force flush all dirty Redis data to DB, then close the exam
async function flushAndClose(loginId, pesertaId, session) {
  let flushFailed = false;
  try {
    // 1. Flush dirty tests to DB synchronously
    await flushExamToDb(loginId);
  } catch (err) {
    console.error('[UjianService] flushAndClose flush error:', err.message);
    flushFailed = true;
  }

  try {
    // 2. Close in DB (always attempt, even if flush failed)
    await repo.closePesertaLogin(loginId, pesertaId);
    // 3. Mark ended in Redis
    await examStore.markExamEnded(loginId, pesertaId, session.jadwalId, session.ruang || null);
  } catch (err) {
    console.error('[UjianService] flushAndClose close error:', err.message);
  }

  if (flushFailed) {
    throw new Error('Gagal menyimpan data ujian ke database. Silakan coba lagi.');
  }
}

// Flush dirty exam data from Redis to DB (used by BullMQ worker too)
async function flushExamToDb(loginId) {
  const dirtyIds = await examStore.getDirtyTestIds(loginId);
  if (!dirtyIds.length) return;

  const allTests = await examStore.getExamTests(loginId);
  if (!allTests) return;

  const session = await examStore.getExamSession(loginId);

  const tr = await db.transaction();
  try {
    // Batch update all dirty tests
    for (const testId of dirtyIds) {
      const test = allTests[testId];
      if (!test) continue;
      await PesertaTest.update(
        { nilai: test.nilai, jawaban: test.jawaban },
        { where: { id: testId, pesertaLoginId: loginId }, transaction: tr }
      );
    }

    // Update current_number
    if (session) {
      await PesertaLogin.update(
        { current_number: session.currentNumber || 0 },
        { where: { id: loginId }, transaction: tr }
      );
    }

    await tr.commit();
    // Clear dirty set
    await examStore.clearDirtyTestIds(loginId, dirtyIds);
  } catch (error) {
    await tr.rollback();
    throw error;
  }
}

async function stopUjian(loginId, pesertaId) {
  // Force flush before stopping
  if (isRedisReady()) {
    const session = await examStore.getExamSession(loginId);
    if (session) {
      try {
        await flushExamToDb(loginId);
        await examStore.markExamEnded(loginId, pesertaId, session.jadwalId, session.ruang || null);
      } catch (err) {
        console.warn('[UjianService] Redis flush on stop failed:', err.message);
      }
    }
  }

  await repo.stopPesertaLogin(loginId, pesertaId);
  return { message: 'Ujian berhasil dihentikan', status: 202 };
}

async function lateSubmitJawaban({ loginId, pesertaId, data }) {
  // Try Redis first for the exam session
  if (isRedisReady()) {
    const session = await examStore.getExamSession(loginId);
    if (session && String(session.pesertaId) === String(pesertaId)) {
      const endStr = session.end;
      if (endStr) {
        const closedAt = new Date(endStr).getTime();
        const now = Date.now();
        if (now - closedAt > LATE_SUBMIT_WINDOW_MS) {
          return { error: 'Batas waktu pengiriman jawaban telah habis', status: 410 };
        }
      }

      const start = new Date(session.start);
      const examEndMs = start.getTime() + (session.duration * 60 * 1000);

      await saveJawabanRedis(data, loginId, pesertaId, examEndMs, session, { requireAnsweredAt: true });

      // Immediately flush to DB since this is late-submit
      try { await flushExamToDb(loginId); } catch (err) {
        console.warn('[UjianService] lateSubmit flush error:', err.message);
      }

      return { message: 'Jawaban terlambat berhasil disimpan', status: 202 };
    }
  }

  // Fallback: DB path
  const login = await repo.findPesertaLoginForLateSubmit(loginId, pesertaId);
  if (!login) {
    return { error: 'Ujian tidak ditemukan', status: 404 };
  }

  const closedAt = new Date(login.end).getTime();
  const now = Date.now();
  if (now - closedAt > LATE_SUBMIT_WINDOW_MS) {
    return { error: 'Batas waktu pengiriman jawaban telah habis', status: 410 };
  }

  const start = new Date(login.start);
  const duration = login.jadwal?.duration ?? 0;
  const examEndMs = start.getTime() + (duration * 60 * 1000);

  await saveJawabanDb(data, loginId, pesertaId, examEndMs, { allowClosed: true, requireAnsweredAt: true });

  return { message: 'Jawaban terlambat berhasil disimpan', status: 202 };
}

async function getSelesai({ pesertaId, page, size }) {
  return repo.findSelesaiPaginated({ pesertaId, page, size });
}

// Expose for testing
module.exports = {
  listUjians,
  getTes,
  saveJawaban,
  stopUjian,
  lateSubmitJawaban,
  getSelesai,
  flushExamToDb,
  _saveJawabanDb: saveJawabanDb,
  _saveJawabanRedis: saveJawabanRedis,
  _scoreAnswer: scoreAnswer,
  _LATE_SUBMIT_WINDOW_MS: LATE_SUBMIT_WINDOW_MS,
  _CLOCK_SKEW_TOLERANCE_MS: CLOCK_SKEW_TOLERANCE_MS
};
