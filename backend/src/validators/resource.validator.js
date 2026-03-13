'use strict';
const Joi = require('joi');

const RESOURCE_TYPES = [
  'BOAT','RESCUE_BOAT','LIFE_JACKET','FOOD_PACKET','DRINKING_WATER',
  'MEDICINE_KIT','FIRST_AID_KIT','BLANKET','TENT','GENERATOR',
  'AMBULANCE','HELICOPTER','PUMP','OTHER',
];

const createResource = Joi.object({
  name:        Joi.string().trim().min(2).max(200).required(),
  type:        Joi.string().valid(...RESOURCE_TYPES).required(),
  totalQty:    Joi.number().integer().min(1).required(),
  unit:        Joi.string().max(20).default('unit'),
  condition:   Joi.string().valid('GOOD','FAIR','DAMAGED','DECOMMISSIONED').default('GOOD'),
  districtId:  Joi.string().hex().length(24).required(),
  blockId:     Joi.string().hex().length(24).optional(),
  warehouseId: Joi.string().hex().length(24).optional(),
});

const updateResource = Joi.object({
  name:         Joi.string().trim().min(2).max(200).optional(),
  condition:    Joi.string().valid('GOOD','FAIR','DAMAGED','DECOMMISSIONED').optional(),
  totalQty:     Joi.number().integer().min(0).optional(),
  availableQty: Joi.number().integer().min(0).optional(),
});

const allocateResource = Joi.object({
  disasterId: Joi.string().hex().length(24).required(),
  campId:     Joi.string().hex().length(24).optional(),
  quantity:   Joi.number().integer().min(1).required(),
  note:       Joi.string().max(500).optional(),
});

const deallocateResource = Joi.object({
  allocationId: Joi.string().hex().length(24).required(),
  note:         Joi.string().max(500).optional(),
});

/**
 * transferResource — body for POST /:id/transfer
 *
 * toDistrict     : human-readable district name (stored on Resource.district)
 * toDistrictId   : ObjectId ref — optional but strongly recommended for
 *                  indexed queries and socket room targeting
 * quantity       : whole number ≥ 1; must not exceed source quantityAvailable
 * note           : reason / authorisation reference for the transfer log
 * destResourceId : if the destination district already has a Resource doc of
 *                  the same type, provide its _id to increment it directly.
 *                  If omitted the service auto-locates a matching doc or
 *                  creates a new one.
 */
const transferResource = Joi.object({
  toDistrict:     Joi.string().trim().min(2).max(100).required(),
  toDistrictId:   Joi.string().hex().length(24).optional(),
  quantity:       Joi.number().integer().min(1).required(),
  note:           Joi.string().trim().max(500).optional(),
  destResourceId: Joi.string().hex().length(24).optional(),
});

module.exports = { createResource, updateResource, allocateResource, deallocateResource, transferResource };

