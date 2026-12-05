const revisionsService = require('./revisions.service');
const { createSuccessResponse } = require('../../../../shared/contracts/apiSchemas');
const { AppError } = require('../../middleware/errorHandler');
const { ERROR_CODES } = require('../../../../shared/contracts/constants');
const { isObjectIdString } = require('../../utils/ids');

class RevisionsController {
  async list(req, res, next) {
    try {
      const { page, limit } = req.query;
      const result = await revisionsService.listRevisions(req.params.workspaceId, { page, limit });
      res.status(200).json(createSuccessResponse(result));
    } catch (err) {
      next(err);
    }
  }

  async compare(req, res, next) {
    try {
      const { from, to } = req.query;
      if (!isObjectIdString(from) || !isObjectIdString(to)) {
        throw new AppError('Both "from" and "to" must be revision ids.', 422, ERROR_CODES.VALIDATION_ERROR);
      }
      const result = await revisionsService.compareRevisions(req.params.workspaceId, {
        fromId: from,
        toId: to
      });
      res.status(200).json(createSuccessResponse(result));
    } catch (err) {
      next(err);
    }
  }

  async getById(req, res, next) {
    try {
      const revision = await revisionsService.getRevision(req.params.workspaceId, req.params.revisionId);
      res.status(200).json(createSuccessResponse({ revision }));
    } catch (err) {
      next(err);
    }
  }

  async create(req, res, next) {
    try {
      const { message } = req.body;
      const revision = await revisionsService.createRevision(req.params.workspaceId, req.user, { message });
      res.status(201).json(createSuccessResponse({ revision }));
    } catch (err) {
      next(err);
    }
  }

  async restore(req, res, next) {
    try {
      const { expectedVersion } = req.body || {};
      const parsedVersion = parseInt(expectedVersion, 10);
      const result = await revisionsService.restoreRevision(
        req.params.workspaceId,
        req.params.revisionId,
        req.user,
        // Only enforce the optimistic-concurrency check when the client sent a version
        { expectedVersion: Number.isNaN(parsedVersion) ? undefined : parsedVersion },
        req.app.get('io')
      );
      res.status(200).json(createSuccessResponse(result));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new RevisionsController();
