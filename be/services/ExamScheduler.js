const cron = require('node-cron');
const { Op, literal } = require('sequelize');
const PesertaLogin = require('../models/PesertaLoginModel');
const Jadwal = require('../models/JadwalModel');

// Auto-close abandoned exams every 2 minutes.
// Finds PesertaLogin where end IS NULL and exam timer has expired.
const CRON_SCHEDULE = process.env.EXAM_CLEANUP_CRON || '*/2 * * * *';
// Extra buffer (seconds) beyond timer expiry before auto-closing.
// Gives offline clients time to reconnect and sync answers.
const GRACE_SECONDS = Math.max(0, parseInt(process.env.EXAM_CLEANUP_GRACE_SECONDS, 10) || 300);
const BATCH_SIZE = 100;

let running = false;

async function closeAbandonedExams() {
  if (running) return;
  running = true;
  try {
    // Find all PesertaLogin where:
    //   end IS NULL  AND  NOW() > start + duration + grace
    // We join Jadwal to get the duration.
    const expired = await PesertaLogin.findAll({
      where: {
        end: { [Op.eq]: null },
        // Raw SQL: NOW() > start + INTERVAL duration MINUTE + INTERVAL grace SECOND
        [Op.and]: [
          literal(`NOW() > \`peserta_logins\`.\`start\` + INTERVAL \`jadwal\`.\`duration\` MINUTE + INTERVAL ${Number(GRACE_SECONDS)} SECOND`)
        ]
      },
      include: [{
        model: Jadwal,
        attributes: ['id', 'duration'],
        required: true
      }],
      attributes: ['id', 'start'],
      limit: BATCH_SIZE,
      raw: false
    });

    if (expired.length === 0) {
      return;
    }

    const ids = expired.map(e => e.id);
    const now = new Date();

    const [affectedCount] = await PesertaLogin.update(
      { end: now },
      { where: { id: { [Op.in]: ids }, end: { [Op.eq]: null } } }
    );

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
    timezone: undefined // uses server timezone
  });
  console.log(`[ExamScheduler] Started (schedule: ${CRON_SCHEDULE}, grace: ${GRACE_SECONDS}s)`);
}

module.exports = { startExamScheduler, closeAbandonedExams };
