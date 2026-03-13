# Code Citations

## License: unknown
https://github.com/alexpaper/chat-veloce/blob/9f99d6553f84dce53e34ad6765c27fc62e71c33b/public/js/main.js

```
The full Socket.io integration is already live in the codebase. Here's the complete design reference:

---

## Architecture

```
HTTP Server (Node.js)
    └── Socket.io Server (attached before server.listen)
            ├── JWT auth middleware   → verifies token, attaches socket.user
            ├── joinJurisdictionRooms → auto-joins district/block/role rooms
            └── connection handler   → connected, disconnect, error events
```

---

## 1. Server setup — [src/utils/socket.js](src/utils/socket.js)

The file is a **process-level singleton** — one `Server` instance shared everywhere.

```
socketInit(httpServer)   ← call ONCE in server.js before server.listen()
getIO()                  ← throws if called before init (explicit fail-fast)
tryGetIO()               ← returns null if not yet init (fire-and-forget paths)
```

**Sequence in [src/server.js](src/server.js):**
```javascript
const server = http.createServer(app);
socketInit(server);          // ← before listen, so WS upgrades work from connection 1
server.listen(config.port);
```

---

## 2. JWT auth middleware (connection-level)

Every incoming WebSocket connection passes through `socketAuthMiddleware` before `connection` fires:

```javascript
_io.use(socketAuthMiddleware);   // applied to ALL connections
```

**What it does:**
1. Reads `socket.handshake.auth.token` (Bearer JWT)
2. Calls `verifyAccessToken(token)` — throws on invalid/expired
3. Loads the lean user from MongoDB (checks `isActive`)
4. Attaches `socket.user` — identical shape to `req.user` in HTTP middleware
5. Rejects with `next(new Error('Unauthorized'))` on any failure → client gets `connect_error`

---

## 3. Room auto-join on connection

```
district:<districtId>   all officers scoped to that district
block:<blockId>         block-level officers  
role:<ROLE>             role-wide broadcasts (STATE_ADMIN → all)
```

Rooms are joined in `joinJurisdictionRooms(socket)` which runs synchronously inside the `connection` handler — no client-side `socket.emit('join')` roundtrip needed.

---

## 4. Emitting events — controller pattern

From [src/controllers/report.controller.js](src/controllers/report.controller.js):

```javascript
// Non-blocking helper — all errors caught internally, never surface as HTTP errors
const emitToRoom = (event, payload, room) => {
  try {
    const io = tryGetIO();
    if (!io) return;                    // test env / init race → silently skip
    io.to(room).emit(event, payload);
  } catch (err) {
    logger.error('[ReportController] Socket emission error', { event, error: err.message });
  }
};
```

**`report:new`** — emitted synchronously before `res.json()`:
```javascript
emitToRoom(
  'report:new',
  {
    reportId, district, disasterType,
    severity, geoLocation, reporterRole,
    status, createdAt,
  },
  `district:${report.district}`   // ← only officers in that district receive it
);
```

**`report:ai_processed`** — emitted from `setImmediate` after AI enrichment:
```javascript
emitToRoom('report:ai_processed', { reportId, suggestedType, confidence, urgencyFlags }, `district:${district}`);
```

**`report:status_changed`** — from `updateStatus`:
```javascript
emitToRoom('report:status_changed', { reportId, fromStatus, toStatus, actorRole }, `district:${district}`);
```

---

## 5. Event catalogue

| Event | Direction | Room | When |
|---|---|---|---|
| `report:new` | server → client | `district:<id>` | New report submitted |
| `report:ai_processed` | server → client | `district:<id>` | AI classification done |
| `report:status_changed` | server → client | `district:<id>` | Officer triages a report |
| `report:assigned` | server → client | `district:<id>` | Report assigned to officer |
| `connect_error` | server → client | — | JWT invalid / expired / user inactive |

---

## 6. Client connection example

```javascript
import { io } from 'socket.io-client';

// ── Connect with JWT auth ──────────────────────────────────────────────────
const socket = io('https://api.bdirs.in', {
  auth: { token: localStorage.getItem('accessToken') },
  transports: ['websocket', 'polling'],
  reconnectionAttempts: 5,
  reconnectionDelay: 2000,
});

