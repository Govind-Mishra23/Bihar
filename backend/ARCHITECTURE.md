# BDIRS — Bihar Disaster Intelligence & Response System

## Backend Architecture Reference

---

## 1. Folder Structure

```
backend/
├── nodemon.json
├── package.json
├── .env.example
├── .gitignore
│
└── src/
    ├── config/
    │   ├── index.js          ← Single source of truth for all env vars
    │   ├── roles.js          ← ROLES enum, ROLE_WEIGHT, jurisdiction map
    │   └── database.js       ← Mongoose connect / disconnect / event hooks
    │
    ├── models/               ← Mongoose schemas (data contracts)
    │   ├── User.model.js
    │   ├── Disaster.model.js
    │   ├── Resource.model.js
    │   ├── ReliefCamp.model.js
    │   ├── AuditLog.model.js
    │   └── RiskScore.model.js
    │
    ├── validators/           ← Joi schemas — input shape & sanitisation
    │   ├── auth.validator.js
    │   ├── disaster.validator.js
    │   ├── resource.validator.js
    │   └── reliefCamp.validator.js
    │
    ├── middleware/           ← Express middleware (pure HTTP concern)
    │   ├── auth.middleware.js       → JWT extraction & user hydration
    │   ├── rbac.middleware.js       → Role & jurisdiction enforcement
    │   ├── validate.middleware.js   → Joi schema runner
    │   ├── rateLimiter.middleware.js→ express-rate-limit instances
    │   ├── audit.middleware.js      → Non-blocking AuditLog writer
    │   └── error.middleware.js      → Global 404 + error normaliser
    │
    ├── services/             ← Pure business logic (no req/res)
    │   ├── auth.service.js
    │   ├── disaster.service.js
    │   ├── resource.service.js
    │   ├── reliefCamp.service.js
    │   ├── riskScore.service.js
    │   ├── ai.service.js
    │   └── audit.service.js
    │
    ├── controllers/          ← Thin HTTP adapters (call service → send response)
    │   ├── auth.controller.js
    │   ├── disaster.controller.js
    │   ├── resource.controller.js
    │   ├── reliefCamp.controller.js
    │   ├── riskScore.controller.js
    │   └── admin.controller.js
    │
    ├── routes/               ← Express routers (wire middleware + controller)
    │   ├── index.js          ← Master router
    │   ├── auth.routes.js
    │   ├── disaster.routes.js
    │   ├── resource.routes.js
    │   ├── reliefCamp.routes.js
    │   ├── riskScore.routes.js
    │   └── admin.routes.js
    │
    ├── jobs/
    │   └── riskScore.job.js  ← node-cron: recompute scores every 30 min
    │
    ├── utils/
    │   ├── logger.js         ← Winston (console + rotating file)
    │   ├── ApiError.js       ← Operational error class with factory helpers
    │   ├── ApiResponse.js    ← Standardised response envelope
    │   ├── asyncHandler.js   ← Promise → next(err) adapter
    │   └── tokenUtils.js     ← JWT sign / verify / cookie options
    │
    ├── app.js                ← Express app assembly (middleware order matters)
    └── server.js             ← HTTP server boot + graceful shutdown + cron start
```

---

## 2. Separation of Concerns

| Layer          | File Pattern   | Responsibility                              | What it MUST NOT do           |
| -------------- | -------------- | ------------------------------------------- | ----------------------------- |
| **Config**     | `config/`      | Read env vars once, export typed object     | Touch DB, handle HTTP         |
| **Model**      | `models/`      | Schema definition, indexes, pre-hooks       | Call services or other models |
| **Validator**  | `validators/`  | Define input shapes with Joi                | Know about HTTP req/res       |
| **Middleware** | `middleware/`  | Cross-cutting HTTP concerns                 | Contain business rules        |
| **Service**    | `services/`    | Business logic, DB orchestration            | Read `req`, write `res`       |
| **Controller** | `controllers/` | Parse req → call service → send ApiResponse | Contain business logic        |
| **Route**      | `routes/`      | Wire middleware chain to controller         | Contain logic                 |
| **Job**        | `jobs/`        | Scheduled side-effects                      | Handle HTTP                   |
| **Utils**      | `utils/`       | Pure helpers with no side-effects           | Know about domain models      |

---

## 3. High-Level Data Flow

