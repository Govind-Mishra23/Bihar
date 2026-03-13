'use strict';
const Joi = require('joi');

const coordinatesSchema = Joi.array().items(Joi.number()).length(2).required();

const locationSchema = Joi.object({
  coordinates: coordinatesSchema,
  address:     Joi.string().max(300).optional(),
  village:     Joi.string().max(100).optional(),
  panchayat:   Joi.string().max(100).optional(),
  blockId:     Joi.string().hex().length(24).required(),
  districtId:  Joi.string().hex().length(24).required(),
});

const createDisaster = Joi.object({
  title:       Joi.string().trim().min(5).max(200).required(),
  description: Joi.string().trim().min(10).max(2000).required(),
  type: Joi.string().valid(
    'FLOOD','EARTHQUAKE','CYCLONE','DROUGHT','FIRE',
    'LANDSLIDE','HEATWAVE','COLD_WAVE','EPIDEMIC','OTHER'
  ).required(),
  severity: Joi.string().valid('LOW','MODERATE','HIGH','CRITICAL').default('LOW'),
  location: locationSchema.required(),
  casualties: Joi.object({
    dead:      Joi.number().min(0).default(0),
    injured:   Joi.number().min(0).default(0),
    missing:   Joi.number().min(0).default(0),
    displaced: Joi.number().min(0).default(0),
  }).optional(),
});

const updateStatus = Joi.object({
  status: Joi.string()
    .valid('REPORTED','UNVERIFIED','VERIFIED','ACTIVE','CONTAINED','CLOSED')
    .required(),
  note: Joi.string().max(500).optional(),
});

const addFieldUpdate = Joi.object({
  note: Joi.string().trim().min(5).max(1000).required(),
});

const listDisasters = Joi.object({
  type:       Joi.string().optional(),
  severity:   Joi.string().optional(),
  status:     Joi.string().optional(),
  districtId: Joi.string().hex().length(24).optional(),
  blockId:    Joi.string().hex().length(24).optional(),
  page:       Joi.number().integer().min(1).default(1),
  limit:      Joi.number().integer().min(1).max(100).default(20),
  sortBy:     Joi.string().valid('createdAt','severity','updatedAt').default('createdAt'),
  order:      Joi.string().valid('asc','desc').default('desc'),
});

module.exports = { createDisaster, updateStatus, addFieldUpdate, listDisasters };
