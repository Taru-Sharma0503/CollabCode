const bcrypt = require('bcryptjs');
const User = require('../../models/User');
const Session = require('../../models/Session');
const { AppError } = require('../../middleware/errorHandler');
const { ERROR_CODES } = require('../../../../shared/contracts/constants');
const { BCRYPT_COST, assertPasswordFitsBcrypt } = require('../../utils/password');
const { disconnectUserSockets } = require('../../socket/sessionSockets');

class UsersService {
  async updateProfile(userId, { name, avatarUrl }) {
    const user = await User.findById(userId);
    if (!user) {
      throw new AppError('User not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length < 2) {
        throw new AppError('Name must be at least 2 characters long.', 422, ERROR_CODES.VALIDATION_ERROR);
      }
      user.name = name.trim();
    }

    if (avatarUrl !== undefined) {
      if (avatarUrl === null || avatarUrl === '') {
        user.avatarUrl = null;
      } else {
        // Only allow plain http(s) URLs: the avatar is embedded in JWTs and rendered
        // in other users' browsers, so reject javascript:/data: URIs and huge values.
        let parsed = null;
        try {
          parsed = typeof avatarUrl === 'string' && avatarUrl.length <= 2048 ? new URL(avatarUrl) : null;
        } catch (err) {
          parsed = null;
        }
        if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) {
          throw new AppError('Avatar URL must be a valid http(s) URL (max 2048 characters).', 422, ERROR_CODES.VALIDATION_ERROR);
        }
        user.avatarUrl = parsed.toString();
      }
    }

    await user.save();
    return user.toSafeObject();
  }

  /**
   * Changes the password and signs out every other session, so anyone holding a stolen
   * refresh token or socket loses access. The session making the change stays signed in.
   */
  async updatePassword(userId, { currentPassword, newPassword, confirmPassword }, currentSessionId = null) {
    if (!currentPassword || !newPassword || typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      throw new AppError('Current password and new password are required.', 422, ERROR_CODES.VALIDATION_ERROR);
    }
    if (newPassword.length < 8) {
      throw new AppError('New password must be at least 8 characters long.', 422, ERROR_CODES.VALIDATION_ERROR);
    }
    if (newPassword !== confirmPassword) {
      throw new AppError('Passwords do not match.', 422, ERROR_CODES.VALIDATION_ERROR, [
        { field: 'confirmPassword', message: 'Passwords must match.' }
      ]);
    }
    assertPasswordFitsBcrypt(newPassword, 'newPassword');

    const user = await User.findById(userId);
    if (!user) {
      throw new AppError('User not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isMatch) {
      throw new AppError('Current password is incorrect.', 400, ERROR_CODES.VALIDATION_ERROR);
    }

    user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
    await user.save();

    const otherSessions = { userId: user._id, isRevoked: false };
    if (currentSessionId) otherSessions._id = { $ne: currentSessionId };
    await Session.updateMany(otherSessions, { isRevoked: true });
    await disconnectUserSockets(user._id, currentSessionId ? { except: currentSessionId } : {});

    return {
      message: 'Password updated successfully.'
    };
  }

  async getSessions(userId) {
    const sessions = await Session.find({
      userId,
      isRevoked: false,
      expiresAt: { $gt: new Date() }
    }).sort({ lastActiveAt: -1 });

    return sessions.map((s) => ({
      id: s.id,
      deviceInfo: s.deviceInfo,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt,
      lastActiveAt: s.lastActiveAt
    }));
  }

  async revokeSession(userId, sessionId) {
    const session = await Session.findOne({ _id: sessionId, userId });
    if (!session) {
      throw new AppError('Session not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    session.isRevoked = true;
    await session.save();
    await disconnectUserSockets(userId, { only: session.id });
    return true;
  }
}

module.exports = new UsersService();
