# CollabCode Security Map

A map of the attack surface, written to prepare for a security review. It describes the code as it stands at commit `fcd9dfb` on `main`. No code was changed.

All paths are relative to the repository root. Line numbers are approximate and point to the relevant block.

> **Updated after the secrets audit.** These items are now fixed: `JWT_ACCESS_SECRET` no longer has a hardcoded fallback, and the server refuses to start without a private value of at least 32 characters. The reset token is no longer logged outside development. `.gitignore` covers every `.env*` file. Vite exposes only `VITE_` variables. Sections 3 and 6 below describe the code before those fixes.

---

## 1. Tech stack

The project has three parts. A React single-page app (`client/`) talks to an Express REST API and a Socket.IO server (`server/`). Both share contract files in `shared/contracts/`. Data is stored in MongoDB through Mongoose.

### Frontend: `client/package.json`
| Component | Version (semver range) |
|---|---|
| React / React DOM | ^18.3.1 |
| React Router DOM | ^7.1.5 (`client/src/app/router.jsx`) |
| Vite (dev server and build) | ^6.1.0 (`client/vite.config.js`) |
| Axios (HTTP client) | ^1.7.9 (`client/src/services/apiClient.js`) |
| socket.io-client | ^4.8.1 (`client/src/collaboration/socket.js`) |
| Monaco editor / @monaco-editor/react | ^0.52.2 / ^4.7.0 (`client/src/components/Editor/MonacoEditor.jsx`) |
| Yjs, y-monaco, y-protocols (CRDT collaboration) | ^13.6.27, ^0.1.6, ^1.0.7 (`client/src/collaboration/provider.js`) |
| diff | ^7.0.0 (`client/src/components/DiffViewer/DiffViewer.jsx`) |
| Tailwind CSS / PostCSS / Autoprefixer | ^3.4.17 / ^8.5.1 / ^10.4.20 |

### Backend: `server/package.json`
| Component | Version |
|---|---|
| Node.js runtime | not pinned (no `engines` field). Uses `node --watch` and `node --test` |
| Express | ^4.21.2 (`server/src/app.js`) |
| Socket.IO | ^4.8.1 (`server/src/config/socket.js`) |
| Mongoose | ^8.9.5 (`server/src/config/database.js`) |
| jsonwebtoken | ^9.0.2 (`server/src/utils/token.js`) |
| bcryptjs | ^3.0.3 (`server/src/modules/auth/auth.service.js`) |
| helmet | ^8.3.0 (`server/src/app.js:18`) |
| cors | ^2.8.5 (`server/src/app.js:21`) |
| cookie-parser | ^1.4.7 (`server/src/app.js:26`) |
| express-rate-limit | ^8.7.5 (`server/src/middleware/rateLimit.js`) |
| dotenv | ^16.4.7 (`server/src/config/env.js`) |
| yjs | ^13.6.27 (`server/src/collaboration/documentManager.js`) |
| Dev/test: mongodb-memory-server, supertest, socket.io-client | ^10.1.3, ^7.0.0, ^4.8.4 |

### Database
- **MongoDB via Mongoose.** Connection logic is in `server/src/config/database.js`.
  - Uses `MONGODB_URI` if it is set. A failed connection is fatal; there is no silent fallback (`database.js:38-54`).
  - If `MONGODB_URI` is not set, it falls back to an **ephemeral in-memory MongoDB** (`database.js:56-69`). This means `mongodb-memory-server`, a devDependency, is needed at runtime in that case.
  - Tests use `TEST_MONGODB_URI` or an in-memory server (`database.js:15-34`).
- Models are in `server/src/models/`: `User`, `Session`, `Workspace`, `Membership`, `Invitation`, `File`, `Revision`, `DocumentSnapshot`, `Comment`, `Message`, `Execution`.

