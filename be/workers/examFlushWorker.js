const { Worker } = require('bullmq');
const { createBullConnection } = require('../configs/Redis');

let worker;

function startExamFlushWorker() {
  // Concurrency configurable via env — default 5, bump to 10-20 for peak
  const concurrency = Math.max(1, parseInt(process.env.EXAM_FLUSH_CONCURRENCY, 10) || 5);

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
      concurrency,
      limiter: {
        // Rate limit: allow burst of 4x concurrency per second to prevent overload
        max: Math.min(concurrency * 4, 40),
        duration: 1000
      }
    }
  );

  worker.on('failed', (job, err) => {
    console.error(`[ExamFlushWorker] Job ${job?.id} failed: ${err.message}`);
  });

  worker.on('error', (err) => {
    console.error('[ExamFlushWorker] Error:', err.message);
  });

  console.log(`[ExamFlushWorker] Started (concurrency=${concurrency})`);
  return worker;
}

async function closeExamFlushWorker() {
  if (worker) {
    await worker.close();
    worker = null;
  }
}

module.exports = { startExamFlushWorker, closeExamFlushWorker };