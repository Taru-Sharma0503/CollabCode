const mongoose = require('mongoose');
const { normalizeIdPlugin } = require('../utils/normalizeId');

const sessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    refreshTokenHash: {
      type: String,
      required: true,
      index: true
    },
    // The token this session held before its last rotation. Seeing it again later means
    // a copy of the refresh token was used by someone else: treated as theft.
    previousRefreshTokenHash: {
      type: String,
      default: null,
      index: true
    },
    rotatedAt: {
      type: Date,
      default: null
    },
    deviceInfo: {
      type: String,
      default: 'Unknown device / browser'
    },
    ipAddress: {
      type: String,
      default: ''
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true
    },
    isRevoked: {
      type: Boolean,
      default: false
    },
    lastActiveAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true
  }
);

sessionSchema.plugin(normalizeIdPlugin);

const Session = mongoose.model('Session', sessionSchema);
module.exports = Session;
