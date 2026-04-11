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

// ── Hash operations ──

async function cacheHSet(key, field, value) {
  if (!isRedisReady()) return;
  try {
    await redis.hset(key, field, typeof value === 'string' ? value : JSON.stringify(value));
  } catch {
    // Silently fail
  }
}

async function cacheHMSet(key, obj) {
  if (!isRedisReady()) return;
  try {
    // Pass object directly to avoid spread argument limit (>65536 args)
    const mapped = {};
    for (const [f, v] of Object.entries(obj)) {
      mapped[f] = typeof v === 'string' ? v : JSON.stringify(v);
    }
    if (Object.keys(mapped).length) await redis.hmset(key, mapped);
  } catch {
    // Silently fail
  }
}

async function cacheHGet(key, field) {
  if (!isRedisReady()) return null;
  try {
    const raw = await redis.hget(key, field);
    if (raw === null) return null;
    try { return JSON.parse(raw); } catch { return raw; }
  } catch (err) {
    console.warn('[RedisCache] cacheHGet error:', key, field, err.message);
    return null;
  }
}

async function cacheHGetAll(key) {
  if (!isRedisReady()) return null;
  try {
    const raw = await redis.hgetall(key);
    if (!raw || !Object.keys(raw).length) return null;
    return raw;
  } catch (err) {
    console.warn('[RedisCache] cacheHGetAll error:', key, err.message);
    return null;
  }
}

async function cacheHDel(key, ...fields) {
  if (!isRedisReady()) return;
  try {
    if (fields.length) await redis.hdel(key, ...fields);
  } catch {
    // Silently fail
  }
}

// ── Set operations ──

async function cacheSAdd(key, ...members) {
  if (!isRedisReady()) return;
  try {
    if (members.length) await redis.sadd(key, ...members);
  } catch {
    // Silently fail
  }
}

async function cacheSMembers(key) {
  if (!isRedisReady()) return [];
  try {
    return await redis.smembers(key);
  } catch {
    return [];
  }
}

async function cacheSRem(key, ...members) {
  if (!isRedisReady()) return;
  try {
    if (members.length) await redis.srem(key, ...members);
  } catch {
    // Silently fail
  }
}

// ── TTL helper ──

async function cacheExpire(key, ttlSeconds) {
  if (!isRedisReady()) return;
  try {
    if (ttlSeconds > 0) await redis.expire(key, Math.ceil(ttlSeconds));
  } catch {
    // Silently fail
  }
}

module.exports = {
  cacheGet, cacheSet, cacheSetNX, cacheDel,
  cacheHSet, cacheHMSet, cacheHGet, cacheHGetAll, cacheHDel,
  cacheSAdd, cacheSMembers, cacheSRem,
  cacheExpire
};
