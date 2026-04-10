const PesertaLogin = require('../models/PesertaLoginModel');
const Jadwal = require('../models/JadwalModel');
const ExamSchedulerRepository = require('../repositories/ExamSchedulerRepository');
const { cacheSetNX, cacheDel } = require('../utils/RedisCache');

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
