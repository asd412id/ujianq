const path = require('path');
const { Readable } = require('stream');
const { writeFileSync, mkdirSync, existsSync, rmSync } = require('fs');
const unzipper = require('unzipper');
const sekolahBackupService = require('../services/SekolahBackupService');
const { backupQueue } = require('../queues');
const { sendStatus } = require('../utils/ResponseHelper');

// Use shared volume path so the worker container can access the file.
// APP_ASSETS_PATH is mounted as a shared volume between app and worker containers.
const RESTORE_TMP_DIR = path.resolve(process.env.APP_ASSETS_PATH || '/app/uploads', '.restore-tmp');

function parseBooleanFlag(value) {
  if (typeof value === 'boolean') return value;
  const normalized = String(value ?? '').trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'y';
}

// Read only db.json meta from a zip buffer without extracting the whole archive.
async function readBackupMeta(zipBuffer) {
  return new Promise((resolve) => {
    let found = false;
    const stream = Readable.from(zipBuffer)
      .pipe(unzipper.Parse())
      .on('entry', (entry) => {
        if (found) { entry.autodrain(); return; }
        const rel = String(entry.path || '');
        if (rel === 'db.json' && entry.type === 'File') {
          found = true;
          const chunks = [];
          entry.on('data', (c) => chunks.push(c));
          entry.on('end', () => {
            try {
              const json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
              resolve(json?.meta || null);
            } catch { resolve(null); }
            stream.destroy();
          });
        } else {
          entry.autodrain();
        }
      })
      .on('error', () => resolve(null))
      .on('close', () => resolve(null));
  });
}

module.exports.backup = async (req, res) => {
  try {
    const { archive, filename } = await sekolahBackupService.backup({
      paramId: req.params?.id,
      sekolahId: req.user.sekolahId,
      queryInclude: req.query?.include
    });

    res.setHeader('Content-Type', 'application/zip');
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);

    archive.on('error', (err) => {
      console.error('[Backup] Archive error:', err.message);
      try {
        res.status(500).end(err.message);
      } catch {
        void err;
      }
    });

    archive.pipe(res);
    await archive.finalize();
  } catch (error) {
    console.error('[SekolahBackupController] backup:', error);
    return sendStatus(res, 500, 'Gagal membuat backup');
  }
};

module.exports.restore = async (req, res) => {
  let tmpFilePath;
  try {
    const backupFile = req.files?.backup;
    if (!backupFile) {
      return sendStatus(res, 406, 'File backup tidak ditemukan');
    }

    // Pre-validate sekolahId before queueing so mismatch can be handled synchronously
    const allowDifferentSchoolId = parseBooleanFlag(req.body?.allowDifferentSchoolId);
    const toSekolahId = String(req.params?.id || req.user.sekolahId);
    const meta = await readBackupMeta(backupFile.data);
    const fromSekolahId = String(meta?.sekolahId || '');
    if (fromSekolahId && fromSekolahId !== toSekolahId && !allowDifferentSchoolId) {
      return res.status(406).json({
        message: 'Backup tidak sesuai sekolah',
        fromSekolahId,
        toSekolahId
      });
    }

    // Write uploaded file to tmp dir instead of sending binary through Redis
    mkdirSync(RESTORE_TMP_DIR, { recursive: true });
    const tmpFilename = `restore-${Date.now()}-${Math.random().toString(16).slice(2)}.zip`;
    tmpFilePath = path.resolve(RESTORE_TMP_DIR, tmpFilename);
    writeFileSync(tmpFilePath, backupFile.data);

    const jobData = {
      paramId: req.params?.id,
      sekolahId: req.user.sekolahId,
      mode: req.body?.mode,
      include: req.body?.include,
      allowDifferentSchoolId,
      backupFilePath: tmpFilePath,
      backupFileName: backupFile.name
    };

    const job = await backupQueue.add('restore', jobData, {
      attempts: 1,
      removeOnComplete: { age: 3600 },
      removeOnFail: { age: 86400 }
    });

    return res.status(202).json({
      message: 'Restore sedang diproses',
      jobId: job.id
    });
  } catch (error) {
    // Clean up temp file if queue enqueue failed
    if (typeof tmpFilePath === 'string') {
      try { rmSync(tmpFilePath, { force: true }); } catch { /* ignore */ }
    }
    console.error('[SekolahBackupController] restore:', error);
    return sendStatus(res, 500, 'Gagal mengirim restore ke antrian');
  }
};

module.exports.__parseBooleanFlag = parseBooleanFlag;

module.exports.getRestoreStatus = async (req, res) => {
  try {
    const { jobId } = req.params;
    const job = await backupQueue.getJob(jobId);
    if (!job) {
      return sendStatus(res, 404, 'Job tidak ditemukan');
    }

    // Ownership check: only the school that submitted the job can view its status
    const requesterSekolahId = String(req.user.sekolahId);
    const jobSekolahId = String(job.data?.sekolahId || '');
    if (req.user.role !== 'SUPERADMIN' && requesterSekolahId !== jobSekolahId) {
      return sendStatus(res, 404, 'Job tidak ditemukan');
    }

    const state = await job.getState();
    const result = job.returnvalue;
    const failedReason = job.failedReason;

    return res.json({
      jobId: job.id,
      state,
      result: state === 'completed' ? result : undefined,
      error: state === 'failed' ? failedReason : undefined,
      progress: job.progress
    });
  } catch (error) {
    console.error('[SekolahBackupController] getRestoreStatus:', error);
    return sendStatus(res, 500, 'Gagal mengecek status restore');
  }
};
