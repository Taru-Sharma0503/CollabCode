const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { AppError } = require('./errorHandler');
const { ERROR_CODES } = require('../../../shared/contracts/constants');

const FIFTEEN_MINUTES = 15 * 60 * 1000;

function rejectWith(message) {
  return (req, res, next, options) => {
    const retryAfterSecs = Math.ceil(options.windowMs / 1000);
    res.set('Retry-After', String(retryAfterSecs));
    next(new AppError(message, 429, ERROR_CODES.RATE_LIMIT_EXCEEDED));
  };
}

/**
 * Brute-force protection for login: 5 failed attempts per email per IP in 15 minutes.
 * Successful logins don't count, so a user who gets their password right isn't punished.
 */
const loginLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return `${ipKeyGenerator(req.ip)}:${email}`;
  },
  handler: rejectWith('Too many failed login attempts. Please wait 15 minutes and try again.')
});

/** Coarse per-IP limit for unauthenticated auth endpoints (login, register, password reset). */
const authIpLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES,
  limit: 100,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: rejectWith('Too many requests from this address. Please try again later.')
});

module.exports = { loginLimiter, authIpLimiter };
