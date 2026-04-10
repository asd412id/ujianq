const { Worker } = require('bullmq');
const { createBullConnection } = require('../configs/Redis');

let worker;

function startExamSchedulerWorker() {
  worker = new Worker(
    'exam-scheduler',
    async (job) => {
      if (job.name !== 'close-abandoned') {
        throw new Error(`Unknown job name: ${job.name}`);
      }

      // Lazy-require to avoid circular deps at import time
      const { closeAbandonedExams } = require('../services/ExamScheduler');
      await closeAbandonedExams();
    },
    {
      connection: createBullConnection(),
      concurrency: 1
    }
  );

  worker.on('completed', (job) => {
    // Silent on success — closeAbandonedExams logs internally
    void job;
  });

  worker.on('failed', (job, err) => {
    console.error(`[ExamSchedulerWorker] Job ${job?.id} failed: ${err.message}`);
  });

  worker.on('error', (err) => {
    console.error('[ExamSchedulerWorker] Error:', err.message);
  });

  console.log('[ExamSchedulerWorker] Started');
  return worker;
}

async function closeExamSchedulerWorker() {
  if (worker) {
    await worker.close();
    worker = null;
  }
}

module.exports = { startExamSchedulerWorker, closeExamSchedulerWorker };
