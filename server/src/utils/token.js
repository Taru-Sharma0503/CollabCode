const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const env = require('../config/env');

// Pinned so a token signed with any other algorithm is rejected, whatever its header claims.
const JWT_ALGORITHM = 'HS256';

/**
 * Access tokens are readable by anyone who holds them, so they carry no email address.
 * `sid` binds the token to its refresh session, so sockets can be closed when that
 * session is signed out.
 */
function generateAccessToken(user, sessionId) {
  return jwt.sign(
    {
      id: user.id || user._id.toString(),
      sid: sessionId ? String(sessionId) : undefined,
      name: user.name,
      avatarUrl: user.avatarUrl || null
    },
    env.JWT_ACCESS_SECRET,
    {
      algorithm: JWT_ALGORITHM,
      expiresIn: env.JWT_ACCESS_TTL
    }
  );
}

function verifyAccessToken(token) {
  try {
    return jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: [JWT_ALGORITHM] });
  } catch (err) {
    return null;
  }
}

function generateRefreshToken() {
  return crypto.randomBytes(40).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function getRefreshTokenCookieOptions() {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
  };
}

module.exports = {
  generateAccessToken,
  verifyAccessToken,
  generateRefreshToken,
  hashToken,
  getRefreshTokenCookieOptions
};