### Code execution runtime
- **Browser mode (default, `VITE_EXECUTION_MODE`)**: the client runs code itself (`client/src/services/browserRunner.js`) in `client/src/sandbox/runner.html`, loaded via `srcdoc` into `<iframe sandbox="allow-scripts">`. The opaque origin keeps the program away from the app's cookies, storage, DOM and in-memory access token; the page's CSP allows network access only to `cdn.jsdelivr.net` (Pyodide). The program runs in a Web Worker that the runner terminates on timeout (5 s), output over 64 KB, or Stop. The backend executions API isn't called in this mode.
- **Server mode**: **Docker** is used as the sandbox for running user code (`server/src/modules/executions/sandbox.js`). The images are `node:22-alpine` and `python:3.12-alpine` (`server/src/config/env.js:54-55`).
- The `unsafe-local` mode runs code directly on the host with `child_process.spawn`. It is refused when `NODE_ENV=production` (`sandbox.js:43-49`), and it is the default when `NODE_ENV=test` (`env.js:52-53`).

---

## 2. Entry points

### 2a. HTTP server bootstrap
- `server/src/server.js`: creates the HTTP server, connects to the database, attaches Socket.IO, and listens on `PORT`.
- `server/src/app.js`: the middleware chain is helmet → cors(`CLIENT_URL`, credentials) → cookieParser → `express.json`/`urlencoded` (10 MB limit) → requestId → `/api/v1` router → 404 → errorHandler.
- `server/src/routes/index.js`: mounts every module under `/api/v1`.

### 2b. REST API routes (all prefixed with `/api/v1`)

**Key:** Auth = `authenticate` (Bearer JWT). Role = `authorizeWorkspace(role)`, where member < admin < owner (`server/src/middleware/authorize.js`).

#### Public or system
| Method | Path | Guard | File |
|---|---|---|---|
| GET | `/health` | none | `server/src/routes/index.js:9` |

#### Auth: `server/src/modules/auth/auth.routes.js`
| Method | Path | Guard | Handler |
|---|---|---|---|
| POST | `/auth/register` | `authIpLimiter` | `auth.controller.js:6` |
| POST | `/auth/login` | `authIpLimiter`, `loginLimiter` | `auth.controller.js:32` |
| POST | `/auth/refresh` | none (refresh cookie) | `auth.controller.js:56` |
| POST | `/auth/logout` | none (refresh cookie) | `auth.controller.js:74` |
| GET | `/auth/me` | Auth | `auth.controller.js:87` |
| POST | `/auth/forgot-password` | `authIpLimiter` | `auth.controller.js:96` |
| POST | `/auth/reset-password` | `authIpLimiter` | `auth.controller.js:106` |

#### Users: `server/src/modules/users/users.routes.js` (all routes use Auth)
| Method | Path | Handler |
|---|---|---|
| PATCH | `/users/me` | `users.controller.js` → `users.service.js:8` (name, avatarUrl) |
| PATCH | `/users/me/password` | `users.service.js:44` |
| GET | `/users/me/sessions` | `users.controller.js` |
| DELETE | `/users/me/sessions/:sessionId` | `users.controller.js:40` |

#### Invitations for the current user: `server/src/routes/index.js:23-27` (Auth)
| Method | Path | Handler |
|---|---|---|
| GET | `/invitations` | `workspaces.controller.listMyInvitations` |
| POST | `/invitations/:invitationId/accept` | `workspaces.controller.acceptInvitation` (around line 136) |
| POST | `/invitations/:invitationId/decline` | `workspaces.controller.declineInvitation` (around line 156) |

#### Workspaces: `server/src/modules/workspaces/workspaces.routes.js` (all routes use Auth)
| Method | Path | Role | Handler |
|---|---|---|---|
| GET | `/workspaces` | none | `list` |
| POST | `/workspaces` | none | `create` (name, description, template) |
| GET | `/workspaces/:workspaceId` | member | `getById` |
| PATCH | `/workspaces/:workspaceId` | admin | `update` |
| DELETE | `/workspaces/:workspaceId` | owner | `delete` |
| GET | `/workspaces/:workspaceId/members` | member | `getMembers` |
| POST | `/workspaces/:workspaceId/invitations` | admin | `createInvitation` (email, role) |
| POST | `/workspaces/:workspaceId/leave` | member | `leaveWorkspace` |
| PATCH | `/workspaces/:workspaceId/members/:userId` | admin | `updateMemberRole` (role) |
| DELETE | `/workspaces/:workspaceId/members/:userId` | admin | `removeMember` |
| GET | `/workspaces/:workspaceId/messages` | member | handler written inline in the routes file, lines 31-61 (`before`, `limit` query) |

