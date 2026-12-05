const Comment = require('../../models/Comment');
const File = require('../../models/File');
const { COMMENT_STATUS, ERROR_CODES, ROLES } = require('../../../../shared/contracts/constants');
const { AppError } = require('../../middleware/errorHandler');
const { isObjectIdString } = require('../../utils/ids');

class CommentsService {
  async listComments(workspaceId, { fileId, status, page = 1, limit = 50 }) {
    const query = { workspaceId };
    if (fileId !== undefined && fileId !== '') {
      if (!isObjectIdString(fileId)) {
        throw new AppError('fileId must be a file id.', 422, ERROR_CODES.VALIDATION_ERROR);
      }
      query.fileId = fileId;
    }
    if (status) {
      if (!Object.values(COMMENT_STATUS).includes(status)) {
        throw new AppError(`Status must be one of: ${Object.values(COMMENT_STATUS).join(', ')}`, 422, ERROR_CODES.VALIDATION_ERROR);
      }
      query.status = status;
    }

    const take = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const skip = (pageNum - 1) * take;

    const total = await Comment.countDocuments(query);
    const comments = await Comment.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(take);

    const items = comments.map((c) => ({
      id: c.id,
      workspaceId: c.workspaceId.toString(),
      fileId: c.fileId.toString(),
      author: c.author,
      body: c.body,
      status: c.status,
      anchor: c.anchor,
      replies: c.replies || [],
      createdAt: c.createdAt,
      updatedAt: c.updatedAt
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

  async createComment(workspaceId, user, { fileId, body, anchor }) {
    if (!fileId || !body || !anchor || typeof body !== 'string' || body.trim().length === 0) {
      throw new AppError('fileId, body, and anchor are required.', 422, ERROR_CODES.VALIDATION_ERROR);
    }

    const file = await File.findOne({ _id: fileId, workspaceId });
    if (!file) {
      throw new AppError('File not found in this workspace.', 404, ERROR_CODES.NOT_FOUND);
    }

    if (
      typeof anchor !== 'object' ||
      !Number.isInteger(anchor.start) ||
      !Number.isInteger(anchor.end) ||
      anchor.start < 0 ||
      anchor.end < anchor.start
    ) {
      throw new AppError('Anchor must have integer start and end offsets with 0 <= start <= end.', 422, ERROR_CODES.VALIDATION_ERROR);
    }

    const comment = await Comment.create({
      workspaceId,
      fileId,
      author: {
        id: user.id,
        name: user.name
      },
      body: body.trim(),
      status: COMMENT_STATUS.OPEN,
      anchor: {
        start: anchor.start,
        end: anchor.end
      },
      replies: []
    });

    return {
      id: comment.id,
      workspaceId: comment.workspaceId.toString(),
      fileId: comment.fileId.toString(),
      author: comment.author,
      body: comment.body,
      status: comment.status,
      anchor: comment.anchor,
      replies: [],
      createdAt: comment.createdAt
    };
  }

  async addReply(workspaceId, commentId, user, { body }) {
    if (!body || typeof body !== 'string' || body.trim().length === 0) {
      throw new AppError('Reply body is required.', 422, ERROR_CODES.VALIDATION_ERROR);
    }

    const comment = await Comment.findOne({ _id: commentId, workspaceId });
    if (!comment) {
      throw new AppError('Comment not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    const reply = {
      author: {
        id: user.id,
        name: user.name
      },
      body: body.trim(),
      createdAt: new Date()
    };

    comment.replies.push(reply);
    await comment.save();

    const createdReply = comment.replies[comment.replies.length - 1];

    return {
      id: createdReply.id,
      author: createdReply.author,
      body: createdReply.body,
      createdAt: createdReply.createdAt
    };
  }

  async updateComment(workspaceId, commentId, user, { body }) {
    const comment = await Comment.findOne({ _id: commentId, workspaceId });
    if (!comment) {
      throw new AppError('Comment not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    if (comment.author.id !== user.id) {
      throw new AppError('Only the author can edit this comment.', 403, ERROR_CODES.UNAUTHORIZED);
    }

    if (body !== undefined) {
      if (typeof body !== 'string' || body.trim().length === 0) {
        throw new AppError('Comment body cannot be empty.', 422, ERROR_CODES.VALIDATION_ERROR);
      }
      comment.body = body.trim();
      await comment.save();
    }

    return comment.toJSON();
  }

  async setStatus(workspaceId, commentId, status) {
    const comment = await Comment.findOne({ _id: commentId, workspaceId });
    if (!comment) {
      throw new AppError('Comment not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    comment.status = status;
    await comment.save();

    return {
      id: comment.id,
      workspaceId: comment.workspaceId.toString(),
      fileId: comment.fileId.toString(),
      status: comment.status
    };
  }

  async deleteComment(workspaceId, commentId, user, requesterRole = ROLES.MEMBER) {
    const comment = await Comment.findOne({ _id: commentId, workspaceId });
    if (!comment) {
      throw new AppError('Comment not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    const isAuthor = comment.author.id === user.id;
    const isManager = requesterRole === ROLES.OWNER || requesterRole === ROLES.ADMIN;
    if (!isAuthor && !isManager) {
      throw new AppError('Only the author or a workspace admin can delete this comment.', 403, ERROR_CODES.UNAUTHORIZED);
    }

    await Comment.deleteOne({ _id: commentId });
    return true;
  }
}

module.exports = new CommentsService();
