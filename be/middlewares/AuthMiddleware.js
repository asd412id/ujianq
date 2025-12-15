const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const User = require('../models/UserModel.js');
const Peserta = require('../models/PesertaModel.js');
const Sekolah = require('../models/SekolahModel.js');

dotenv.config();

const getLoginTimeoutMinutes = () => {
  const timeout = Number(process.env.LOGIN_TIMEOUT || 24 * 60);
  return Number.isFinite(timeout) && timeout > 0 ? timeout : 24 * 60;
};

const getCookieOptions = (req) => {
  const timeoutMinutes = getLoginTimeoutMinutes();
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const isHttps = Boolean(req.secure || forwardedProto === 'https');
  const secure = String(process.env.COOKIE_SECURE || '') === 'true' ? true : (process.env.APP_ENV === 'production' && isHttps);
  const sameSite = String(process.env.COOKIE_SAMESITE || 'lax');
  return {
    maxAge: timeoutMinutes * 60 * 1000,
    httpOnly: true,
    secure,
    sameSite,
    path: '/'
  };
};

const clearAuthCookie = (res) => {
  res.clearCookie('_token', { path: '/' });
};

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
    if (req.method === 'GET' && (url === '/check' || url.endsWith('/check'))) {
      return res.status(200).json(null);
    }
    return accessDenied('Token tidak ada', res);
  } else {
    try {
      const decode = jwt.verify(token, process.env.JWT_SECRET);

      if (!decode) {
        return accessDenied('Anda tidak memiliki akses', res);
      }

      const user = decode._type === 'admin' ? await User.scope('hidePassword').findByPk(decode._id, { include: { model: Sekolah, attributes: ['id', 'name', 'opt'] } }) : await Peserta.scope('hidePassword').findByPk(decode._id, { include: { model: Sekolah, attributes: ['id', 'name', 'opt'] } });
      if (!user) {
        if (req.cookies._token) {
          clearAuthCookie(res);
        }
        return accessDenied('Anda tidak memiliki akses', res);
      }

      if (decode._type === 'peserta') {
        if (decode._token !== user.token) {
          if (req.cookies._token) {
            clearAuthCookie(res);
          }
          return accessDenied('Anda sudah login di tempat lain', res);
        }
      }

      res.cookie('_token', token, getCookieOptions(req));

      if (decode._type === 'admin' && user?.role === 'SUPERADMIN') {
        const url = String(req.originalUrl || '');
        const isSuperadminNamespace = url.startsWith('/api/v1/superadmin');
        const allowNoSekolah =
          isSuperadminNamespace ||
          url.startsWith('/api/v1/users') ||
          url.startsWith('/api/v1/check') ||
          url.startsWith('/api/v1/account') ||
          url.startsWith('/api/v1/logout') ||
          url.startsWith('/api/v1/login') ||
          url.startsWith('/api/v1/register');

        const rawSekolahId = req.headers['x-sekolah-id'];
        const sekolahId = rawSekolahId == null ? null : String(rawSekolahId).trim();
        if (!allowNoSekolah) {
          if (!sekolahId) {
            return res.status(406).json({ message: 'Pilih sekolah terlebih dahulu' });
          }
        }

        if (sekolahId) {
          const sekolah = await Sekolah.findByPk(sekolahId, { attributes: ['id', 'name', 'opt'] });
          if (!sekolah) {
            return res.status(406).json({ message: 'Sekolah tidak valid' });
          }
          user.sekolahId = sekolah.id;
          user.sekolah = sekolah;
        }
      }

      req.user = user;
    } catch (error) {
      if (req.cookies._token) {
        clearAuthCookie(res);
      }
      const url = String(req.originalUrl || '');
      if (req.method === 'GET' && (url === '/check' || url.endsWith('/check'))) {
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