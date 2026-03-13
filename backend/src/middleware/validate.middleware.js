'use strict';
const ApiError = require('../utils/ApiError');

/**
 * Generic Joi schema validator middleware factory.
 *
 * Usage:
 *   router.post('/register', validate(authValidator.register), handler)
 *
 * @param {Joi.Schema} schema
 * @param {'body'|'query'|'params'} source  — defaults to 'body'
 */
const validate = (schema, source = 'body') => (req, _res, next) => {
  const { error, value } = schema.validate(req[source], {
    abortEarly:   false,      // collect all errors at once
    stripUnknown: true,       // drop unknown fields silently (security)
    convert:      true,       // coerce types (string → number etc.)
  });

  if (error) {
    const errors = error.details.map((d) => ({
      field:   d.context?.key || d.path.join('.'),
      message: d.message.replace(/['"]/g, ''),
    }));
    return next(ApiError.badRequest('Validation failed', errors));
  }

  req[source] = value;   // replace with sanitized & coerced value
  next();
};

module.exports = validate;
