const { Queue } = require('bullmq');
const { createBullConnection } = require('../configs/Redis');

// Lazy-init: avoid creating Redis connections at import time.
// Connections are created on first access, not when this module is required.
let _backupQueue;
let _examSchedulerQueue;
let _examFlushQueue;
let _backupConnection;
let _examSchedulerConnection;
let _examFlushConnection;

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

function getExamFlushQueue() {
  if (!_examFlushQueue) {
    _examFlushConnection = createBullConnection();
    _examFlushQueue = new Queue('exam-flush', {
      connection: _examFlushConnection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: { age: 60, count: 10 },
        removeOnFail: { age: 3600, count: 100 }
      }
    });
  }
  return _examFlushQueue;
}

async function closeQueues() {
  await Promise.allSettled([
    _backupQueue?.close(),
    _examSchedulerQueue?.close(),
    _examFlushQueue?.close()
  ]);
  await Promise.allSettled([
    _backupConnection?.quit(),
    _examSchedulerConnection?.quit(),
    _examFlushConnection?.quit()
  ]);
  _backupQueue = null;
  _examSchedulerQueue = null;
  _examFlushQueue = null;
  _backupConnection = null;
  _examSchedulerConnection = null;
  _examFlushConnection = null;
}

// Proxy objects that lazily initialize queues on first property access
module.exports = {
  get backupQueue() { return getBackupQueue(); },
  get examSchedulerQueue() { return getExamSchedulerQueue(); },
  getExamFlushQueue,
  closeQueues
};
