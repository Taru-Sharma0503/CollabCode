const express = require('express');
const authController = require('./auth.controller');
const authenticate = require('../../middleware/authenticate');
const { loginLimiter, authIpLimiter } = require('../../middleware/rateLimit');

const router = express.Router();

router.post('/register', authIpLimiter, authController.register);
router.post('/login', authIpLimiter, loginLimiter, authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);
router.get('/me', authenticate, authController.me);
router.post('/forgot-password', authIpLimiter, authController.forgotPassword);
router.post('/reset-password', authIpLimiter, authController.resetPassword);

module.exports = router;
