'use strict';
const express      = require('express');
const helmet       = require('helmet');
const cors         = require('cors');
const compression  = require('compression');
const morgan       = require('morgan');
const cookieParser = require('cookie-parser');
const mongoSanitize= require('express-mongo-sanitize');
const xssClean     = require('xss-clean');
const hpp          = require('hpp');

const config       = require('./config');
const logger       = require('./utils/logger');
const { requestId }  = require('./middleware/requestId.middleware');
const { accessLog }  = require('./middleware/accessLog.middleware');
const { apiLimiter } = require('./middleware/rateLimiter.middleware');
const { notFoundHandler, globalErrorHandler } = require('./middleware/error.middleware');
const routes       = require('./routes');

const app = express();

/* ════════════════════════════════════════════════════════════════════════════
   1 — TRUST PROXY (required when behind Nginx / load balancer on production)
   ════════════════════════════════════════════════════════════════════════════ */
if (config.env === 'production') app.set('trust proxy', 1);

/* ════════════════════════════════════════════════════════════════════════════
   2 — SECURITY HEADERS (Helmet)
   ════════════════════════════════════════════════════════════════════════════ */
app.use(helmet({
  contentSecurityPolicy: config.env === 'production',  // only enforce in prod
  crossOriginEmbedderPolicy: false,
}));

/* ════════════════════════════════════════════════════════════════════════════
   3 — CORS
   ════════════════════════════════════════════════════════════════════════════ */
app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, Postman) in development
    if (!origin && config.env !== 'production') return callback(null, true);
    if (config.cors.allowedOrigins.includes(origin)) return callback(null, true);
    callback(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
  methods:     ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

/* ════════════════════════════════════════════════════════════════════════════
   4 — BODY PARSING & COOKIES
   ════════════════════════════════════════════════════════════════════════════ */
app.use(express.json({ limit: '10kb' }));          // reject oversized payloads
app.use(express.urlencoded({ extended: true, limit: '10kb' }));
app.use(cookieParser());

/* ════════════════════════════════════════════════════════════════════════════
   5 — DATA SANITISATION
   ════════════════════════════════════════════════════════════════════════════ */
app.use(mongoSanitize());      // strips $ and . from user input (NoSQL injection)
app.use(xssClean());           // strips HTML tags
app.use(hpp({                  // prevents HTTP parameter pollution
  whitelist: ['type', 'severity', 'status'],
}));

/* ════════════════════════════════════════════════════════════════════════════
   6 — REQUEST ID
   Assigns a UUID v4 to every request (req.requestId) and echoes it back in
   the X-Request-Id response header.  Must be registered before accessLog,
   morgan, and any middleware that references req.requestId.
   ════════════════════════════════════════════════════════════════════════════ */
app.use(requestId);

/* ════════════════════════════════════════════════════════════════════════════
   6a — ACCESS LOGGING
   Non-blocking per-request access log written to MongoDB (AccessLog) and to
   the Winston logger (→ DailyRotateFile when LOG_TO_FILE=true).
   Registered BEFORE routes so the res 'finish' listener is attached before
   any async route handler resolves.
   ════════════════════════════════════════════════════════════════════════════ */
app.use(accessLog);

/* ════════════════════════════════════════════════════════════════════════════
   7 — COMPRESSION
   ════════════════════════════════════════════════════════════════════════════ */
app.use(compression());

/* ════════════════════════════════════════════════════════════════════════════
   8 — REQUEST LOGGING (Morgan → Winston)
   ════════════════════════════════════════════════════════════════════════════ */
if (config.env !== 'test') {
  /*
   * Custom morgan tokens include req.requestId (attached by requestId middleware
   * above) and req.user._id (attached by authenticate middleware on auth'd routes).
   * Both are available in the log line for tracing a request end-to-end.
   */
  morgan.token('request-id', (req) => req.requestId ?? '-');
  morgan.token('user-id',    (req) => req.user?._id?.toString() ?? '-');

  const morganFormat = config.env === 'production'
    /* Structured access log format for log ingestion pipelines (Loki / CloudWatch) */
    ? ':remote-addr :method :url :status :res[content-length] :response-time ms id=:request-id uid=:user-id'
    : 'dev';

  app.use(morgan(morganFormat, {
    stream: { write: (msg) => logger.http(msg.trim()) },
  }));
}

/* ════════════════════════════════════════════════════════════════════════════
   9 — GLOBAL RATE LIMITER
   ═════════════════════════════════════════════════════════════════════════════ */
app.use(`/api/${config.apiVersion}`, apiLimiter);

/* ═════════════════════════════════════════════════════════════════════════════
   10 — HEALTH PING (bypasses auth — used by load balancers)
   ════════════════════════════════════════════════════════════════════════════ */
app.get('/ping', (_req, res) => res.status(200).json({ status: 'ok', timestamp: new Date() }));

/* ════════════════════════════════════════════════════════════════════════════
   11 — API ROUTES
   ═════════════════════════════════════════════════════════════════════════════ */
app.use(`/api/${config.apiVersion}`, routes);

/* ═════════════════════════════════════════════════════════════════════════════
   12 — ERROR HANDLING (must be last)
   ════════════════════════════════════════════════════════════════════════════ */
app.use(notFoundHandler);
app.use(globalErrorHandler);

module.exports = app;
