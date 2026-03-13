'use strict';
const Joi = require('joi');

const register = Joi.object({
  name:     Joi.string().trim().min(2).max(120).required(),
  email:    Joi.string().email().lowercase().required(),
  phone:    Joi.string().pattern(/^[6-9]\d{9}$/).optional(),
  password: Joi.string().min(8).max(64)
    .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .message('Password must have uppercase, lowercase and a digit')
    .required(),
  role:     Joi.string().valid(
    'PUBLIC', 'VOLUNTEER', 'CAMP_MANAGER', 'FIELD_OFFICER',
    'BLOCK_OFFICER', 'DISTRICT_OFFICER'
    // STATE_ADMIN can only be seeded — never registered via API
  ).default('PUBLIC'),
  districtId: Joi.string().hex().length(24).optional(),
  blockId:    Joi.string().hex().length(24).optional(),
});

const login = Joi.object({
  email:    Joi.string().email().lowercase().required(),
  password: Joi.string().required(),
});

const refreshToken = Joi.object({
  refreshToken: Joi.string().required(),
});

const forgotPassword = Joi.object({
  email: Joi.string().email().required(),
});

const resetPassword = Joi.object({
  token:       Joi.string().required(),
  newPassword: Joi.string().min(8).max(64)
    .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .required(),
});

const changePassword = Joi.object({
  currentPassword: Joi.string().required(),
  newPassword:     Joi.string().min(8).max(64)
    .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .required(),
});

module.exports = { register, login, refreshToken, forgotPassword, resetPassword, changePassword };
