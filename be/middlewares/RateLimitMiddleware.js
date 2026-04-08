const getClientIp = (req) => {
  // Use req.ip as primary source (respects Express trust proxy setting)
  // Avoids trusting x-real-ip/x-forwarded-for which clients can spoof
  if (req.ip) return String(req.ip).trim();

  return String(req.connection?.remoteAddress || '').trim();
};

const MAX_KEYS = 10000;

const createRateLimiter = ({ windowMs, max, message }) => {
  const hits = new Map();

  const cleanup = (now) => {
    for (const [key, timestamps] of hits.entries()) {
      const filtered = timestamps.filter((t) => now - t < windowMs);
      if (filtered.length === 0) {
        hits.delete(key);
      } else if (filtered.length !== timestamps.length) {
        hits.set(key, filtered);
      }
    }
    // Evict oldest entries if Map exceeds MAX_KEYS
    if (hits.size > MAX_KEYS) {
      const excess = hits.size - MAX_KEYS;
      const iter = hits.keys();
      for (let i = 0; i < excess; i++) {
        hits.delete(iter.next().value);
      }
    }
  };

  const cleanupInterval = setInterval(() => cleanup(Date.now()), 60_000);
  if (cleanupInterval.unref) cleanupInterval.unref();

  return (req, res, next) => {
    const now = Date.now();
    const key = getClientIp(req) || 'unknown';

    const timestamps = hits.get(key) || [];
    const recent = timestamps.filter((t) => now - t < windowMs);
    recent.push(now);
    hits.set(key, recent);

    if (recent.length > max) {
      return res.status(429).json({ message });
    }

    next();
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

module.exports = {
  createRateLimiter,
  loginRateLimiter,
  registerRateLimiter
};