// ── Lifecycle ────────────────────────────────────────────────────────────────
socket.on('connect', () => {
  console.log
```


## License: unknown
https://github.com/alexpaper/chat-veloce/blob/9f99d6553f84dce53e34ad6765c27fc62e71c33b/public/js/main.js

```
The full Socket.io integration is already live in the codebase. Here's the complete design reference:

---

## Architecture

```
HTTP Server (Node.js)
    └── Socket.io Server (attached before server.listen)
            ├── JWT auth middleware   → verifies token, attaches socket.user
            ├── joinJurisdictionRooms → auto-joins district/block/role rooms
            └── connection handler   → connected, disconnect, error events
```

---

## 1. Server setup — [src/utils/socket.js](src/utils/socket.js)

The file is a **process-level singleton** — one `Server` instance shared everywhere.

```
socketInit(httpServer)   ← call ONCE in server.js before server.listen()
getIO()                  ← throws if called before init (explicit fail-fast)
tryGetIO()               ← returns null if not yet init (fire-and-forget paths)
```

**Sequence in [src/server.js](src/server.js):**
```javascript
const server = http.createServer(app);
socketInit(server);          // ← before listen, so WS upgrades work from connection 1
server.listen(config.port);
```

---

## 2. JWT auth middleware (connection-level)

Every incoming WebSocket connection passes through `socketAuthMiddleware` before `connection` fires:

```javascript
_io.use(socketAuthMiddleware);   // applied to ALL connections
```

**What it does:**
1. Reads `socket.handshake.auth.token` (Bearer JWT)
2. Calls `verifyAccessToken(token)` — throws on invalid/expired
3. Loads the lean user from MongoDB (checks `isActive`)
4. Attaches `socket.user` — identical shape to `req.user` in HTTP middleware
5. Rejects with `next(new Error('Unauthorized'))` on any failure → client gets `connect_error`

---

## 3. Room auto-join on connection

```
district:<districtId>   all officers scoped to that district
block:<blockId>         block-level officers  
role:<ROLE>             role-wide broadcasts (STATE_ADMIN → all)
```

Rooms are joined in `joinJurisdictionRooms(socket)` which runs synchronously inside the `connection` handler — no client-side `socket.emit('join')` roundtrip needed.

---

## 4. Emitting events — controller pattern

From [src/controllers/report.controller.js](src/controllers/report.controller.js):

```javascript
// Non-blocking helper — all errors caught internally, never surface as HTTP errors
const emitToRoom = (event, payload, room) => {
  try {
    const io = tryGetIO();
    if (!io) return;                    // test env / init race → silently skip
    io.to(room).emit(event, payload);
  } catch (err) {
    logger.error('[ReportController] Socket emission error', { event, error: err.message });
  }
};
```

**`report:new`** — emitted synchronously before `res.json()`:
```javascript
emitToRoom(
  'report:new',
  {
    reportId, district, disasterType,
    severity, geoLocation, reporterRole,
    status, createdAt,
  },
  `district:${report.district}`   // ← only officers in that district receive it
);
```

**`report:ai_processed`** — emitted from `setImmediate` after AI enrichment:
```javascript
emitToRoom('report:ai_processed', { reportId, suggestedType, confidence, urgencyFlags }, `district:${district}`);
```

**`report:status_changed`** — from `updateStatus`:
```javascript
emitToRoom('report:status_changed', { reportId, fromStatus, toStatus, actorRole }, `district:${district}`);
```

---

## 5. Event catalogue

| Event | Direction | Room | When |
|---|---|---|---|
| `report:new` | server → client | `district:<id>` | New report submitted |
| `report:ai_processed` | server → client | `district:<id>` | AI classification done |
| `report:status_changed` | server → client | `district:<id>` | Officer triages a report |
| `report:assigned` | server → client | `district:<id>` | Report assigned to officer |
| `connect_error` | server → client | — | JWT invalid / expired / user inactive |

---

## 6. Client connection example

```javascript
import { io } from 'socket.io-client';

// ── Connect with JWT auth ──────────────────────────────────────────────────
const socket = io('https://api.bdirs.in', {
  auth: { token: localStorage.getItem('accessToken') },
  transports: ['websocket', 'polling'],
  reconnectionAttempts: 5,
  reconnectionDelay: 2000,
});

// ── Lifecycle ────────────────────────────────────────────────────────────────
socket.on('connect', () => {
  console.log
```


## License: unknown
https://github.com/alexpaper/chat-veloce/blob/9f99d6553f84dce53e34ad6765c27fc62e71c33b/public/js/main.js

```
The full Socket.io integration is already live in the codebase. Here's the complete design reference:

---

## Architecture

```
HTTP Server (Node.js)
    └── Socket.io Server (attached before server.listen)
            ├── JWT auth middleware   → verifies token, attaches socket.user
            ├── joinJurisdictionRooms → auto-joins district/block/role rooms
            └── connection handler   → connected, disconnect, error events
```

---

## 1. Server setup — [src/utils/socket.js](src/utils/socket.js)

The file is a **process-level singleton** — one `Server` instance shared everywhere.

```
socketInit(httpServer)   ← call ONCE in server.js before server.listen()
getIO()                  ← throws if called before init (explicit fail-fast)
tryGetIO()               ← returns null if not yet init (fire-and-forget paths)
```

**Sequence in [src/server.js](src/server.js):**
```javascript
const server = http.createServer(app);
socketInit(server);          // ← before listen, so WS upgrades work from connection 1
server.listen(config.port);
```

---

## 2. JWT auth middleware (connection-level)

Every incoming WebSocket connection passes through `socketAuthMiddleware` before `connection` fires:

```javascript
_io.use(socketAuthMiddleware);   // applied to ALL connections
```

**What it does:**
1. Reads `socket.handshake.auth.token` (Bearer JWT)
2. Calls `verifyAccessToken(token)` — throws on invalid/expired
3. Loads the lean user from MongoDB (checks `isActive`)
4. Attaches `socket.user` — identical shape to `req.user` in HTTP middleware
5. Rejects with `next(new Error('Unauthorized'))` on any failure → client gets `connect_error`

---

## 3. Room auto-join on connection

```
district:<districtId>   all officers scoped to that district
block:<blockId>         block-level officers  
role:<ROLE>             role-wide broadcasts (STATE_ADMIN → all)
```

Rooms are joined in `joinJurisdictionRooms(socket)` which runs synchronously inside the `connection` handler — no client-side `socket.emit('join')` roundtrip needed.

---

## 4. Emitting events — controller pattern

From [src/controllers/report.controller.js](src/controllers/report.controller.js):

```javascript
// Non-blocking helper — all errors caught internally, never surface as HTTP errors
const emitToRoom = (event, payload, room) => {
  try {
    const io = tryGetIO();
    if (!io) return;                    // test env / init race → silently skip
    io.to(room).emit(event, payload);
  } catch (err) {
    logger.error('[ReportController] Socket emission error', { event, error: err.message });
  }
};
```

**`report:new`** — emitted synchronously before `res.json()`:
```javascript
emitToRoom(
  'report:new',
  {
    reportId, district, disasterType,
    severity, geoLocation, reporterRole,
    status, createdAt,
  },
  `district:${report.district}`   // ← only officers in that district receive it
);
```

**`report:ai_processed`** — emitted from `setImmediate` after AI enrichment:
```javascript
emitToRoom('report:ai_processed', { reportId, suggestedType, confidence, urgencyFlags }, `district:${district}`);
```

**`report:status_changed`** — from `updateStatus`:
```javascript
emitToRoom('report:status_changed', { reportId, fromStatus, toStatus, actorRole }, `district:${district}`);
```

---

## 5. Event catalogue

| Event | Direction | Room | When |
|---|---|---|---|
| `report:new` | server → client | `district:<id>` | New report submitted |
| `report:ai_processed` | server → client | `district:<id>` | AI classification done |
| `report:status_changed` | server → client | `district:<id>` | Officer triages a report |
| `report:assigned` | server → client | `district:<id>` | Report assigned to officer |
| `connect_error` | server → client | — | JWT invalid / expired / user inactive |

---

## 6. Client connection example

```javascript
import { io } from 'socket.io-client';

// ── Connect with JWT auth ──────────────────────────────────────────────────
const socket = io('https://api.bdirs.in', {
  auth: { token: localStorage.getItem('accessToken') },
  transports: ['websocket', 'polling'],
  reconnectionAttempts: 5,
  reconnectionDelay: 2000,
});

// ── Lifecycle ────────────────────────────────────────────────────────────────
socket.on('connect', () => {
  console.log
```

