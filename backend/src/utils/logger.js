'use strict';
const { createLogger, format, transports } = require('winston');
require('winston-daily-rotate-file');
const config = require('../config');

const { combine, timestamp, errors, splat, json, colorize, printf } = format;

/* ── Development console format ─────────────────────────────────────────── */
const devFormat = combine(
  colorize({ all: true }),
  timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  errors({ stack: true }),
  printf(({ level, message, timestamp: ts, stack }) =>
    stack ? `[${ts}] ${level}: ${message}\n${stack}` : `[${ts}] ${level}: ${message}`)
);

/* ── Production JSON format (parseable by Loki / CloudWatch) ─────────────── */
const prodFormat = combine(
  timestamp(),
  errors({ stack: true }),
  splat(),
  json()
);

const loggerTransports = [
  new transports.Console({
    format: config.env === 'production' ? prodFormat : devFormat,
  }),
];

if (config.logging.toFile) {
  loggerTransports.push(
    new transports.DailyRotateFile({
      filename:      'logs/error-%DATE%.log',
      datePattern:   'YYYY-MM-DD',
      level:         'error',
      maxFiles:      '30d',
      zippedArchive: true,
      format:        prodFormat,
    }),
    new transports.DailyRotateFile({
      filename:      'logs/combined-%DATE%.log',
      datePattern:   'YYYY-MM-DD',
      maxFiles:      '14d',
      zippedArchive: true,
      format:        prodFormat,
    })
  );
}

const logger = createLogger({
  level:       config.logging.level,
  transports:  loggerTransports,
  exitOnError: false,
});

module.exports = logger;
