'use strict';
const mongoose = require('mongoose');
const config   = require('./index');
const logger   = require('../utils/logger');

let isConnected = false;

const connectDB = async () => {
  if (isConnected) return;

  try {
    const conn = await mongoose.connect(config.db.uri, config.db.options);
    isConnected = true;
    logger.info(`[DB] MongoDB connected: ${conn.connection.host}`);
  } catch (err) {
    logger.error(`[DB] Connection failed: ${err.message}`);
    process.exit(1);
  }
};

/* ── Graceful teardown ───────────────────────────────────────────────────── */
const disconnectDB = async () => {
  if (!isConnected) return;
  await mongoose.connection.close();
  isConnected = false;
  logger.info('[DB] MongoDB disconnected gracefully');
};

mongoose.connection.on('disconnected', () => {
  logger.warn('[DB] Lost connection — attempting reconnect…');
  isConnected = false;
});

mongoose.connection.on('error', (err) => {
  logger.error(`[DB] Runtime error: ${err.message}`);
});

module.exports = { connectDB, disconnectDB };
