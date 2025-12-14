const getClientIp = (req) => {
  return String(req.ip || req.headers['x-forwarded-for'] || req.connection?.remoteAddress || '')
    .split(',')[0]
    .trim();
};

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
  };

  return (req, res, next) => {
    const now = Date.now();
    const key = getClientIp(req) || 'unknown';

    const timestamps = hits.get(key) || [];
    const recent = timestamps.filter((t) => now - t < windowMs);
    recent.push(now);
    hits.set(key, recent);

    if (Math.random() < 0.01) {
      cleanup(now);
    }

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