#### Files: `server/src/modules/files/files.routes.js` (Auth + member)
| Method | Path | Handler |
|---|---|---|
| GET | `/workspaces/:workspaceId/files` | `list` |
| POST | `/workspaces/:workspaceId/files` | `create` (name, type, parentId, language, content) |
| GET | `/workspaces/:workspaceId/files/:fileId` | `getById` |
| PATCH | `/workspaces/:workspaceId/files/:fileId` | `update` (name, parentId) |
| DELETE | `/workspaces/:workspaceId/files/:fileId` | `delete` |
| POST | `/workspaces/:workspaceId/files/:fileId/duplicate` | `duplicate` (name) |

#### Revisions: `server/src/modules/revisions/revisions.routes.js` (Auth + member)
| Method | Path | Extra role | Handler |
|---|---|---|---|
| GET | `/workspaces/:workspaceId/revisions/compare` | none | `compare` (`from`, `to` query) |
| GET | `/workspaces/:workspaceId/revisions` | none | `list` |
| POST | `/workspaces/:workspaceId/revisions` | none | `create` (message) |
| GET | `/workspaces/:workspaceId/revisions/:revisionId` | none | `getById` |
| POST | `/workspaces/:workspaceId/revisions/:revisionId/restore` | admin | `restore` (expectedVersion) |

#### Comments: `server/src/modules/comments/comments.routes.js` (Auth + member)
| Method | Path | Handler |
|---|---|---|
| GET | `/workspaces/:workspaceId/comments` | `list` (fileId, status, page, limit) |
| POST | `/workspaces/:workspaceId/comments` | `create` (fileId, body, anchor) |
| POST | `/workspaces/:workspaceId/comments/:commentId/replies` | `reply` (body) |
| PATCH | `/workspaces/:workspaceId/comments/:commentId` | `update` (body) |
| POST | `/workspaces/:workspaceId/comments/:commentId/resolve` | `resolve` |
| POST | `/workspaces/:workspaceId/comments/:commentId/reopen` | `reopen` |
| DELETE | `/workspaces/:workspaceId/comments/:commentId` | `delete` (checks author or role in `comments.service.js`) |

#### Executions: `server/src/modules/executions/executions.routes.js` (Auth + member)
| Method | Path | Handler |
|---|---|---|
| POST | `/workspaces/:workspaceId/executions` | `submit` (fileId, language, stdin). Runs the stored file content in a sandbox (`executions.service.js:51`, `sandbox.js:112`) |
| GET | `/workspaces/:workspaceId/executions/:executionId` | `getById` |
| POST | `/workspaces/:workspaceId/executions/:executionId/cancel` | `cancel` |

### 2c. WebSocket (Socket.IO) handlers
Setup is in `server/src/config/socket.js` (CORS set to `CLIENT_URL`, websocket and polling transports). Authentication middleware and the connection lifecycle are in `server/src/socket/index.js`. Event names are defined in `shared/contracts/socketEvents.js`.

| Client → server event | Authorization check | File |
|---|---|---|
| *connection handshake* | JWT from `handshake.auth.token` or the `Authorization` header (`socket/index.js:12-33`). The socket auto-joins the `user:<id>` room | `server/src/socket/index.js` |
| `workspace:join` | Membership lookup | `server/src/socket/handlers/workspace.handler.js:8` |
| `workspace:leave` | none needed | `workspace.handler.js:57` |
| `presence:update` | Must already be in the workspace room; status and cursor are sanitized | `server/src/socket/handlers/presence.handler.js:6` |
| `document:join` | Membership lookup + file belongs to the workspace | `server/src/socket/handlers/document.handler.js:20` |
| `document:leave` | none needed | `document.handler.js:62` |
| `document:sync` | Must already be in the document room. Raw Yjs binary update is applied on the server | `document.handler.js:75` → `server/src/collaboration/documentManager.js` |
| `chat:send` | Membership lookup | `server/src/socket/handlers/chat.handler.js:6` |
| `disconnecting` / `disconnect` | cleanup only | `server/src/socket/index.js:48-67` |

Server → client broadcasts are emitted from controllers using `req.app.get('io')`. These are file, comment, execution, invitation and member events (`server/src/server.js:17`, plus the `*.controller.js` files and `executions.service.js`).

