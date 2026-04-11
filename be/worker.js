require('dotenv').config();
const db = require('./configs/Database');
const { connectRedis, closeRedis } = require('./configs/Redis');
const { startBackupWorker, closeBackupWorker } = require('./workers/backupWorker');
const { startExamSchedulerWorker, closeExamSchedulerWorker } = require('./workers/examSchedulerWorker');
const { startExamFlushWorker, closeExamFlushWorker } = require('./workers/examFlushWorker');
const { examSchedulerQueue } = require('./queues');

let shuttingDown = false;

async function main() {
  try {
    await db.authenticate();
    console.log('[Worker] Database connected');
  } catch (err) {
    console.error('[Worker] Database connection failed:', err.message);
    process.exit(1);
  }

  await connectRedis();

  startBackupWorker();
  startExamSchedulerWorker();
  startExamFlushWorker();

  // Register the repeatable job for exam cleanup (every 2 minutes)
  const intervalMs = Math.max(30000, parseInt(process.env.EXAM_CLEANUP_INTERVAL_MS, 10) || 120000);
  await examSchedulerQueue.upsertJobScheduler('close-abandoned', {
    every: intervalMs
  }, {
    name: 'close-abandoned'
  });
  console.log(`[Worker] Exam scheduler registered (every ${intervalMs / 1000}s)`);

  console.log('[Worker] All workers started');
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Worker] ${signal} received, shutting down...`);

  try {
    // Flush all dirty exam data before shutting down
    const examStore = require('./utils/ExamRedisStore');
    const { flushExamToDb } = require('./services/UjianService');
    const dirtyLoginIds = await examStore.getAllDirtyLoginIds();
    if (dirtyLoginIds.length) {
      console.log(`[Worker] Flushing ${dirtyLoginIds.length} dirty exam(s) to DB...`);
      await Promise.allSettled(dirtyLoginIds.map(id => flushExamToDb(id)));
      console.log('[Worker] Exam flush complete');
    }

    await Promise.allSettled([
      closeBackupWorker(),
      closeExamSchedulerWorker(),
      closeExamFlushWorker()
    ]);
    await closeRedis();
    await db.close();
  } catch (err) {
    console.error('[Worker] Shutdown error:', err.message);
  }

  console.log('[Worker] Shutdown complete');
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  console.error('[Worker] Unhandled rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Worker] Uncaught exception:', err);
  shutdown('uncaughtException');
});

main().catch((err) => {
  console.error('[Worker] Fatal:', err);
  process.exit(1);
});
