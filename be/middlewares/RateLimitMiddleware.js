const getClientIp = (req) => {
  const xRealIp = req.headers['x-real-ip'];
  if (xRealIp) return String(xRealIp).trim();

  if (req.ip) return String(req.ip).trim();

  const xff = req.headers['x-forwarded-for'];
  if (xff) return String(xff).split(',')[0].trim();

  return String(req.connection?.remoteAddress || '').trim();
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
