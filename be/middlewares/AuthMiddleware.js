const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const User = require('../models/UserModel.js');
const Peserta = require('../models/PesertaModel.js');
const Sekolah = require('../models/SekolahModel.js');
const { getCookieOptions, clearAuthCookie } = require('../utils/AuthHelpers');
const { cacheGet, cacheSet, cacheDel } = require('../utils/RedisCache');

dotenv.config();

const AUTH_CACHE_TTL = 60; // seconds

const extractToken = (req) => {
  const authHeader = req.header('Authorization');
  const raw = authHeader || req.cookies._token;
  if (!raw) return null;
  const value = String(raw).trim();
  if (value.toLowerCase().startsWith('bearer ')) {
    return value.slice(7).trim();
  }
  return value;
};

const auth = async (req, res, next) => {
  const token = extractToken(req);
  if (!token) {
    const url = String(req.originalUrl || '');
    if (req.method === 'GET' && url === '/api/v1/check') {
      return res.status(200).json(null);
    }
    return accessDenied('Token tidak ada', res);
  } else {
    try {
      const secret = process.env.JWT_SECRET;
      if (!secret) {
        return accessDenied('Server misconfigured', res);
      }
      const decode = jwt.verify(token, secret, { algorithms: ['HS256'] });

      if (!decode) {
        return accessDenied('Anda tidak memiliki akses', res);
      }

      // Check JWT blocklist (invalidated tokens from logout)
      if (decode._type === 'admin') {
        const blocked = await cacheGet(`jwt:blocklist:${token}`);
        if (blocked) {
          if (req.cookies._token) {
            clearAuthCookie(res, req);
          }
          return accessDenied('Token telah logout', res);
        }
      }

      // Preserve raw token for logout blocklist
      req._authToken = token;

      const Model = decode._type === 'admin' ? User : Peserta;
      const cacheKey = `auth:${decode._type}:${decode._id}`;

      const user = await (async () => {
        const cached = await cacheGet(cacheKey);
        if (cached) {
          // Reconstruct a proper Sequelize instance from cached plain object
          // so downstream code can safely use .get(), .update(), etc.
          const instance = Model.build(cached, { isNewRecord: false, raw: true });
          instance._fromCache = true;
          return instance;
        }

        const dbUser = await Model.scope('hidePassword').findByPk(decode._id, { include: { model: Sekolah, attributes: ['id', 'name', 'opt'] } });
        if (dbUser) {
          const plain = dbUser.get({ plain: true });
          await cacheSet(cacheKey, plain, AUTH_CACHE_TTL);
          return dbUser;
        }
        return null;
      })();
      if (!user) {
        if (req.cookies._token) {
          clearAuthCookie(res, req);
        }
        return accessDenied('Anda tidak memiliki akses', res);
      }

      if (decode._type === 'peserta') {
        user.dataValues.isPeserta = true;
        // Verify peserta token: prefer short-TTL Redis cache, fall back to DB
        const cachedToken = await cacheGet(`auth:peserta:token:${decode._id}`);
        let freshToken = cachedToken;
        if (freshToken == null) {
          const row = await Peserta.findByPk(decode._id, { attributes: ['token'], raw: true });
          freshToken = row?.token ?? null;
          // Populate cache for subsequent requests
          if (freshToken != null) {
            await cacheSet(`auth:peserta:token:${decode._id}`, freshToken, AUTH_CACHE_TTL);
          }
        }
        if (decode._token !== freshToken) {
          if (req.cookies._token) {
            clearAuthCookie(res, req);
          }
          return accessDenied('Anda sudah login di tempat lain', res);
        }
      }

      // Cookie is set only during login flow (see UserService), not here

      if (decode._type === 'admin' && user?.role === 'SUPERADMIN') {
        const url = (() => { try { return new URL(String(req.originalUrl || ''), 'http://localhost').pathname; } catch { return String(req.originalUrl || ''); } })();
        const isSuperadminNamespace = url.startsWith('/api/v1/superadmin');
        const allowNoSekolah =
          isSuperadminNamespace ||
          url === '/api/v1/users' || url.startsWith('/api/v1/users/') ||
          url === '/api/v1/check' ||
          url === '/api/v1/account' || url.startsWith('/api/v1/account/') ||
          url === '/api/v1/logout' ||
          url === '/api/v1/login' ||
          url === '/api/v1/register';

        const rawSekolahId = req.headers['x-sekolah-id'];
        const sekolahId = rawSekolahId == null ? null : String(rawSekolahId).trim();
        const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (sekolahId && !UUID_RE.test(sekolahId)) {
          return res.status(406).json({ message: 'Format sekolah ID tidak valid' });
        }
        if (!allowNoSekolah) {
          if (!sekolahId) {
            return res.status(406).json({ message: 'Pilih sekolah terlebih dahulu' });
          }
        }

        if (sekolahId) {
          const sekolahCacheKey = `sekolah:lookup:${sekolahId}`;
          let sekolah;
          const cachedSekolah = await cacheGet(sekolahCacheKey);
          if (cachedSekolah) {
            sekolah = Sekolah.build(cachedSekolah, { isNewRecord: false, raw: true });
          } else {
            sekolah = await Sekolah.findByPk(sekolahId, { attributes: ['id', 'name', 'opt'] });
            if (sekolah) {
              await cacheSet(sekolahCacheKey, sekolah.get({ plain: true }), AUTH_CACHE_TTL);
            }
          }
          if (!sekolah) {
            return res.status(406).json({ message: 'Sekolah tidak valid' });
          }
          user.dataValues.sekolahId = sekolah.id;
          user.dataValues.sekolah = sekolah;
        }
      }

      req.user = user;
    } catch (error) {
      if (req.cookies._token) {
        clearAuthCookie(res, req);
      }
      const url = String(req.originalUrl || '');
      if (req.method === 'GET' && url === '/api/v1/check') {
        return res.status(200).json(null);
      }
      return accessDenied('Anda tidak memiliki akses', res);
    }
  }

  next();
}

module.exports = auth;

const accessDenied = (msg, res) => {
  return res.status(401).json({
    message: msg
  });
}