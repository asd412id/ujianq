const PesertaLogin = require('../models/PesertaLoginModel');
const Jadwal = require('../models/JadwalModel');
const ExamSchedulerRepository = require('../repositories/ExamSchedulerRepository');
const { cacheSetNX, cacheDel } = require('../utils/RedisCache');
const { isRedisReady } = require('../configs/Redis');

const repo = new ExamSchedulerRepository(PesertaLogin, Jadwal);

const GRACE_SECONDS = Math.max(0, parseInt(process.env.EXAM_CLEANUP_GRACE_SECONDS, 10) || 300);
const BATCH_SIZE = 100;
const LOCK_KEY = 'exam-scheduler:lock';
const LOCK_TTL = 60; // seconds

async function closeAbandonedExams() {
  // Atomic distributed lock via Redis SET NX
  const acquired = await cacheSetNX(LOCK_KEY, { ts: Date.now() }, LOCK_TTL);
  if (!acquired) return;
  try {
    const expired = await repo.findExpiredLogins(GRACE_SECONDS, BATCH_SIZE);

    if (expired.length === 0) {
      return;
    }

    // Flush dirty Redis answers to DB BEFORE closing — prevents data loss when
    // students disconnect (browser crash, network loss) and the scheduler auto-
    // closes their login. Without this step, answers marked dirty in Redis are
    // orphaned because closeExpiredLogins() sets end=now directly via SQL,
    // and markExamEnded() then deletes the Redis keys.
    if (isRedisReady()) {
      const { flushExamToDb } = require('./UjianService');
      await Promise.allSettled(
        expired.map(async (e) => {
          try {
            await flushExamToDb(e.id);
          } catch (err) {
            console.warn(`[ExamScheduler] flush failed for login ${e.id}:`, err.message);
          }
        })
      );
    }

    const ids = expired.map(e => e.id);
    const now = new Date();

    const [affectedCount] = await repo.closeExpiredLogins(ids, now);

    if (affectedCount > 0) {
      console.log(`[ExamScheduler] Auto-closed ${affectedCount} abandoned exam(s)`);
    }
  } catch (error) {
    console.error('[ExamScheduler] Error:', error.message);
  } finally {
    await cacheDel(LOCK_KEY);
  }
}

module.exports = { closeAbandonedExams };
