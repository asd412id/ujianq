const { Worker } = require('bullmq');
const { createBullConnection } = require('../configs/Redis');

let worker;

function startExamFlushWorker() {
  worker = new Worker(
    'exam-flush',
    async (job) => {
      const { loginId } = job.data;
      if (!loginId) throw new Error('Missing loginId in job data');

      // Lazy-require to avoid circular deps
      const { flushExamToDb } = require('../services/UjianService');
      await flushExamToDb(loginId);
    },
    {
      connection: createBullConnection(),
      concurrency: 5,
    }
  );

  worker.on('failed', (job, err) => {
    console.error(`[ExamFlushWorker] Job ${job?.id} failed: ${err.message}`);
  });

  worker.on('error', (err) => {
    console.error('[ExamFlushWorker] Error:', err.message);
  });

  console.log('[ExamFlushWorker] Started');
  return worker;
}

async function closeExamFlushWorker() {
  if (worker) {
    await worker.close();
    worker = null;
  }
}

module.exports = { startExamFlushWorker, closeExamFlushWorker };
