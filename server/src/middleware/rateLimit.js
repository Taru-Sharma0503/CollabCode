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

const ONE_HOUR = 60 * 60 * 1000;

function emailKey(req) {
  return typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
}

/**
 * Per-account lockout: 10 failed logins for one email in 15 minutes, from any number of
 * addresses. Stops password spraying spread across many IPs, which the per-IP limit misses.
 */
const loginAccountLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `account:${emailKey(req)}`,
  handler: rejectWith('This account is temporarily locked after too many failed sign-in attempts. Try again in 15 minutes.')
});

/**
 * Sign-up has to say when an email is already registered, so it is capped tightly per
 * address (10 attempts an hour) to keep that from being used to test lists of emails.
 */
const registerLimiter = rateLimit({
  windowMs: ONE_HOUR,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: rejectWith('Too many sign-up attempts from this address. Please try again later.')
});

/** At most 5 reset emails per address per hour, so nobody can flood someone's inbox. */
const forgotPasswordEmailLimiter = rateLimit({
  windowMs: ONE_HOUR,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `forgot:${emailKey(req)}`,
  handler: rejectWith('Too many reset requests for this email. Please try again later.')
});

/**
 * Changing the password checks the current one: 5 wrong guesses per user per 15 minutes,
 * so a stolen access token can't be used to brute-force the real password. Mount after
 * `authenticate`.
 */
const passwordChangeLimiter = rateLimit({
  windowMs: FIFTEEN_MINUTES,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `password-change:${req.user?.id || ipKeyGenerator(req.ip)}`,
  handler: rejectWith('Too many incorrect password attempts. Please wait 15 minutes and try again.')
});

module.exports = {
  loginLimiter,
  loginAccountLimiter,
  authIpLimiter,
  registerLimiter,
  forgotPasswordEmailLimiter,
  passwordChangeLimiter
};
