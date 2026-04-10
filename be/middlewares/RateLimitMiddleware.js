const { RateLimiterRedis, RateLimiterMemory } = require('rate-limiter-flexible');
const { redis, isRedisReady } = require('../configs/Redis');

const getClientIp = (req) => {
  if (req.ip) return String(req.ip).trim();
  return String(req.connection?.remoteAddress || '').trim();
};

// In-memory fallback map: one per limiter config (used when Redis is unavailable)
const memoryFallbacks = new Map();

const createRateLimiter = ({ windowMs, max, message, keyByUser = false }) => {
  const durationSec = Math.ceil(windowMs / 1000);
  const configKey = `${durationSec}:${max}:${keyByUser ? 'u' : 'ip'}`;

  const redisLimiter = new RateLimiterRedis({
    storeClient: redis,
    keyPrefix: 'rl',
    points: max,
    duration: durationSec,
    blockDuration: 0
  });

  if (!memoryFallbacks.has(configKey)) {
    memoryFallbacks.set(configKey, new RateLimiterMemory({
      points: max,
      duration: durationSec
    }));
  }

  return async (req, res, next) => {
    const key = (keyByUser && req.user?.id) ? String(req.user.id) : (getClientIp(req) || 'unknown');
    const limiter = isRedisReady() ? redisLimiter : memoryFallbacks.get(configKey);

    try {
      await limiter.consume(key);
      next();
    } catch (rlRes) {
      const retryAfter = rlRes?.msBeforeNext ? Math.ceil(rlRes.msBeforeNext / 1000) : durationSec;
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({ message });
    }
  };
};

const loginRateLimiter = createRateLimiter({
  windowMs: Number(process.env.LOGIN_RATE_WINDOW_MS || 15 * 60 * 1000),
  max: Number(process.env.LOGIN_RATE_MAX || 20),
  message: 'Terlalu banyak percobaan login. Silakan coba lagi nanti.'
});

const registerRateLimiter = createRateLimiter({
  windowMs: Number(process.env.REGISTER_RATE_WINDOW_MS || 60 * 60 * 1000),
  max: Number(process.env.REGISTER_RATE_MAX || 10),
  message: 'Terlalu banyak percobaan registrasi. Silakan coba lagi nanti.'
});

const ujianTesRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 5,
  message: 'Terlalu banyak permintaan memulai ujian. Silakan coba lagi nanti.',
  keyByUser: true
});

const saveJawabanRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Terlalu banyak permintaan menyimpan jawaban. Silakan coba lagi nanti.',
  keyByUser: true
});

const apiGeneralRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 100,
  message: 'Terlalu banyak permintaan. Silakan coba lagi nanti.'
});

module.exports = {
  createRateLimiter,
  loginRateLimiter,
  registerRateLimiter,
  ujianTesRateLimiter,
  saveJawabanRateLimiter,
  apiGeneralRateLimiter
};
