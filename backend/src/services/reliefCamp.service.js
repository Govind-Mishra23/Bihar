'use strict';
const ReliefCamp = require('../models/ReliefCamp.model');
const ApiError    = require('../utils/ApiError');

const ReliefCampService = {

  async create(data, managerId) {
    const camp = await ReliefCamp.create({
      ...data,
      manager:  managerId,
      openedAt: new Date(),
      geoPoint: data.coordinates
        ? { type: 'Point', coordinates: data.coordinates }
        : undefined,
    });
    return camp;
  },

  async list({ districtId, blockId, status, disasterId, page = 1, limit = 20 }) {
    const filter = {};
    if (districtId) filter.districtId = districtId;
    if (blockId)    filter.blockId    = blockId;
    if (status)     filter.status     = status;
    if (disasterId) filter.disasterId = disasterId;

    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      ReliefCamp.find(filter)
        .select('-occupants')    // exclude heavy occupants array in list
        .skip(skip).limit(limit)
        .populate('manager', 'name email')
        .lean(),
      ReliefCamp.countDocuments(filter),
    ]);
    return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  },

  async getById(id) {
    const camp = await ReliefCamp.findById(id)
      .populate('manager',   'name email role')
      .populate('disasterId', 'title type severity')
      .lean();
    if (!camp) throw ApiError.notFound('Relief camp not found');
    return camp;
  },

  async update(id, data) {
    const camp = await ReliefCamp.findByIdAndUpdate(id, data, {
      new: true, runValidators: true,
    });
    if (!camp) throw ApiError.notFound('Relief camp not found');
    return camp;
  },

  async checkIn(campId, occupantData) {
    const camp = await ReliefCamp.findById(campId);
    if (!camp)  throw ApiError.notFound('Relief camp not found');
    if (camp.status === 'FULL' || camp.status === 'CLOSED') {
      throw ApiError.conflict(`Camp is ${camp.status.toLowerCase()} and cannot accept new occupants`);
    }

    camp.occupants.push(occupantData);
    camp.currentOccupancy += 1;
    await camp.save();
    return camp.occupants[camp.occupants.length - 1];
  },

  async checkOut(campId, occupantId) {
    const camp = await ReliefCamp.findById(campId);
    if (!camp) throw ApiError.notFound('Relief camp not found');

    const occupant = camp.occupants.id(occupantId);
    if (!occupant)             throw ApiError.notFound('Occupant not found');
    if (occupant.checkedOutAt) throw ApiError.conflict('Occupant already checked out');

    occupant.checkedOutAt  = new Date();
    camp.currentOccupancy  = Math.max(0, camp.currentOccupancy - 1);
    await camp.save();
    return occupant;
  },

  async logNeeds(campId, needsData) {
    const camp = await ReliefCamp.findByIdAndUpdate(
      campId,
      { $push: { needsLog: needsData } },
      { new: true }
    );
    if (!camp) throw ApiError.notFound('Relief camp not found');
    return camp.needsLog[camp.needsLog.length - 1];
  },

  async getCapacitySummary(districtId) {
    return ReliefCamp.aggregate([
      { $match: { districtId: require('mongoose').Types.ObjectId.createFromHexString(districtId) } },
      {
        $group: {
          _id:              '$status',
          totalCapacity:    { $sum: '$totalCapacity'    },
          currentOccupancy: { $sum: '$currentOccupancy' },
          campCount:        { $sum: 1                   },
        },
      },
    ]);
  },
};

module.exports = ReliefCampService;
