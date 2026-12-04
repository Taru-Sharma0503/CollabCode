const { ERROR_CODES } = require('../../../shared/contracts/constants');

class AppError extends Error {
  constructor(message, statusCode = 400, code = ERROR_CODES.VALIDATION_ERROR, details = []) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

// Translate well-known library errors (Mongoose, body-parser) into client errors
// instead of leaking them as 500 Internal Server Errors.
function normalizeError(err) {
  if (err instanceof AppError) return err;

  if (err && err.name === 'CastError') {
    return new AppError(`Invalid value for "${err.path}".`, 400, ERROR_CODES.VALIDATION_ERROR);
  }

  if (err && err.name === 'ValidationError' && err.errors) {
    const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    return new AppError('Validation failed.', 422, ERROR_CODES.VALIDATION_ERROR, details);
  }

  if (err && err.code === 11000) {
    return new AppError('A record with the same unique value already exists.', 409, ERROR_CODES.CONFLICT);
  }

  if (err && err.type === 'entity.parse.failed') {
    return new AppError('Malformed JSON request body.', 400, ERROR_CODES.VALIDATION_ERROR);
  }

  if (err && err.type === 'entity.too.large') {
    return new AppError('Request body is too large.', 413, ERROR_CODES.VALIDATION_ERROR);
  }

  return err;
}

function errorHandler(rawErr, req, res, next) {
  const err = normalizeError(rawErr);
  const statusCode = err.statusCode || (res.statusCode !== 200 ? res.statusCode : 500);
  const code = err.code || (statusCode === 404 ? ERROR_CODES.NOT_FOUND :
               statusCode === 401 ? ERROR_CODES.UNAUTHENTICATED :
               statusCode === 403 ? ERROR_CODES.UNAUTHORIZED :
               statusCode === 409 ? ERROR_CODES.CONFLICT :
               statusCode === 422 ? ERROR_CODES.VALIDATION_ERROR :
               ERROR_CODES.INTERNAL_SERVER_ERROR);

  const message = err.message || 'An unexpected internal error occurred.';
  const details = err.details || [];
  const requestId = req.id || `req_${Date.now()}`;

  if (statusCode >= 500) {
    console.error(`[Error] [${requestId}]`, err);
  }

  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      details,
      requestId
    }
  });
}

module.exports = {
  AppError,
  errorHandler
};
