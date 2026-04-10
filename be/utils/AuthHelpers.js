const dotenv = require('dotenv');
dotenv.config();

const getLoginTimeoutMinutes = () => {
  const timeout = Number(process.env.LOGIN_TIMEOUT || 24 * 60);
  return Number.isFinite(timeout) && timeout > 0 ? timeout : 24 * 60;
};

const getCookieOptions = (req) => {
  const timeoutMinutes = getLoginTimeoutMinutes();
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const isHttps = Boolean(req.secure || forwardedProto === 'https');
  const secure = String(process.env.COOKIE_SECURE || '') === 'true' ? true : ((process.env.APP_ENV || '').toLowerCase() === 'production' && isHttps);
  const sameSite = String(process.env.COOKIE_SAMESITE || 'lax');
  return {
    maxAge: timeoutMinutes * 60 * 1000,
    httpOnly: true,
    secure,
    sameSite,
    path: '/'
  };
};

const clearAuthCookie = (res, req) => {
  const opts = { path: '/', httpOnly: true, sameSite: 'lax' };
  if (req) {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    const isHttps = Boolean(req.secure || forwardedProto === 'https');
    const secure = String(process.env.COOKIE_SECURE || '') === 'true' ? true : ((process.env.APP_ENV || '').toLowerCase() === 'production' && isHttps);
    if (secure) opts.secure = true;
  }
  res.clearCookie('_token', opts);
};

module.exports = { getLoginTimeoutMinutes, getCookieOptions, clearAuthCookie };
