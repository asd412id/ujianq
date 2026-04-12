'use strict';

const { redis, isRedisReady } = require('../configs/Redis');
const {
  cacheHMSet, cacheHGet, cacheHGetAll, cacheHDel,
  cacheSAdd, cacheSMembers, cacheSRem,
  cacheExpire, cacheGet, cacheSet, cacheDel
} = require('./RedisCache');

// ── Key Schema ──
const KEY = {
  login:   (id) => `exam:login:${id}`,
  tests:   (id) => `exam:login:${id}:tests`,
  dirty:   (id) => `exam:login:${id}:dirty`,
  active:  (id) => `exam:active:${id}`,
  monitor: (jid, ruang) => `exam:monitor:${jid}:${ruang}`,
};

// Default TTL buffer added to exam duration (30 min for late-submit window + margin)
const TTL_BUFFER_S = 30 * 60;
// Max TTL in seconds (24h safety cap)
const MAX_TTL_S = 24 * 60 * 60;

function computeTtl(durationMinutes) {
  const s = Math.ceil((durationMinutes || 120) * 60) + TTL_BUFFER_S;
  return Math.min(s, MAX_TTL_S);
}

// ── Warm-up: load exam session into Redis after getTes creates it ──

async function warmUpExam({ loginId, pesertaId, jadwalId, start, duration, totalBobot, partialScoring, showScore, strictPage, jadwalName, jadwalEnd, ruang, pesertaName, pesertaUsername, tests, existingEnd }) {
  if (!isRedisReady()) return;

  const ttl = computeTtl(duration);

  try {
    // 1. Exam session metadata
    const loginData = {
      pesertaId,
      jadwalId,
      start: new Date(start).toISOString(),
      duration: String(duration),
      totalBobot: String(totalBobot),
      partialScoring: partialScoring ? '1' : '0',
      showScore: showScore ? '1' : '0',
      strictPage: strictPage ? '1' : '0',
      jadwalName: jadwalName || '',
      jadwalEnd: jadwalEnd ? new Date(jadwalEnd).toISOString() : '',
      ruang: ruang || '',
      currentNumber: '0',
      end: existingEnd ? new Date(existingEnd).toISOString() : '',
    };
    await cacheHMSet(KEY.login(loginId), loginData);
    await cacheExpire(KEY.login(loginId), ttl);

    // 2. Dirty set: create with placeholder then set TTL (EXPIRE on non-existent key is a no-op)
    await cacheSAdd(KEY.dirty(loginId), '__init__');
    await cacheExpire(KEY.dirty(loginId), ttl);
    await cacheSRem(KEY.dirty(loginId), '__init__');

    // 3. PesertaTest entries (field = testId, value = JSON)
    if (Array.isArray(tests) && tests.length) {
      const testData = {};
      for (const t of tests) {
        // Use dataValues for Sequelize instances, or plain object
        const raw = t.dataValues || t;
        testData[String(raw.id)] = JSON.stringify({
          num: raw.num,
          type: raw.type,
          corrects: raw.corrects || null,
          relations: raw.relations || null,
          answer: raw.answer ?? null,
          bobot: raw.bobot || 0,
          jawaban: raw.jawaban ?? null,
          nilai: parseFloat(raw.nilai) || 0,
          text: raw.text || '',
          options: raw.options || null,
          labels: raw.labels || null,
        });
      }
      await cacheHMSet(KEY.tests(loginId), testData);
      await cacheExpire(KEY.tests(loginId), ttl);
    }

    // 4. Active exam pointer
    await cacheSet(KEY.active(pesertaId), loginId, ttl);

    // 5. Monitor entry
    if (ruang && jadwalId) {
      const monitorEntry = JSON.stringify({
        loginId,
        name: pesertaName || '',
        username: pesertaUsername || '',
        start: new Date(start).toISOString(),
        end: null,
        totalNilai: 0,
        dikerja: 0,
        totalSoal: tests ? tests.length : 0,
        currentNumber: 0,
        duration: Number(duration) || 0,
      });
      await redis.hset(KEY.monitor(jadwalId, ruang), String(pesertaId), monitorEntry);
      await cacheExpire(KEY.monitor(jadwalId, ruang), ttl);
    }
  } catch (err) {
    console.warn('[ExamRedisStore] warmUpExam error:', err.message);
  }
}

// ── Getters ──

async function getActiveLoginId(pesertaId) {
  return cacheGet(KEY.active(pesertaId));
}

async function getExamSession(loginId) {
  const data = await cacheHGetAll(KEY.login(loginId));
  if (!data) return null;
  return {
    id: loginId,
    pesertaId: data.pesertaId,
    jadwalId: data.jadwalId,
    start: data.start,
    duration: Number(data.duration),
    totalBobot: parseFloat(data.totalBobot) || 0,
    partialScoring: data.partialScoring === '1',
    showScore: data.showScore === '1',
    strictPage: data.strictPage === '1',
    jadwalName: data.jadwalName,
    jadwalEnd: data.jadwalEnd || null,
    ruang: data.ruang || null,
    currentNumber: parseInt(data.currentNumber, 10) || 0,
    end: data.end || null,
  };
}

async function getExamTests(loginId) {
  const raw = await cacheHGetAll(KEY.tests(loginId));
  if (!raw) return null;
  const result = {};
  for (const [id, json] of Object.entries(raw)) {
    try { result[id] = JSON.parse(json); } catch { /* skip corrupt */ }
  }
  return result;
}

async function getExamTest(loginId, testId) {
  return cacheHGet(KEY.tests(loginId), String(testId));
}

