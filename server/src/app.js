const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const env = require('./config/env');
const apiRoutes = require('./routes');
const requestIdMiddleware = require('./middleware/requestId');
const { errorHandler, AppError } = require('./middleware/errorHandler');
const { ERROR_CODES } = require('../../shared/contracts/constants');

const app = express();

// Parse query strings flat (?a=1&b=2). The default "extended" parser turns ?id[$ne]=x into
// the object { $ne: 'x' }, which is a MongoDB operator once it reaches a filter.
app.set('query parser', 'simple');

// Behind a proxy (Render, Railway, Nginx) this makes req.ip the real client address,
// which the rate limiters depend on.
if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);

// Standard security headers. This server only returns JSON, so the strictest CSP is fine.
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));

// Security and parsing middleware
app.use(cors({
  origin: env.CLIENT_URL,
  credentials: true
}));

app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));
// extended: false for the same reason: form bodies stay flat strings, never nested objects.
app.use(express.urlencoded({ extended: false, limit: '10mb' }));

// Attach x-request-id
app.use(requestIdMiddleware);

// Mount main API v1 router
app.use('/api/v1', apiRoutes);

// Handle unknown routes
app.use((req, res, next) => {
  next(new AppError(`Endpoint ${req.method} ${req.originalUrl} not found.`, 404, ERROR_CODES.NOT_FOUND));
});

// Global error handler
app.use(errorHandler);

module.exports = app;