```
CLIENT REQUEST
      │
      ▼
┌─────────────────────────────────────────────────────────────┐
│                      app.js  (Express)                       │
│                                                               │
│  1. Helmet (security headers)                                │
│  2. CORS (origin whitelist)                                  │
│  3. Body parser (10 kb limit)                                │
│  4. mongoSanitize + xss-clean + hpp                         │
│  5. Compression                                              │
│  6. Morgan request logger                                    │
│  7. Global rate limiter (100 req / 15 min / IP)             │
└──────────────────────┬──────────────────────────────────────┘
                       │ /api/v1/*
                       ▼
┌─────────────────────────────────────────────────────────────┐
│                   routes/index.js                            │
│                                                               │
│  /auth          → auth.routes.js                            │
│  /disasters     → disaster.routes.js                        │
│  /resources     → resource.routes.js                        │
│  /relief-camps  → reliefCamp.routes.js                      │
│  /risk-scores   → riskScore.routes.js                       │
│  /admin         → admin.routes.js                           │
└──────────────────────┬──────────────────────────────────────┘
                       │ Per-route middleware chain
                       ▼
            ┌──────────────────────┐
            │  Route Middleware    │
            │  ─────────────────  │
            │  authLimiter (opt)  │
            │  authenticate       │◄── extracts JWT, attaches req.user
            │  requireRole(X)     │◄── checks ROLE_WEIGHT >= X
            │  requireJurisdiction│◄── checks geographic scope
            │  validate(schema)   │◄── Joi strips & coerces body/query
            │  audit(action)      │◄── intercepts res.json, logs async
            └──────────┬───────────┘
                       │
                       ▼
            ┌──────────────────────┐
            │    Controller        │◄── thin HTTP adapter
            │  asyncHandler wraps  │
            │  service call        │
            └──────────┬───────────┘
                       │
                       ▼
            ┌──────────────────────┐
            │     Service          │◄── business logic
            │  Talks to Models     │
            │  May call AIService  │
            └──────────┬───────────┘
                       │
                       ▼
            ┌──────────────────────┐
            │  MongoDB Atlas       │◄── Mongoose ODM
            │  (via connection     │
            │   pool)              │
            └──────────────────────┘
                       │
              (response path)
                       │
                       ▼
            ┌──────────────────────┐
            │   ApiResponse.ok()   │◄── { success, statusCode, message, data, meta }
            └──────────────────────┘
                       │
                  CLIENT ◄────────

    ─── Error path ──────────────────────────────────────────
    Any throw in controller/service is caught by asyncHandler
    → forwarded to globalErrorHandler via next(err)
    → normalised into ApiError → sent as { success:false, statusCode, message, errors[] }
    ─────────────────────────────────────────────────────────

    ─── Cron path ───────────────────────────────────────────
    riskScore.job.js runs every 30 min
    → calls RiskScoreService.computeForBlock() per active block
    → upserts RiskScore document
    → writes AuditLog with actorRole: 'SYSTEM'
    ─────────────────────────────────────────────────────────

    ─── AI path ─────────────────────────────────────────────
    On POST /disasters: controller fires setImmediate()
    → AIService.classifyDisaster() → Gemini Flash
    → patches Disaster.aiClassification (non-blocking)
    → if Gemini unavailable → fail-open, disaster saved without label
    ─────────────────────────────────────────────────────────
```

---

## 4. Role Access Matrix

| Endpoint                           | PUBLIC | VOLUNTEER | CAMP_MANAGER | FIELD_OFFICER | BLOCK_OFFICER | DISTRICT_OFFICER | STATE_ADMIN |
| ---------------------------------- | :----: | :-------: | :----------: | :-----------: | :-----------: | :--------------: | :---------: |
| `GET /disasters`                   |   ✓    |     ✓     |      ✓       |       ✓       |       ✓       |        ✓         |      ✓      |
| `POST /disasters`                  |   —    |     ✓     |      ✓       |       ✓       |       ✓       |        ✓         |      ✓      |
| `POST /disasters/:id/field-update` |   —    |     —     |      —       |       ✓       |       ✓       |        ✓         |      ✓      |
| `PATCH /disasters/:id/status`      |   —    |     —     |      —       |       —       |       ✓       |        ✓         |      ✓      |
| `GET /resources`                   |   —    |     —     |      —       |       ✓       |       ✓       |        ✓         |      ✓      |
| `POST /resources`                  |   —    |     —     |      —       |       —       |       ✓       |        ✓         |      ✓      |
| `POST /resources/:id/allocate`     |   —    |     —     |      —       |       —       |       ✓       |        ✓         |      ✓      |
| `POST /relief-camps`               |   —    |     —     |      ✓       |       ✓       |       ✓       |        ✓         |      ✓      |
| `POST /relief-camps/:id/check-in`  |   —    |     ✓     |      ✓       |       ✓       |       ✓       |        ✓         |      ✓      |
| `GET /risk-scores/block/:id`       |   —    |     —     |      —       |       —       |       ✓       |        ✓         |      ✓      |
| `GET /risk-scores/top`             |   —    |     —     |      —       |       —       |       —       |        ✓         |      ✓      |
| `GET /admin/audit-logs`            |   —    |     —     |      —       |       —       |       —       |        —         |      ✓      |
| `PATCH /admin/users/:id/role`      |   —    |     —     |      —       |       —       |       —       |        —         |      ✓      |

