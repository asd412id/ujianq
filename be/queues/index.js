const { Queue } = require('bullmq');
const { createBullConnection } = require('../configs/Redis');

// Lazy-init: avoid creating Redis connections at import time.
// Connections are created on first access, not when this module is required.
let _backupQueue;
let _examSchedulerQueue;
let _backupConnection;
let _examSchedulerConnection;

function getBackupQueue() {
  if (!_backupQueue) {
    _backupConnection = createBullConnection();
    _backupQueue = new Queue('backup', {
      connection: _backupConnection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: { age: 3600, count: 50 },
        removeOnFail: { age: 86400, count: 200 }
      }
    });
  }
  return _backupQueue;
}

function getExamSchedulerQueue() {
  if (!_examSchedulerQueue) {
    _examSchedulerConnection = createBullConnection();
    _examSchedulerQueue = new Queue('exam-scheduler', {
      connection: _examSchedulerConnection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: { age: 600, count: 20 },
        removeOnFail: { age: 3600, count: 50 }
      }
    });
  }
  return _examSchedulerQueue;
}

async function closeQueues() {
  await Promise.allSettled([
    _backupQueue?.close(),
    _examSchedulerQueue?.close()
  ]);
  await Promise.allSettled([
    _backupConnection?.quit(),
    _examSchedulerConnection?.quit()
  ]);
  _backupQueue = null;
  _examSchedulerQueue = null;
  _backupConnection = null;
  _examSchedulerConnection = null;
}

// Proxy objects that lazily initialize queues on first property access
module.exports = {
  get backupQueue() { return getBackupQueue(); },
  get examSchedulerQueue() { return getExamSchedulerQueue(); },
  closeQueues
};
