const { promises: fsp, existsSync, rmSync } = require('fs');
const path = require('path');
const { Worker } = require('bullmq');
const { createBullConnection } = require('../configs/Redis');

// Must match the path used by the controller — shared volume between app and worker containers.
const RESTORE_TMP_DIR = path.resolve(process.env.APP_ASSETS_PATH || '/app/uploads', '.restore-tmp');

let worker;

function startBackupWorker() {
  worker = new Worker(
    'backup',
    async (job) => {
      if (job.name !== 'restore') {
        throw new Error(`Unknown job name: ${job.name}`);
      }

      const sekolahBackupService = require('../services/SekolahBackupService');

      // Read backup file from temp path written by controller
      const { backupFilePath, backupFileName, ...restData } = job.data;
      let result;
      try {
        if (!backupFilePath || !existsSync(backupFilePath)) {
          throw new Error('Backup file not found on disk');
        }
        // Validate path is within expected temp directory
        const resolved = path.resolve(backupFilePath);
        if (!resolved.startsWith(RESTORE_TMP_DIR + path.sep) && resolved !== RESTORE_TMP_DIR) {
          throw new Error('Invalid backup file path');
        }
        const fileBuffer = await fsp.readFile(backupFilePath);
        const data = {
          ...restData,
          backupFile: {
            name: backupFileName || 'backup.zip',
            data: fileBuffer
          }
        };
        result = await sekolahBackupService.restore(data);
      } finally {
        // Clean up temp file
        if (backupFilePath && existsSync(backupFilePath)) {
          try { rmSync(backupFilePath, { force: true }); } catch { /* ignore */ }
        }
      }

      if (result.error) {
        const err = new Error(result.error);
        err.status = result.status;
        throw err;
      }

      return result;
    },
    {
      connection: createBullConnection(),
      concurrency: 1,
      limiter: {
        max: 1,
        duration: 5000
      }
    }
  );

  worker.on('completed', (job, result) => {
    console.log(`[BackupWorker] Job ${job.id} completed: ${result?.message || 'OK'}`);
  });

  worker.on('failed', (job, err) => {
    console.error(`[BackupWorker] Job ${job?.id} failed: ${err.message}`);
  });

  worker.on('error', (err) => {
    console.error('[BackupWorker] Error:', err.message);
  });

  console.log('[BackupWorker] Started');
  return worker;
}

async function closeBackupWorker() {
  if (worker) {
    await worker.close();
    worker = null;
  }
}

module.exports = { startBackupWorker, closeBackupWorker };