---

## 5. Production Security Layers

```
Layer 0 — Network
  ├── Nginx reverse proxy (TLS termination, HTTP→HTTPS redirect)
  ├── AWS Security Groups / Azure NSG — only port 443 public
  └── DDoS protection (Cloudflare / AWS Shield)

Layer 1 — Transport
  ├── TLS 1.2+ enforced; TLS 1.0/1.1 disabled
  └── HSTS header (set by Helmet)

Layer 2 — HTTP Headers (Helmet)
  ├── Content-Security-Policy
  ├── X-Frame-Options: DENY
  ├── X-Content-Type-Options: nosniff
  └── Referrer-Policy: no-referrer

Layer 3 — Rate Limiting
  ├── Global: 100 req / 15 min / IP
  ├── Auth endpoints: 10 req / 15 min / IP (failed only)
  └── Report submission: 5 req / 10 min / IP

Layer 4 — Input Sanitisation
  ├── express-mongo-sanitize (NoSQL injection: strips $ and .)
  ├── xss-clean (HTML injection)
  ├── hpp (HTTP parameter pollution)
  └── Joi schema (type coercion + stripUnknown)

Layer 5 — Authentication
  ├── JWT (HS256), 15-min access token + 7-day refresh token
  ├── Refresh token stored in DB — single-use rotation enforced
  ├── Refresh token sent as httpOnly+secure+sameSite=strict cookie
  └── bcrypt (12 rounds) for password storage

Layer 6 — Authorisation
  ├── RBAC middleware: ROLE_WEIGHT hierarchy comparison
  └── Geographic jurisdiction enforcement per role

Layer 7 — Data
  ├── Mongoose schemas: strict mode (reject undeclared fields)
  ├── select: false on sensitive fields (password, refreshToken)
  └── MongoDB Atlas: IP allowlist, VPC peering in production

Layer 8 — Audit Trail
  ├── Every write operation logs to AuditLog (immutable)
  ├── TTL: 2-year retention (auto-deleted by MongoDB TTL index)
  └── Cron job actions logged with actorRole: 'SYSTEM'

Layer 9 — Process
  ├── Graceful shutdown (SIGTERM/SIGINT)
  ├── unhandledRejection + uncaughtException → log + shutdown
  └── NODE_ENV=production disables stack traces in API responses
```

---

## 6. API Response Contract

Every response follows this envelope — clients should program against it:

```json
// Success
{
  "success": true,
  "statusCode": 200,
  "message": "Disasters fetched",
  "data": [ ... ],
  "meta": { "page": 1, "limit": 20, "total": 84, "totalPages": 5 }
}

// Failure
{
  "success": false,
  "statusCode": 422,
  "message": "Validation failed",
  "errors": [
    { "field": "type", "message": "type must be one of FLOOD, EARTHQUAKE ..." }
  ]
}
```

---

## 7. Environment Setup

```bash
# Clone and install
cd backend
cp .env.example .env        # fill in your values
npm install

# Development
npm run dev

# Production
NODE_ENV=production npm start
```

---

## 8. Module Dependencies

```
server.js
  └── app.js
        ├── middleware/* (Helmet, CORS, Morgan, rate limiters)
        └── routes/index.js
              ├── auth.routes.js      → AuthController    → AuthService    → User.model
              ├── disaster.routes.js  → DisasterController→ DisasterService→ Disaster.model
              │                                           └ AIService      → Gemini API
              ├── resource.routes.js  → ResourceController→ ResourceService→ Resource.model
              ├── reliefCamp.routes.js→ ReliefCampCtrl    → ReliefCampSvc  → ReliefCamp.model
              ├── riskScore.routes.js → RiskScoreCtrl     → RiskScoreSvc   → RiskScore.model
              │                                           ├ Disaster.model
              │                                           ├ Resource.model
              │                                           └ ReliefCamp.model
              └── admin.routes.js    → AdminController    → User.model
                                                          └ AuditService   → AuditLog.model
config/index.js ◄──── ALL modules read config from here (never process.env directly)
utils/logger.js ◄──── ALL modules log through here
```