### 2d. Background jobs and cron
These are defined but **never scheduled**. Nothing calls `startSessionCleanupJob` or `startSnapshotJob`, as a grep across `server/src` confirmed.
- `server/src/jobs/cleanupExpiredSessions.js`: deletes expired sessions, and revoked sessions older than 24 hours.
- `server/src/jobs/revisionSnapshots.js`: flushes in-memory Yjs documents to MongoDB.

Debounced persistence of live documents happens inside `server/src/collaboration/documentManager.js` and `documentPersistence.js`.

The in-memory rate limiter `server/src/middleware/rateLimiter.js` (`createRateLimiter`) is also defined but never mounted anywhere.

### 2e. Webhooks and server actions
- **None.** There are no webhook receivers and no framework server actions. The app is a plain Express + Vite SPA.

### 2f. Frontend pages: `client/src/app/router.jsx`
| Route | Access | Component |
|---|---|---|
| `/` | public | `client/src/pages/Landing/LandingPage.jsx` |
| `/login`, `/register` | public only | `client/src/pages/Auth/LoginPage.jsx`, `RegisterPage.jsx` |
| `/forgot-password` | public | `client/src/pages/Auth/ForgotPasswordPage.jsx` |
| `/reset-password/:token` | public (token in URL path) | `client/src/pages/Auth/ResetPasswordPage.jsx` |
| `/dashboard`, `/workspaces/new` | protected | `client/src/pages/Dashboard/DashboardPage.jsx` |
| `/workspaces/:workspaceId` | protected | `client/src/pages/WorkspaceOverview/WorkspaceOverviewPage.jsx` |
| `/workspaces/:workspaceId/editor` | protected | `client/src/pages/WorkspaceEditor/WorkspaceEditorPage.jsx` |
| `/workspaces/:workspaceId/history[/:revisionId]` | protected | `client/src/pages/RevisionHistory/RevisionHistoryPage.jsx` |
| `/workspaces/:workspaceId/settings` | protected | `client/src/pages/WorkspaceSettings/WorkspaceSettingsPage.jsx` |
| `/invitations` | protected | `client/src/pages/Invitations/InvitationsPage.jsx` |
| `/profile` | protected | `client/src/pages/Profile/ProfilePage.jsx` |
| `/settings/account` | protected | `client/src/pages/AccountSettings/AccountSettingsPage.jsx` |

The `ProtectedRoute` and `PublicOnlyRoute` guards (`router.jsx`) affect the UI only. Real enforcement happens on the server.

---

## 3. Authentication and sessions

### Credentials
- **Password hashing:** bcrypt, cost 10 (`server/src/modules/auth/auth.service.js:27`, `:197`; `server/src/modules/users/users.service.js`).
- **Registration and login:** `auth.service.js:12-93`. Inputs are validated by `shared/contracts/apiSchemas.js` (`validateRegistration`, `validateLogin`) plus type checks. Login returns the same generic "Invalid email or password." message for both failure cases (`auth.service.js:64-71`). Registration does reveal whether an email already exists (409, `auth.service.js:23-25`).
- **Brute-force protection:** `server/src/middleware/rateLimit.js`. `loginLimiter` allows 5 failed attempts per IP+email in 15 minutes. `authIpLimiter` allows 100 requests per IP in 15 minutes. Both rely on `TRUST_PROXY` (`server/src/app.js:15`) to see real client IPs.

### Tokens
- **Access token:** a JWT signed with HS256 (the jsonwebtoken default) using `JWT_ACCESS_SECRET`, with a TTL of `JWT_ACCESS_TTL` (default `15m`). Payload: `id, email, name, avatarUrl` (`server/src/utils/token.js:5-18`).
  - Verified in `token.js:20-26` (`jwt.verify` with no `algorithms` option).
  - HTTP: `Authorization: Bearer <jwt>` (`server/src/middleware/authenticate.js`).
  - WebSocket: `handshake.auth.token` or the `Authorization` header (`server/src/socket/index.js:12-33`).
  - Because the JWT is stateless, revoking a session does not invalidate an access token that has already been issued. It stays valid until it expires.
  - **Hardcoded fallback secret:** `JWT_ACCESS_SECRET` defaults to `'dev_collabcode_jwt_access_secret_32chars!'` when the variable is not set (`server/src/config/env.js:39`). Nothing prevents this default from being used in production.