// ── Save answer to Redis ──

async function saveAnswer(loginId, testId, testData) {
  if (!isRedisReady()) return false;
  try {
    const key = KEY.tests(loginId);
    const dirtyKey = KEY.dirty(loginId);
    // Pipeline: atomic batch to reduce round-trips
    const pipeline = redis.pipeline();
    pipeline.hset(key, String(testId), JSON.stringify(testData));
    pipeline.sadd(dirtyKey, String(testId));
    await pipeline.exec();
    return true;
  } catch (err) {
    console.warn('[ExamRedisStore] saveAnswer error:', err.message);
    return false;
  }
}

async function updateCurrentNumber(loginId, num) {
  if (!isRedisReady()) return;
  try {
    // Only advance, never go back
    const current = parseInt(await redis.hget(KEY.login(loginId), 'currentNumber'), 10) || 0;
    if (num > current) {
      await redis.hset(KEY.login(loginId), 'currentNumber', String(num));
    }
  } catch {
    // Non-critical
  }
}

// ── Monitor helpers ──

async function updateMonitor(jadwalId, ruang, pesertaId, patch) {
  if (!isRedisReady() || !jadwalId || !ruang) return;
  try {
    const key = KEY.monitor(jadwalId, ruang);
    const raw = await redis.hget(key, pesertaId);
    let entry = {};
    if (raw) {
      try { entry = JSON.parse(raw); } catch { entry = {}; }
    }
    Object.assign(entry, patch);
    await redis.hset(key, pesertaId, JSON.stringify(entry));
  } catch {
    // Non-critical
  }
}

async function getMonitorData(jadwalId, ruang) {
  if (!isRedisReady()) return null;
  try {
    const raw = await redis.hgetall(KEY.monitor(jadwalId, ruang));
    if (!raw || !Object.keys(raw).length) return null;
    const result = [];
    for (const [pid, json] of Object.entries(raw)) {
      try {
        const entry = JSON.parse(json);
        entry.pesertaId = pid;
        result.push(entry);
      } catch { /* skip */ }
    }
    return result;
  } catch {
    return null;
  }
}

// ── Dirty set & flush helpers ──

async function getDirtyTestIds(loginId) {
  const members = await cacheSMembers(KEY.dirty(loginId));
  // Filter out internal placeholder used during TTL initialization
  return members ? members.filter(m => m !== '__init__') : [];
}

async function clearDirtyTestIds(loginId, testIds) {
  if (testIds && testIds.length) {
    await cacheSRem(KEY.dirty(loginId), ...testIds);
  }
}

// ── Stop exam ──

async function markExamEnded(loginId, pesertaId, jadwalId, ruang) {
  if (!isRedisReady()) return;
  try {
    const now = new Date().toISOString();
    await redis.hset(KEY.login(loginId), 'end', now);
    await cacheDel(KEY.active(pesertaId));

    // Update monitor
    if (jadwalId && ruang) {
      await updateMonitor(jadwalId, ruang, String(pesertaId), { end: now });
    }

    // Shorten TTLs: keep data for 30 min for late-submit
    const shortTtl = TTL_BUFFER_S;
    await cacheExpire(KEY.login(loginId), shortTtl);
    await cacheExpire(KEY.tests(loginId), shortTtl);
    await cacheExpire(KEY.dirty(loginId), shortTtl);
  } catch (err) {
    console.warn('[ExamRedisStore] markExamEnded error:', err.message);
  }
}

// ── Cleanup ──

async function removeMonitorEntry(jadwalId, ruang, pesertaId) {
  if (!isRedisReady() || !jadwalId || !ruang) return;
  try {
    await cacheHDel(KEY.monitor(jadwalId, ruang), String(pesertaId));
  } catch {
    // Non-critical
  }
}

async function cleanupExam(loginId, pesertaId) {
  if (!isRedisReady()) return;
  try {
    await cacheDel(KEY.login(loginId));
    await cacheDel(KEY.tests(loginId));
    await cacheDel(KEY.dirty(loginId));
    await cacheDel(KEY.active(pesertaId));
  } catch {
    // Non-critical
  }
}

// ── Flush all active exams (for shutdown) ──

async function getAllDirtyLoginIds() {
  if (!isRedisReady()) return [];
  try {
    // Phase 1: Collect all dirty keys via SCAN (sync accumulation, no async in data handler)
    const allKeys = [];
    const stream = redis.scanStream({ match: 'exam:login:*:dirty', count: 100 });
    await new Promise((resolve, reject) => {
      stream.on('data', (keys) => {
        for (const k of keys) allKeys.push(k);
      });
      stream.on('end', resolve);
      stream.on('error', reject);
    });

    // Phase 2: Check each key for non-empty members
    const ids = [];
    for (const k of allKeys) {
      try {
        const members = await redis.smembers(k);
        if (members.length > 0) {
          const match = k.match(/^exam:login:(.+):dirty$/);
          if (match) ids.push(match[1]);
        }
      } catch {
        // Skip individual key errors
      }
    }
    return ids;
  } catch {
    return [];
  }
}

module.exports = {
  KEY,
  warmUpExam,
  getActiveLoginId,
  getExamSession,
  getExamTests,
  getExamTest,
  saveAnswer,
  updateCurrentNumber,
  updateMonitor,
  getMonitorData,
  getDirtyTestIds,
  clearDirtyTestIds,
  markExamEnded,
  removeMonitorEntry,
  cleanupExam,
  getAllDirtyLoginIds,
  computeTtl,
};
