const mongoose = require('mongoose');
const { normalizeIdPlugin } = require('../utils/normalizeId');

const workspaceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    description: {
      type: String,
      default: '',
      trim: true
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    // Concurrency token: bumped whenever the workspace's files are replaced (e.g. a restore)
    version: {
      type: Number,
      default: 1
    },
    // Last revision number handed out, so snapshots are numbered v1, v2, v3...
    revisionCount: {
      type: Number
    }
  },
  {
    timestamps: true
  }
);

workspaceSchema.plugin(normalizeIdPlugin);

const Workspace = mongoose.model('Workspace', workspaceSchema);
module.exports = Workspace;
