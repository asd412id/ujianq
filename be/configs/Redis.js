const Redis = require('ioredis');

const REDIS_HOST = process.env.REDIS_HOST || 'localhost';
const REDIS_PORT = Number(process.env.REDIS_PORT || 6379);
const REDIS_PASSWORD = process.env.REDIS_PASSWORD || undefined;

const baseOpts = {
  host: REDIS_HOST,
  port: REDIS_PORT,
  password: REDIS_PASSWORD,
  retryStrategy(times) {
    const delay = Math.min(times * 200, 5000);
    return delay;
  },
  reconnectOnError(err) {
    const target = 'READONLY';
    return err.message.includes(target);
  }
};

// Shared instance for caching and rate limiting
const redis = new Redis({
  ...baseOpts,
  lazyConnect: true,
  enableReadyCheck: true,
  // Connection reliability — fail fast on issues
  connectTimeout: 10000,
  commandTimeout: 5000,
  maxRetriesPerRequest: 3,
  keepAlive: 30000,
  // Don't queue commands when disconnected — prevents stale writes during Redis outage
  enableOfflineQueue: false
});

redis.on('connect', () => {
  console.log('[Redis] Connected');
});

redis.on('error', (err) => {
  console.error('[Redis] Error:', err.message);
});

redis.on('close', () => {
  console.log('[Redis] Connection closed');
});

// Deferred connect — called once at app startup
async function connectRedis() {
  try {
    await redis.connect();
  } catch (err) {
    console.error('[Redis] Initial connection failed:', err.message);
  }
}

// Factory for BullMQ (requires maxRetriesPerRequest: null, separate instance per queue/worker)
function createBullConnection() {
  return new Redis({
    ...baseOpts,
    maxRetriesPerRequest: null,
    enableReadyCheck: false
  });
}

function isRedisReady() {
  return redis.status === 'ready';
}

async function closeRedis() {
  try {
    await redis.quit();
  } catch {
    redis.disconnect();
  }
}

module.exports = {
  redis,
  connectRedis,
  createBullConnection,
  isRedisReady,
  closeRedis
};
