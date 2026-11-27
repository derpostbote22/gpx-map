'use strict';

const crypto = require('crypto');
const { getUsers } = require('./users');

function getSecret() {
  return process.env.SESSION_SECRET || 'dev-insecure-secret-change-me';
}

/** Constant-time string comparison that tolerates differing lengths. */
function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Returns the public user object on success, or null on failure. */
function verifyLogin(username, password) {
  const users = getUsers();
  const user = users.find(
    (u) => String(u.username).toLowerCase() === String(username || '').toLowerCase()
  );
  if (!user) return null;
  if (!safeEqual(user.password, password || '')) return null;
  return { username: user.username, name: user.name };
}

/** Creates a signed, expiring session token (HMAC-SHA256, no dependencies). */
function signToken(payload, ttlSeconds = 60 * 60 * 24 * 30) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

/** Verifies a token's signature and expiry. Returns the payload or null. */
function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', getSecret()).update(body).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Reads the `Authorization: Bearer <token>` header and verifies it. */
function requireUser(req) {
  const header = req.headers && (req.headers.authorization || req.headers.Authorization);
  if (!header || !header.startsWith('Bearer ')) return null;
  return verifyToken(header.slice(7));
}

module.exports = { verifyLogin, signToken, verifyToken, requireUser };
