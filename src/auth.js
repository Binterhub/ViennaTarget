'use strict';

const crypto = require('crypto');
const { config } = require('./config');

const COOKIE_NAME = 'neotarget_session';
const MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours
/** Reject absurd login payloads (DoS / log blow-ups). */
const MAX_PASSWORD_CHARS = 256;

function timingSafeEqualString(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) {
    // Keep a constant-time compare in the failure path (length still differs).
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function signPayload(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(body)
    .digest('base64url');
  if (!timingSafeEqualString(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload || typeof payload.exp !== 'number') return null;
    if (Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function isAuthenticated(req) {
  const cookies = parseCookies(req.headers.cookie);
  return Boolean(verifyToken(cookies[COOKIE_NAME]));
}

/**
 * Prefer Secure cookies on HTTPS (incl. cloudflared) without breaking plain
 * http://localhost tunnel-free testing.
 *
 * Order: COOKIE_SECURE=0|1 override → production → req.secure / X-Forwarded-Proto.
 */
function shouldSetSecureCookie(req) {
  const override = String(process.env.COOKIE_SECURE || '')
    .trim()
    .toLowerCase();
  if (override === '0' || override === 'false' || override === 'off') return false;
  if (override === '1' || override === 'true' || override === 'on') return true;
  if (config.nodeEnv === 'production') return true;
  if (req && req.secure) return true;
  const proto = String(
    (req && req.headers && (req.headers['x-forwarded-proto'] || req.headers['X-Forwarded-Proto'])) ||
      ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https';
}

function buildSessionCookieHeader(token, { clear = false, req = null } = {}) {
  const secure = shouldSetSecureCookie(req) ? '; Secure' : '';
  const maxAge = clear ? 0 : Math.floor(MAX_AGE_MS / 1000);
  const value = clear ? '' : encodeURIComponent(token);
  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function createSessionCookie(req) {
  const token = signPayload({
    v: 1,
    exp: Date.now() + MAX_AGE_MS,
  });
  return buildSessionCookieHeader(token, { req });
}

function clearSessionCookie(req) {
  return buildSessionCookieHeader('', { clear: true, req });
}

function verifyPassword(password) {
  if (!config.appPassword) return false;
  if (typeof password !== 'string') return false;
  if (!password || password.length > MAX_PASSWORD_CHARS) return false;
  return timingSafeEqualString(password, config.appPassword);
}

function requireAuth(req, res, next) {
  if (isAuthenticated(req)) return next();
  if (req.path.startsWith('/api/')) {
    return res.status(401).json({
      success: false,
      error: 'Nicht angemeldet. Bitte zuerst einloggen.',
    });
  }
  return res.redirect('/login');
}

module.exports = {
  COOKIE_NAME,
  MAX_PASSWORD_CHARS,
  isAuthenticated,
  createSessionCookie,
  clearSessionCookie,
  shouldSetSecureCookie,
  verifyPassword,
  requireAuth,
};
