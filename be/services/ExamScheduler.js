const cron = require('node-cron');
const PesertaLogin = require('../models/PesertaLoginModel');
const Jadwal = require('../models/JadwalModel');
const ExamSchedulerRepository = require('../repositories/ExamSchedulerRepository');

const repo = new ExamSchedulerRepository(PesertaLogin, Jadwal);

const CRON_SCHEDULE = process.env.EXAM_CLEANUP_CRON || '*/2 * * * *';
const GRACE_SECONDS = Math.max(0, parseInt(process.env.EXAM_CLEANUP_GRACE_SECONDS, 10) || 300);
const BATCH_SIZE = 100;

let running = false;

async function closeAbandonedExams() {
  if (running) return;
  running = true;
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
    running = false;
  }
}

function startExamScheduler() {
  if (!cron.validate(CRON_SCHEDULE)) {
    console.error('[ExamScheduler] Invalid cron schedule:', CRON_SCHEDULE);
    return;
  }
  cron.schedule(CRON_SCHEDULE, closeAbandonedExams, {
    scheduled: true,
    timezone: undefined
  });
  console.log(`[ExamScheduler] Started (schedule: ${CRON_SCHEDULE}, grace: ${GRACE_SECONDS}s)`);
}

module.exports = { startExamScheduler, closeAbandonedExams };
