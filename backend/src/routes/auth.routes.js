'use strict';
const router     = require('express').Router();
const ctrl       = require('../controllers/auth.controller');
const validate   = require('../middleware/validate.middleware');
const { authenticate } = require('../middleware/auth.middleware');
const { authLimiter }  = require('../middleware/rateLimiter.middleware');
const { audit }  = require('../middleware/audit.middleware');
const v           = require('../validators/auth.validator');

// Public routes
router.post('/register',        authLimiter, validate(v.register),        audit('USER_REGISTERED',  'AUTH'), ctrl.register);
router.post('/login',           authLimiter, validate(v.login),           audit('USER_LOGIN',       'AUTH'), ctrl.login);
router.post('/refresh-token',   authLimiter, validate(v.refreshToken),    ctrl.refreshToken);
router.post('/forgot-password',              validate(v.forgotPassword),   ctrl.forgotPassword);
router.post('/reset-password',               validate(v.resetPassword),    ctrl.resetPassword);

// Protected routes
router.use(authenticate);
router.get ('/me',              ctrl.getMe);
router.post('/logout',          audit('USER_LOGOUT', 'AUTH'), ctrl.logout);
router.patch('/change-password',validate(v.changePassword), audit('PASSWORD_CHANGED', 'AUTH'), ctrl.changePassword);

module.exports = router;
