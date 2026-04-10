const { redis, isRedisReady } = require('../configs/Redis');

async function cacheGet(key) {
  if (!isRedisReady()) return null;
  try {
    const raw = await redis.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.warn('[RedisCache] cacheGet error:', key, err.message);
    return null;
  }
}

async function cacheSet(key, value, ttlSeconds) {
  if (!isRedisReady()) return;
  try {
    const payload = JSON.stringify(value);
    if (ttlSeconds && ttlSeconds > 0) {
      await redis.set(key, payload, 'EX', Math.ceil(ttlSeconds));
    } else {
      await redis.set(key, payload);
    }
  } catch {
    // Silently fail — cache is non-critical
  }
}

/**
 * Atomic set-if-not-exists with TTL. Returns true if key was set.
 */
async function cacheSetNX(key, value, ttlSeconds) {
  if (!isRedisReady()) return false;
  try {
    const payload = JSON.stringify(value);
    const result = await redis.set(key, payload, 'EX', Math.ceil(ttlSeconds), 'NX');
    return result === 'OK';
  } catch {
    return false;
  }
}

async function cacheDel(key) {
  if (!isRedisReady()) return;
  try {
    await redis.del(key);
  } catch {
    // Silently fail
  }
}

module.exports = { cacheGet, cacheSet, cacheSetNX, cacheDel };