- **Refresh token:** 40 random bytes as hex (`token.js:28-30`). Only its SHA-256 hash is stored, in the `Session` model (`server/src/models/Session.js`, `auth.service.js:36-47`).
  - Stored in the client as an **httpOnly cookie** named `refreshToken`. `secure` comes from `COOKIE_SECURE` (default false). `sameSite` comes from `COOKIE_SAME_SITE` (default `lax`). Max age is `REFRESH_TOKEN_TTL_DAYS` (default 7) (`token.js:36-43`).
  - **Rotation** happens on every `/auth/refresh` call (`auth.service.js:95-132`). If a revoked or expired session is presented, all of that user's sessions are revoked (`auth.service.js:107-111`).
  - Logout revokes the session (`auth.service.js:134-140`). Users can list and revoke their own sessions (`server/src/modules/users/users.routes.js`).
- **Password reset:** 32 random bytes; the SHA-256 hash is stored on the `User` with a 1-hour expiry (`auth.service.js:150-170`). A successful reset revokes all sessions (`auth.service.js:203`).
  - **The plaintext reset token is written to the server log** (`auth.service.js:164`) instead of being emailed, because no email service is wired up.
  - The client receives the token as a URL path segment: `/reset-password/:token` (`client/src/app/router.jsx`).

### Client-side token handling
- The access token is kept **in memory only** (`client/src/services/apiClient.js:4-17`). `localStorage` holds only a `has_session` flag (`apiClient.js:9-11`, `client/src/context/AuthContext.jsx:66`).
- Requests that get a 401 trigger one shared refresh call, after which the original request is retried (`apiClient.js:49-110`).
- Axios sends requests with `withCredentials: true` so the refresh cookie is included (`apiClient.js:27-33`).
- The socket supplies a fresh token on every reconnect (`client/src/collaboration/socket.js:16`).

