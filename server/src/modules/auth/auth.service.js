const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const User = require('../../models/User');
const Session = require('../../models/Session');
const env = require('../../config/env');
const { generateAccessToken, generateRefreshToken, hashToken } = require('../../utils/token');
const { AppError } = require('../../middleware/errorHandler');
const { ERROR_CODES } = require('../../../../shared/contracts/constants');
const { validateRegistration, validateLogin } = require('../../../../shared/contracts/apiSchemas');
const { BCRYPT_COST, assertPasswordFitsBcrypt, DUMMY_HASH } = require('../../utils/password');
const { disconnectUserSockets } = require('../../socket/sessionSockets');

class AuthService {
  constructor() {
    // A rotated refresh token presented again within this window is treated as a race
    // between two tabs (refused, session kept). Later than that, it is treated as theft.
    this.reuseGraceMs = 30 * 1000;
  }

  /** Creates a refresh session and the matching pair of tokens. */
  async startSession(user, { deviceInfo, ipAddress }) {
    const refreshToken = generateRefreshToken();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + env.REFRESH_TOKEN_TTL_DAYS);

    const session = await Session.create({
      userId: user._id,
      refreshTokenHash: hashToken(refreshToken),
      deviceInfo,
      ipAddress,
      expiresAt
    });

    return { accessToken: generateAccessToken(user, session.id), refreshToken };
  }

  async register({ name, email, password, confirmPassword, deviceInfo = 'Web Browser', ipAddress = '' }) {
    const validationErrors = validateRegistration({ name, email, password, confirmPassword });
    if (typeof email !== 'string' || typeof password !== 'string') {
      validationErrors.push({ field: 'email', message: 'Email and password must be strings.' });
    }
    if (validationErrors.length > 0) {
      throw new AppError(validationErrors[0].message, 422, ERROR_CODES.VALIDATION_ERROR, validationErrors);
    }
    assertPasswordFitsBcrypt(password);

    // Sign-up logs the new user straight in, so it has to say when an email is taken.
    // Without an email-verification step that can't be hidden; the strict per-IP
    // sign-up limit (middleware/rateLimit.js) is what slows down enumeration.
    const normalizedEmail = email.toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      throw new AppError('An account with this email already exists.', 409, ERROR_CODES.CONFLICT);
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash
    });

    const tokens = await this.startSession(user, { deviceInfo, ipAddress });
    return { user: user.toSafeObject(), ...tokens };
  }

  async login({ email, password, deviceInfo = 'Web Browser', ipAddress = '' }) {
    const validationErrors = validateLogin({ email, password });
    if (validationErrors.length > 0 || typeof email !== 'string' || typeof password !== 'string') {
      throw new AppError('Email and password are required.', 422, ERROR_CODES.VALIDATION_ERROR, validationErrors);
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    // Always run one bcrypt comparison, so unknown emails take as long as real ones.
    const isMatch = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !isMatch) {
      throw new AppError('Invalid email or password.', 401, ERROR_CODES.UNAUTHENTICATED);
    }

    const tokens = await this.startSession(user, { deviceInfo, ipAddress });
    return { user: user.toSafeObject(), ...tokens };
  }

  async refresh(rawRefreshToken, deviceInfo = 'Web Browser', ipAddress = '') {
    if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
      throw new AppError('Refresh token required.', 401, ERROR_CODES.UNAUTHENTICATED);
    }

    const hashed = hashToken(rawRefreshToken);
    const session = await Session.findOne({ refreshTokenHash: hashed });

    if (!session) {
      await this.detectRefreshTokenReuse(hashed);
      throw new AppError('Invalid or expired refresh session.', 401, ERROR_CODES.UNAUTHENTICATED);
    }

    if (session.isRevoked || session.expiresAt < new Date()) {
      // A signed-out session stays signed out. Replayed (rotated) tokens are caught by
      // detectRefreshTokenReuse; revoking everything here would let an old device, or an
      // attacker holding a revoked token, sign the user out of the sessions they kept.
      await disconnectUserSockets(session.userId, { only: session.id });
      throw new AppError('Session expired or revoked.', 401, ERROR_CODES.UNAUTHENTICATED);
    }

    const user = await User.findById(session.userId);
    if (!user) {
      throw new AppError('User not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    // Rotate the refresh token, remembering the old one to detect it being replayed
    const newRefreshToken = generateRefreshToken();
    session.previousRefreshTokenHash = session.refreshTokenHash;
    session.rotatedAt = new Date();
    session.refreshTokenHash = hashToken(newRefreshToken);
    session.lastActiveAt = new Date();
    session.deviceInfo = deviceInfo || session.deviceInfo;
    session.ipAddress = ipAddress || session.ipAddress;
    await session.save();

    return {
      accessToken: generateAccessToken(user, session.id),
      refreshToken: newRefreshToken
    };
  }

  /**
   * An unknown refresh token may be one this session already rotated away. Two tabs
   * refreshing at the same moment explains that for a few seconds; after that, the only
   * explanation is that a copy of the token is in someone else's hands. Revoke the session
   * so neither copy works and close its sockets.
   */
  async detectRefreshTokenReuse(hashed) {
    const session = await Session.findOne({ previousRefreshTokenHash: hashed, isRevoked: false });
    if (!session) return;
    if (session.rotatedAt && Date.now() - session.rotatedAt.getTime() <= this.reuseGraceMs) return;

    session.isRevoked = true;
    await session.save();
    await disconnectUserSockets(session.userId, { only: session.id });
    console.warn(`[AuthService] Refresh token reuse detected; revoked session ${session.id}.`);
  }

  async logout(rawRefreshToken) {
    if (rawRefreshToken && typeof rawRefreshToken === 'string') {
      const hashed = hashToken(rawRefreshToken);
      const session = await Session.findOneAndUpdate({ refreshTokenHash: hashed }, { isRevoked: true });
      if (session) await disconnectUserSockets(session.userId, { only: session.id });
    }
    return true;
  }

  async getCurrentUser(userId) {
    const user = await User.findById(userId);
    if (!user) {
      throw new AppError('User not found.', 404, ERROR_CODES.NOT_FOUND);
    }
    return user.toSafeObject();
  }

  async forgotPassword(email) {
    // Same response whatever was sent; a non-string just matches no account.
    const normalizedEmail = typeof email === 'string' ? email.toLowerCase().trim() : '';
    const user = await User.findOne({ email: normalizedEmail });

    if (user) {
      const resetToken = crypto.randomBytes(32).toString('hex');
      const resetTokenHash = hashToken(resetToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      user.resetPasswordTokenHash = resetTokenHash;
      user.resetPasswordExpiresAt = expiresAt;
      await user.save();

      // No email service is wired up yet, so in development the reset link is printed to the
      // console. The token is a password-equivalent secret: never write it to production logs.
      // The token goes in the URL fragment (#...), which browsers never send to servers,
      // so it stays out of web server and proxy logs and Referer headers.
      // TODO: send this link by email instead.
      const resetLink = `${env.PASSWORD_RESET_BASE_URL}#${resetToken}`;
      if (env.NODE_ENV === 'development') {
        console.log(`[AuthService] Password reset link (development only): ${resetLink}`);
      } else if (env.NODE_ENV !== 'test') {
        console.warn('[AuthService] Password reset requested, but no email service is configured to deliver it.');
      }
    }

    return {
      message: 'If the account exists, reset instructions will be sent.'
    };
  }

  async resetPassword({ token, password, confirmPassword }) {
    if (!token || typeof token !== 'string') {
      throw new AppError('Password reset token is required.', 400, ERROR_CODES.VALIDATION_ERROR);
    }
    if (!password || typeof password !== 'string' || password.length < 8) {
      throw new AppError('Password must be at least 8 characters long.', 422, ERROR_CODES.VALIDATION_ERROR, [
        { field: 'password', message: 'Password must be at least 8 characters long.' }
      ]);
    }
    if (password !== confirmPassword) {
      throw new AppError('Passwords do not match.', 422, ERROR_CODES.VALIDATION_ERROR, [
        { field: 'confirmPassword', message: 'Passwords must match.' }
      ]);
    }
    assertPasswordFitsBcrypt(password);

    const hashedToken = hashToken(token);
    const user = await User.findOne({
      resetPasswordTokenHash: hashedToken,
      resetPasswordExpiresAt: { $gt: new Date() }
    });

    if (!user) {
      throw new AppError('Password reset token is invalid or has expired.', 400, ERROR_CODES.VALIDATION_ERROR);
    }

    user.passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    user.resetPasswordTokenHash = null;
    user.resetPasswordExpiresAt = null;
    await user.save();

    // Sign the account out everywhere, including open sockets
    await Session.updateMany({ userId: user._id }, { isRevoked: true });
    await disconnectUserSockets(user._id);

    return {
      message: 'Password updated successfully.'
    };
  }
}

module.exports = new AuthService();
