'use strict';
/**
 * Socket.io Singleton
 * ──────────────────────────────────────────────────────────────────────────
 * Provides a single `Server` instance shared across the entire process.
 *
 * INITIALISATION ORDER (server.js):
 *   1. const server = http.createServer(app)
 *   2. socketInit(server)          ← attaches socket.io to the HTTP server
 *   3. server.listen(port, …)
 *
 * USAGE IN CONTROLLERS / SERVICES:
 *   const { getIO } = require('../utils/socket');
 *   getIO().to(`district:${districtId}`).emit('report:new', payload);
 *
 * ROOM NAMING CONVENTION
 * ──────────────────────
 *   `district:<districtId>`  — all officer clients scoped to that district
 *   `block:<blockId>`        — block-level officer clients
 *   `report:<reportId>`      — clients watching a specific report (detail view)
 *
 * SECURITY
 * ────────
 * Clients MUST authenticate before joining a room.  The connection-level
 * auth middleware below verifies the Bearer JWT from the handshake auth
 * object and attaches `socket.user` (lean user document).  Unauthenticated
 * connections are disconnected immediately.
 *
 * Client-side handshake example:
 *   const socket = io('https://api.bdirs.in', {
 *     auth: { token: '<accessToken>' }
 *   });
 */

const { Server }         = require('socket.io');
const { verifyAccessToken } = require('./tokenUtils');
const User               = require('../models/User.model');
const logger             = require('./logger');
const config             = require('../config');

/** Singleton socket.io Server instance. Null until `socketInit()` is called. */
let _io = null;

/* ── Auth middleware ─────────────────────────────────────────────────────── */

/**
 * Verifies the JWT provided in `socket.handshake.auth.token` and attaches
 * the lean user document to `socket.user`.
 *
 * Calls `next(new Error('Unauthorized'))` on any failure — socket.io will
 * refuse the connection and the client receives a connect_error event.
 *
 * @param   {import('socket.io').Socket}  socket
 * @param   {(err?: Error) => void}       next
 */
const socketAuthMiddleware = async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;

    if (!token) {
      return next(new Error('Unauthorized: no token provided'));
    }

    /* verifyAccessToken throws ApiError on invalid/expired tokens */
    const decoded = verifyAccessToken(token);

    const user = await User.findById(decoded.id)
      .select('_id name role districtId blockId isActive')
      .lean();

    if (!user)          return next(new Error('Unauthorized: user not found'));
    if (!user.isActive) return next(new Error('Forbidden: account deactivated'));

    /* Attach lean user to socket for use in event handlers */
    socket.user = user;
    next();
  } catch (err) {
    logger.warn('[Socket] Auth failed on connection', { error: err.message });
    next(new Error('Unauthorized'));
  }
};

/* ── Room join handler ───────────────────────────────────────────────────── */

/**
 * Automatically joins each authenticated socket into its jurisdiction rooms
 * immediately after connection — no explicit client-side room join needed.
 *
 * Rooms joined:
 *   `district:<districtId>`  if user has a district scope
 *   `block:<blockId>`        if user has a block scope
 *   `role:<role>`            for role-broadcast events
 *
 * @param {import('socket.io').Socket} socket
 */
const joinJurisdictionRooms = (socket) => {
  const { role, districtId, blockId } = socket.user;

  if (districtId) socket.join(`district:${districtId}`);
  if (blockId)    socket.join(`block:${blockId}`);

  /* role room — for STATE_ADMIN broadcasts that target all officers */
  socket.join(`role:${role}`);

  logger.debug('[Socket] Client joined rooms', {
    userId:     socket.user._id,
    role,
    districtId: districtId?.toString() ?? null,
    blockId:    blockId?.toString()    ?? null,
  });
};

/* ── Init ────────────────────────────────────────────────────────────────── */

/**
 * Attach a socket.io `Server` to the existing `http.Server` and configure
 * CORS, auth middleware, and room auto-join.
 *
 * Must be called BEFORE `server.listen()`.
 *
 * @param   {import('http').Server} httpServer  The Node.js HTTP server.
 * @returns {import('socket.io').Server}        The initialised socket.io Server.
 */
const socketInit = (httpServer) => {
  if (_io) {
    logger.warn('[Socket] socketInit() called more than once — ignoring duplicate call');
    return _io;
  }

  _io = new Server(httpServer, {
    cors: {
      origin:      config.cors.allowedOrigins,
      credentials: true,
      methods:     ['GET', 'POST'],
    },
    /* Ping / pong heartbeat — 60 s timeout keeps idle connections from
       accumulating when mobile clients go background. */
    pingTimeout:  60_000,
    pingInterval: 25_000,
    /* Limit incoming message size to prevent memory exhaustion. */
    maxHttpBufferSize: 1e6,  // 1 MB
    transports: ['websocket', 'polling'],
  });

  /* Apply JWT auth middleware to every incoming connection */
  _io.use(socketAuthMiddleware);

  _io.on('connection', (socket) => {
    joinJurisdictionRooms(socket);

    logger.info('[Socket] Client connected', {
      socketId: socket.id,
      userId:   socket.user._id.toString(),
      role:     socket.user.role,
    });

    socket.on('disconnect', (reason) => {
      logger.debug('[Socket] Client disconnected', {
        socketId: socket.id,
        userId:   socket.user._id.toString(),
        reason,
      });
    });

    /* Error guard — prevent per-socket errors from crashing the process */
    socket.on('error', (err) => {
      logger.error('[Socket] Socket error', {
        socketId: socket.id,
        error:    err.message,
      });
    });
  });

  logger.info('[Socket] Socket.io server initialised');
  return _io;
};

/* ── Accessor ────────────────────────────────────────────────────────────── */

/**
 * Return the socket.io `Server` instance.
 *
 * Throws if called before `socketInit()` — callers receive a clear error
 * instead of a silent null-dereference.
 *
 * @returns {import('socket.io').Server}
 */
const getIO = () => {
  if (!_io) {
    throw new Error(
      '[Socket] getIO() called before socketInit(). ' +
      'Ensure socketInit(server) runs before server.listen() in server.js.'
    );
  }
  return _io;
};

/**
 * Attempt to get the IO instance, returning null instead of throwing.
 * Use this in fire-and-forget paths where socket unavailability should be
 * logged and silently skipped rather than surfaced as an error.
 *
 * @returns {import('socket.io').Server|null}
 */
const tryGetIO = () => {
  return _io;
};

module.exports = { socketInit, getIO, tryGetIO };