### Authorization
- `server/src/middleware/authorize.js`: `authorizeWorkspace(role)` loads the workspace by `:workspaceId`, finds the caller's `Membership`, and compares role levels (member 1 < admin 2 < owner 3).
- Nested routers use `mergeParams: true` so that `:workspaceId` is visible to them (files, revisions, comments and executions routes).
- Resource lookups inside services are scoped by `workspaceId`, for example `File.findOne({ _id: fileId, workspaceId })` in `executions.service.js:68` and `document.handler.js:36`.
- Socket handlers re-check membership themselves (section 2c). Room membership is used as the authorization check for `document:sync` and `presence:update`.
- **Other places to verify** during the review: role-change and remove-member logic (an admin acting on the owner or on another admin), invitation acceptance (the invitee's email must match the caller), and comment edit/delete ownership. These live in `server/src/modules/workspaces/workspaces.service.js` and `server/src/modules/comments/comments.service.js`.

### Transport and HTTP headers
- Helmet sets a strict CSP (`default-src 'none'`, `frame-ancestors 'none'`) on API responses (`server/src/app.js:18`).
- CORS allows a single origin, `CLIENT_URL`, with credentials (`server/src/app.js:21-24`, `server/src/config/socket.js:6-9`).
- The SPA's own CSP is not configured in this repo. It would come from whichever host serves `client/dist` (`client/index.html`).

---

## 4. Where user input enters the system

### HTTP request bodies, queries and params
| Input | Where it is read | Where it ends up |
|---|---|---|
| `name, email, password, confirmPassword` | `server/src/modules/auth/auth.controller.js:8` | `auth.service.js:12` → `User` |
| `email, password` | `auth.controller.js:34`; also `server/src/middleware/rateLimit.js:26` (limiter key) | `auth.service.js:56` (`User.findOne({email})`) |
| `refreshToken` cookie | `auth.controller.js:58`, `:76` | hashed → `Session.findOne` |
| `User-Agent` header, `req.ip` | `auth.controller.js:9-10`, `:35-36`, `:59-60` | stored on `Session` (`deviceInfo`, `ipAddress`) and shown in the session list |
| `email` (forgot password) | `auth.controller.js:98` | `auth.service.js:150` |
| `token, password, confirmPassword` (reset) | `auth.controller.js:108` | `auth.service.js:172` |
| `Authorization` header | `server/src/middleware/authenticate.js:6` | `jwt.verify` |
| `x-request-id` header | `server/src/middleware/requestId.js:4` | echoed back in the response header and in error bodies (`errorHandler.js:53`) |
| `name, avatarUrl` | `server/src/modules/users/users.controller.js:7` | `users.service.js:8`. avatarUrl must be http(s) and at most 2048 characters. It is **embedded in the JWT** and rendered in other users' browsers |
| `currentPassword, newPassword, confirmPassword` | `users.controller.js:17` | `users.service.js:44` |
| `:sessionId` | `users.controller.js:40` | session revoke |
| `name, description, template` | `server/src/modules/workspaces/workspaces.controller.js:56` | `workspaces.service.js:42` |
| `name, description` (update) | `workspaces.controller.js:75` | `updateWorkspace` |
| `email, role` (invite) | `workspaces.controller.js:103` | `Invitation` |
| `:invitationId` | `workspaces.controller.js:136`, `:156` | accept or decline |
| `role` (member update), `:userId` | `workspaces.controller.js:175-193` | `Membership` |
| `page, limit` | `workspaces.controller.js:46`; `revisions.controller.js:9`; `comments.controller.js:9` | pagination |
| `before, limit` | `server/src/modules/workspaces/workspaces.routes.js:34` | `Message.findById(before)`, `.limit()` |
| `name, type, parentId, language, content` | `server/src/modules/files/files.controller.js:26` | `files.service.js` → `File` |
| `name, parentId` (rename/move) | `files.controller.js:49` | `updateFile` |
| `name` (duplicate) | `files.controller.js:91` | `duplicateFile` |
| `from, to` | `server/src/modules/revisions/revisions.controller.js:19` | `compareRevisions` |
| `message` | `revisions.controller.js:44` | `Revision` |
| `expectedVersion` | `revisions.controller.js:54` | `restoreRevision` |
| `fileId, status, page, limit` (query) | `server/src/modules/comments/comments.controller.js:9` | `listComments` |
| `fileId, body, anchor` | `comments.controller.js:24` | `Comment` |
| `body` (reply/update) | `comments.controller.js:45`, `:66` | `Comment` |
| `fileId, language, stdin` | `server/src/modules/executions/executions.controller.js:7` | `executions.service.js:51`. **The file content is executed as code** (`sandbox.js:112`), and `stdin` is piped to the process (`executions.service.js:200-204`) |
| `:workspaceId, :fileId, :commentId, :revisionId, :executionId` | route params throughout section 2b | Mongoose `findById` / `findOne`. Malformed values become a 400 through `CastError` (`errorHandler.js:17`) |

Body parsers accept JSON and urlencoded data with `extended: true`, up to 10 MB (`server/src/app.js:27-28`). Values arrive as untyped objects, so any field passed straight into a Mongo filter could carry operators such as `{ "$ne": ... }`. Fields that go into queries without an explicit `typeof` check deserve a look during the review: `workspaceId` in socket handlers, `before`, `fileId` in the comments query, and `from`/`to`.

### WebSocket payloads (untrusted objects)
| Event | Fields | File |
|---|---|---|
| handshake | `auth.token`, `Authorization` header | `server/src/socket/index.js:13-14` |
| `workspace:join` / `leave` | `workspaceId` | `server/src/socket/handlers/workspace.handler.js:10`, `:59` |
| `presence:update` | `workspaceId, activeFileId, status, cursor` | `server/src/socket/handlers/presence.handler.js:8` (`activeFileId` is stored and broadcast without sanitization) |
| `document:join` / `leave` | `workspaceId, fileId` | `server/src/socket/handlers/document.handler.js:22`, `:64` |
| `document:sync` | `workspaceId, fileId, update` (base64 or binary Yjs update) | `document.handler.js:77` → `Y.applyUpdate` in `server/src/collaboration/documentManager.js` |
| `chat:send` | `workspaceId, clientMessageId, body` | `server/src/socket/handlers/chat.handler.js:8` |

### Client-side rendering sinks for user-controlled data
- `client/src/components/Editor/MonacoEditor.jsx:76` uses **`innerHTML`** to build remote cursor labels from a collaborator's `name` and `avatarUrl`. Values are passed through `escapeHtml` (line 12) and `safeImageUrl`. The collaborator `color` is interpolated into `style` without escaping; it comes from `client/src/utils/collabColors.js`.
- `<img src={avatarUrl}>` renders arbitrary http(s) URLs chosen by other users (`client/src/components/common/Avatar.jsx:25` and the call sites listed by grep). Whoever controls the avatar host can see viewers' IPs.
- No `dangerouslySetInnerHTML`, `eval` or `new Function` calls were found in `client/src` or `server/src`.
- `localStorage` is read in `client/src/context/InvitationsContext.jsx:15` (`JSON.parse` of dismissed IDs) and `client/src/context/ThemeContext.jsx:13`.

---

## 5. External services

| Service | Status | Where |
|---|---|---|
| **MongoDB** | Required (or ephemeral in-memory) | `server/src/config/database.js`, `MONGODB_URI` |
| **Pyodide** via `cdn.jsdelivr.net` | Loaded by the browser runner for Python (browser mode) | `client/src/sandbox/runner.html` (`PYODIDE_INDEX`) |
| **Docker Engine** (local daemon via the `docker` CLI) | Required to run code in server mode | `server/src/modules/executions/sandbox.js:43-73` (`docker version`), `:141` (`docker run`), `:145` (`docker rm -f`). Uses `execFile` and `spawn` with argument arrays, not a shell |
| Docker images `node:22-alpine`, `python:3.12-alpine` | Must be pulled ahead of time (`--pull never`) | `server/src/config/env.js:54-55`, `sandbox.js:84` |
| Python / Node interpreters on the host | Only in `unsafe-local` mode (dev and tests) | `sandbox.js:124-135` |
| **Redis** | Configured but **not used** | `REDIS_URL` in `server/src/config/env.js:38`; no consumer anywhere |
| **External execution service** | Configured but **not implemented**; only logs a warning | `EXECUTION_SERVICE_URL`, `EXECUTION_SERVICE_SECRET` in `env.js:47-48`; `executions.service.js:116-119` |
| **Email** | **None.** Password reset tokens are logged to the console | `server/src/modules/auth/auth.service.js:163-164`; `PASSWORD_RESET_BASE_URL` in `env.js:44` is unused |
| Payments | None | n/a |
| AI / LLM APIs | None | n/a |
| Object or file storage (S3 etc.) | None. File contents are stored in MongoDB (`server/src/models/File.js`) | n/a |
| Third-party image hosts | Indirectly, through user-supplied `avatarUrl` loaded by viewers' browsers | `server/src/modules/users/users.service.js:21-37`, `client/src/components/common/Avatar.jsx` |
| Google Fonts / CDNs | Check `client/index.html` and `client/src/styles/globals.css` for any remote font or asset loads | `client/index.html` |

---

## 6. Secrets and environment variables

### Server: loaded in `server/src/config/env.js`
`dotenv` loads the first file it finds among `server/.env`, `<cwd>/server/.env`, `<cwd>/.env` and `<repo>/../.env`, using `override: true` (`env.js:6-26`). The template is `server/.env.example`.

| Variable | Sensitivity | Default when unset | Read at |
|---|---|---|---|
| `JWT_ACCESS_SECRET` | **Secret** | `'dev_collabcode_jwt_access_secret_32chars!'` (hardcoded) | `env.js:39` → `server/src/utils/token.js:13`, `:22` |
| `MONGODB_URI` | **Secret** (may contain credentials) | `''` → in-memory database | `env.js:37` → `server/src/config/database.js:36`. Credentials are masked in logs (`database.js:40`, `:52`) |
| `EXECUTION_SERVICE_SECRET` | Secret | `''` | `env.js:48` (unused) |
| `REDIS_URL` | Secret if it contains credentials | `''` | `env.js:38` (unused) |
| `TEST_MONGODB_URI` | Secret (tests only) | none | `server/src/config/database.js:16` (reads `process.env` directly) |
| `NODE_ENV` | Config. Controls the production guard on `unsafe-local` | `development` | `env.js:34`; `database.js:11`; `sandbox.js:45` |
| `PORT` | Config | `5000` | `env.js:35` → `server/src/server.js:19` |
| `CLIENT_URL` | Security config (CORS origin) | `http://localhost:5173` | `env.js:36` → `server/src/app.js:22`, `server/src/config/socket.js:7` |
| `JWT_ACCESS_TTL` | Security config | `15m` | `env.js:40` → `token.js:15` |
| `REFRESH_TOKEN_TTL_DAYS` | Security config | `7` | `env.js:41` → `token.js:41`, `auth.service.js:39`, `:78` |
| `COOKIE_SECURE` | Security config | `false` | `env.js:42` → `token.js:39` |
| `COOKIE_SAME_SITE` | Security config | `lax` | `env.js:43` → `token.js:40` |
| `TRUST_PROXY` | Security config (rate-limit IPs) | `''` | `env.js:46` → `server/src/app.js:15` |
| `PASSWORD_RESET_BASE_URL` | Config | `http://localhost:5173/reset-password` | `env.js:44` (only mentioned in a comment, `auth.service.js:163`) |
| `EXECUTION_SERVICE_URL` | Config | `''` | `env.js:47` → `executions.service.js:116` |
| `EXECUTION_SANDBOX` | **Security config.** `unsafe-local` runs user code on the host | `docker` (`unsafe-local` when `NODE_ENV=test`) | `env.js:52-53` → `sandbox.js:39` |
| `EXECUTION_IMAGE_JAVASCRIPT`, `EXECUTION_IMAGE_PYTHON` | Config | `node:22-alpine`, `python:3.12-alpine` | `env.js:54-55` → `sandbox.js:23`, `:29` |
| `EXECUTION_TIMEOUT_MS`, `EXECUTION_MEMORY_MB`, `EXECUTION_CPUS`, `EXECUTION_MAX_OUTPUT_BYTES`, `EXECUTION_CONCURRENCY` | Sandbox limits | 5000 / 128 / 0.5 / 65536 / 2 | `env.js:56-60` → `sandbox.js:76-105`, `executions.service.js:38`, `:147-148` |
| `PATH`, `SYSTEMROOT` | Passed to the `unsafe-local` child process (the only environment it receives) | n/a | `sandbox.js:130` |

### Client: Vite build-time variables
Any variable listed here is **inlined into the public JS bundle**, so none of them may hold secrets.

| Variable | Read at |
|---|---|
| `VITE_API_BASE_URL` | `client/src/services/apiClient.js:22` (template: `client/.env.example`) |
| `API_BASE_URL` (legacy) | `client/src/services/apiClient.js:23` |

`client/vite.config.js:7` sets `envPrefix: ['VITE_', 'API_BASE_URL']`. Because Vite matches by prefix, **every environment variable whose name starts with `API_BASE_URL`** is exposed to the bundle, not only the exact name. `.claude/launch.json` sets `API_BASE_URL=/` for the `client-alt` dev server.

### Secrets in the repository
- `.env` files are git-ignored (`.gitignore`, "Environment variables & secrets" section). Local `server/.env` and `client/.env` exist but are not tracked.
- `server/.env.example:10` contains a sample `JWT_ACCESS_SECRET` value (`collabcode_jwt_access_super_secret_dev_key_2026!`). Anyone who copies the example file without changing it ends up with a publicly known signing key.
- `server/src/config/env.js:39` contains a hardcoded fallback JWT secret (see section 3).
- The password reset token is logged in plaintext (`server/src/modules/auth/auth.service.js:164`).

---

## Quick list of things to look at in the review

These are the spots in this map that most deserve a close read. They are leads, not confirmed vulnerabilities.

1. The hardcoded fallback `JWT_ACCESS_SECRET`, and `jwt.verify` without an explicit `algorithms` setting (`server/src/config/env.js:39`, `server/src/utils/token.js:22`).
2. The password reset token logged in plaintext (`server/src/modules/auth/auth.service.js:164`).
3. Untyped body, query and socket fields that reach Mongo filters, which could allow operator injection (section 4).
4. Admin-versus-owner rules in member role changes and removal, and invitation acceptance (`server/src/modules/workspaces/workspaces.service.js`).
5. Sandbox lockdown and the `unsafe-local` guard, which only blocks when `NODE_ENV === 'production'` (`server/src/modules/executions/sandbox.js:43-49`).
6. The `innerHTML` cursor widget (`client/src/components/Editor/MonacoEditor.jsx:76`).
7. Access tokens staying valid for their full TTL after a session is revoked or a member is removed. Socket rooms that were already joined persist too; `client/src/components/Workspace/MembershipWatcher.jsx` and `detachUserFromWorkspace` in `workspaces.controller.js` deal with this.
8. Session cleanup and snapshot jobs that are never scheduled (`server/src/jobs/`).
