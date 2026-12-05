const express = require('express');
const usersController = require('./users.controller');
const authenticate = require('../../middleware/authenticate');
const { passwordChangeLimiter } = require('../../middleware/rateLimit');

const router = express.Router();

router.use(authenticate);

router.patch('/me', usersController.updateProfile);
router.patch('/me/password', passwordChangeLimiter, usersController.updatePassword);
router.get('/me/sessions', usersController.getSessions);
router.delete('/me/sessions/:sessionId', usersController.revokeSession);

module.exports = router;
