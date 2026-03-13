'use strict';
const Joi = require('joi');

const createCamp = Joi.object({
  name:          Joi.string().trim().min(3).max(200).required(),
  address:       Joi.string().min(5).max(300).required(),
  blockId:       Joi.string().hex().length(24).required(),
  districtId:    Joi.string().hex().length(24).required(),
  disasterId:    Joi.string().hex().length(24).optional(),
  totalCapacity: Joi.number().integer().min(1).required(),
  coordinates:   Joi.array().items(Joi.number()).length(2).optional(),
  facilities: Joi.object({
    hasWater:     Joi.boolean().default(false),
    hasFood:      Joi.boolean().default(false),
    hasMedical:   Joi.boolean().default(false),
    hasSanitation:Joi.boolean().default(false),
    hasPower:     Joi.boolean().default(false),
  }).optional(),
});

const updateCamp = Joi.object({
  status: Joi.string()
    .valid('SETTING_UP','ACTIVE','FULL','CLOSING','CLOSED')
    .optional(),
  totalCapacity: Joi.number().integer().min(1).optional(),
  facilities:    Joi.object({
    hasWater:     Joi.boolean(),
    hasFood:      Joi.boolean(),
    hasMedical:   Joi.boolean(),
    hasSanitation:Joi.boolean(),
    hasPower:     Joi.boolean(),
  }).optional(),
});

const checkInOccupant = Joi.object({
  name:         Joi.string().trim().min(2).max(120).required(),
  age:          Joi.number().integer().min(0).max(120).optional(),
  gender:       Joi.string().valid('MALE','FEMALE','OTHER').optional(),
  phone:        Joi.string().pattern(/^[6-9]\d{9}$/).optional(),
  medicalNeeds: Joi.string().max(500).optional(),
});

const logNeeds = Joi.object({
  food:    Joi.number().min(0).required(),
  water:   Joi.number().min(0).required(),
  medical: Joi.number().min(0).required(),
  note:    Joi.string().max(500).optional(),
});

module.exports = { createCamp, updateCamp, checkInOccupant, logNeeds };
