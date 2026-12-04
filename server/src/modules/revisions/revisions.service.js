const mongoose = require('mongoose');
const Revision = require('../../models/Revision');
const Workspace = require('../../models/Workspace');
const File = require('../../models/File');
const documentManager = require('../../collaboration/documentManager');
const documentPersistence = require('../../collaboration/documentPersistence');
const { AppError } = require('../../middleware/errorHandler');
const { ERROR_CODES, FILE_TYPES } = require('../../../../shared/contracts/constants');
const { SOCKET_EVENTS, ROOMS } = require('../../../../shared/contracts/socketEvents');

class RevisionsService {
  async listRevisions(workspaceId, { page = 1, limit = 20 }) {
    const take = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const skip = (pageNum - 1) * take;

    const total = await Revision.countDocuments({ workspaceId });
    const revisions = await Revision.find({ workspaceId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(take);

    const items = revisions.map((r) => ({
      id: r.id,
      workspaceId: r.workspaceId.toString(),
      createdBy: r.createdBy,
      message: r.message,
      version: r.version,
      fileCount: r.filesSnapshot?.length || 0,
      createdAt: r.createdAt
    }));

    return {
      items,
      pagination: {
        page: pageNum,
        limit: take,
        total,
        totalPages: Math.ceil(total / take)
      }
    };
  }

  async getRevision(workspaceId, revisionId) {
    const revision = await Revision.findOne({ _id: revisionId, workspaceId });
    if (!revision) {
      throw new AppError('Revision not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    return {
      id: revision.id,
      workspaceId: revision.workspaceId.toString(),
      createdBy: revision.createdBy,
      message: revision.message,
      version: revision.version,
      filesSnapshot: revision.filesSnapshot || [],
      createdAt: revision.createdAt
    };
  }

  async createRevision(workspaceId, user, { message }) {
    if (!message || typeof message !== 'string' || message.trim().length === 0) {
      throw new AppError('Revision message is required.', 422, ERROR_CODES.VALIDATION_ERROR);
    }

    const exists = await Workspace.exists({ _id: workspaceId });
    if (!exists) {
      throw new AppError('Workspace not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    // Flush any pending in-memory Yjs updates to ensure latest contents in File model
    await documentManager.flushAll(workspaceId);

    // Snapshot all current workspace files
    const currentFiles = await File.find({ workspaceId });
    const filesSnapshot = currentFiles.map((f) => ({
      fileId: f.id,
      parentId: f.parentId ? f.parentId.toString() : null,
      name: f.name,
      type: f.type,
      language: f.language,
      content: f.content || ''
    }));

    // Workspaces created before revisionCount existed: continue from their highest revision.
    const workspaceDoc = await Workspace.findById(workspaceId).select('revisionCount');
    if (workspaceDoc.revisionCount === undefined || workspaceDoc.revisionCount === null) {
      const latest = await Revision.findOne({ workspaceId }).sort({ version: -1 }).select('version');
      await Workspace.updateOne(
        { _id: workspaceId, revisionCount: { $exists: false } },
        { $set: { revisionCount: latest?.version || 0 } }
      );
    }

    // Atomic increment so concurrent snapshots never receive the same revision number.
    // Revision numbers are separate from workspace.version, so the first snapshot is v1
    // and restores don't leave gaps.
    const updatedWorkspace = await Workspace.findByIdAndUpdate(
      workspaceId,
      { $inc: { revisionCount: 1 } },
      { new: true }
    );
    const nextVersion = updatedWorkspace.revisionCount;

    const revision = await Revision.create({
      workspaceId,
      createdBy: {
        id: user.id,
        name: user.name
      },
      message: message.trim(),
      version: nextVersion,
      filesSnapshot
    });

    return {
      id: revision.id,
      workspaceId: revision.workspaceId.toString(),
      createdBy: revision.createdBy,
      message: revision.message,
      version: revision.version,
      createdAt: revision.createdAt
    };
  }

  async compareRevisions(workspaceId, { fromId, toId }) {
    const [revFrom, revTo] = await Promise.all([
      Revision.findOne({ _id: fromId, workspaceId }),
      Revision.findOne({ _id: toId, workspaceId })
    ]);

    if (!revFrom || !revTo) {
      throw new AppError('One or both revisions for comparison not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    // Stable file identity key based on path hierarchy / name (fallback to fileId)
    const getFileKey = (f) => {
      if (f.name) {
        return `${f.parentId || 'root'}/${f.name}`;
      }
      return f.fileId;
    };

    const fromMap = new Map();
    (revFrom.filesSnapshot || []).forEach((f) => fromMap.set(getFileKey(f), f));

    const toMap = new Map();
    (revTo.filesSnapshot || []).forEach((f) => toMap.set(getFileKey(f), f));

    const allKeys = new Set([...fromMap.keys(), ...toMap.keys()]);
    const filesDiff = [];

    for (const key of allKeys) {
      const fromFile = fromMap.get(key);
      const toFile = toMap.get(key);

      // Folders have no content to diff
      if ((fromFile || toFile).type === FILE_TYPES.FOLDER) continue;

      if (!fromFile && toFile) {
        filesDiff.push({
          fileId: toFile.fileId,
          name: toFile.name,
          type: toFile.type,
          language: toFile.language,
          status: 'added',
          oldContent: '',
          newContent: toFile.content || ''
        });
      } else if (fromFile && !toFile) {
        filesDiff.push({
          fileId: fromFile.fileId,
          name: fromFile.name,
          type: fromFile.type,
          language: fromFile.language,
          status: 'deleted',
          oldContent: fromFile.content || '',
          newContent: ''
        });
      } else if (fromFile && toFile) {
        const oldContent = fromFile.content || '';
        const newContent = toFile.content || '';
        const isModified = oldContent !== newContent;

        // Only include files that have actually changed
        if (isModified) {
          filesDiff.push({
            fileId: toFile.fileId || fromFile.fileId,
            name: toFile.name,
            type: toFile.type,
            language: toFile.language || fromFile.language,
            status: 'modified',
            oldContent,
            newContent
          });
        }
      }
    }

    return {
      fromRevision: { id: revFrom.id, version: revFrom.version, message: revFrom.message },
      toRevision: { id: revTo.id, version: revTo.version, message: revTo.message },
      files: filesDiff
    };
  }

  async restoreRevision(workspaceId, revisionId, user, { expectedVersion } = {}, io = null) {
    const workspace = await Workspace.findById(workspaceId);
    if (!workspace) {
      throw new AppError('Workspace not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    if (expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== workspace.version) {
      throw new AppError('Version conflict: Workspace has changed since your last view.', 409, ERROR_CODES.VERSION_CONFLICT);
    }

    const revision = await Revision.findOne({ _id: revisionId, workspaceId });
    if (!revision) {
      throw new AppError('Revision to restore not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    // 1. Create a safety snapshot of current state before replacing
    await this.createRevision(workspaceId, user, {
      message: `Automatic backup before restoring revision ${revision.version} (${revision.message})`
    });

    // 2. Restore files from revision snapshot, preserving the original file ids so that
    //    parent/child relationships, comments and open editors keep pointing at the right files.
    const snapshots = revision.filesSnapshot || [];
    const isValidId = (id) => Boolean(id) && mongoose.Types.ObjectId.isValid(id);

    await File.deleteMany({ workspaceId });

    const restoredDocs = snapshots.map((snap) => {
      const content = snap.type === FILE_TYPES.FOLDER ? '' : (snap.content || '');
      const doc = {
        workspaceId,
        parentId: isValidId(snap.parentId) ? snap.parentId : null,
        name: snap.name,
        type: snap.type,
        language: snap.language,
        content,
        size: Buffer.byteLength(content, 'utf8')
      };
      if (isValidId(snap.fileId)) {
        doc._id = snap.fileId;
      }
      return doc;
    });

    if (restoredDocs.length > 0) {
      await File.insertMany(restoredDocs);
    }

    // 3. Stored Yjs snapshots would otherwise take precedence over the restored File.content
    //    the next time a document is loaded, silently undoing the restore.
    await documentPersistence.deleteSnapshots(workspaceId);

    // 4. Update live (in-memory) documents and push the change to connected editors
    const restoredById = new Map(
      restoredDocs.filter((d) => d._id).map((d) => [String(d._id), d])
    );
    const staleFileIds = [];

    for (const docEntry of Array.from(documentManager.docs.values())) {
      if (docEntry.workspaceId !== String(workspaceId)) continue;

      const restored = restoredById.get(docEntry.fileId);
      if (!restored || restored.type === FILE_TYPES.FOLDER) {
        staleFileIds.push(docEntry.fileId);
        continue;
      }

      const update = await documentManager.replaceContent(workspaceId, docEntry.fileId, restored.content);
      if (update && io) {
        io.to(ROOMS.document(workspaceId, docEntry.fileId)).emit(SOCKET_EVENTS.DOCUMENT_SYNC, {
          workspaceId: String(workspaceId),
          fileId: docEntry.fileId,
          update: Buffer.from(update).toString('base64'),
          senderId: user.id
        });
      }
    }

    if (staleFileIds.length > 0) {
      await documentManager.discardDocs(workspaceId, staleFileIds);
    }

    // 5. Bump the workspace's concurrency version: its files were just replaced
    const updatedWorkspace = await Workspace.findByIdAndUpdate(
      workspaceId,
      { $inc: { version: 1 } },
      { new: true }
    );

    if (io) {
      io.to(ROOMS.workspace(workspaceId)).emit(SOCKET_EVENTS.WORKSPACE_RESTORED, {
        workspaceId: String(workspaceId),
        revisionId: revision.id,
        version: updatedWorkspace.version
      });
    }

    return {
      revision: {
        id: revision.id,
        version: revision.version,
        message: revision.message
      },
      workspaceVersion: updatedWorkspace.version,
      restoredAt: new Date().toISOString()
    };
  }
}

module.exports = new RevisionsService();
