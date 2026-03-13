'use strict';
const http   = require('http');
const app    = require('./app');
const config = require('./config');
const logger = require('./utils/logger');
const { connectDB, disconnectDB } = require('./config/database');
const { riskScoreJob }            = require('./jobs/riskScore.job');
const { flushAuditQueue }         = require('./middleware/audit.middleware');
const { flushAccessLogQueue }     = require('./middleware/accessLog.middleware');
const { socketInit }              = require('./utils/socket');

const server = http.createServer(app);

/* Initialise Socket.io — must run before server.listen() so WS upgrade
 * requests are handled from the first connection.  socketInit() attaches
 * JWT-auth middleware and auto-joins users to their jurisdiction rooms. */
socketInit(server);

/* ── Boot sequence ───────────────────────────────────────────────────────── */
const start = async () => {
  try {
    // 1. Connect to MongoDB
    await connectDB();

    // 2. Start HTTP server
    server.listen(config.port, () => {
      logger.info(`
╔══════════════════════════════════════════════════════╗
║           BDIRS Backend API  — RUNNING               ║
╠══════════════════════════════════════════════════════╣
║  Environment : ${config.env.padEnd(36)}║
║  Port        : ${String(config.port).padEnd(36)}║
║  API Base    : /api/${config.apiVersion.padEnd(31)}║
╚══════════════════════════════════════════════════════╝
      `);
    });

    // 3. Start cron jobs
    riskScoreJob.start();
    logger.info('[Jobs] Risk-score recomputation job scheduled (every 30 min)');

  } catch (err) {
    logger.error(`[Server] Boot failed: ${err.message}`);
    process.exit(1);
  }
};

/* ── Graceful shutdown ───────────────────────────────────────────────────── */
const shutdown = async (signal) => {
  logger.info(`[Server] ${signal} received — shutting down gracefully…`);

  riskScoreJob.stop();

  server.close(async () => {
    // Drain any audit records buffered in _auditQueue before closing the DB
    // connection.  Without this, records sitting in the queue at SIGTERM time
    // are silently dropped on every graceful redeploy.
    await flushAuditQueue();
    await flushAccessLogQueue();
    await disconnectDB();
    logger.info('[Server] HTTP server closed');
    process.exit(0);
  });

  // Force exit after 10 s if graceful shutdown hangs
  setTimeout(() => {
    logger.error('[Server] Forced shutdown after timeout');
    process.exit(1);
  }, 10_000);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));

/* ── Unhandled rejections / exceptions ───────────────────────────────────── */
process.on('unhandledRejection', (reason) => {
  logger.error(`[Process] Unhandled Rejection: ${reason}`);
  shutdown('unhandledRejection');
});

process.on('uncaughtException', (err) => {
  logger.error(`[Process] Uncaught Exception: ${err.message}\n${err.stack}`);
  shutdown('uncaughtException');
});

start();
