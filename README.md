# CollabCode 🚀
> Browser-based Collaborative Cloud IDE with Real-Time Yjs CRDT Synchronization, Monaco Editor, Presence Cursors, Revision History, Threaded Comments, and Sandboxed Code Execution.

---

## 🏗️ Architecture Overview

- **Frontend**: React 18, Vite, React Router v7, Monaco Editor, Tailwind CSS, Lucide React, Axios.
- **Real-Time Synchronization**: Yjs CRDT document engine, `y-monaco`, Socket.IO bidirectional websocket transport.
- **Backend**: Node.js, Express, Socket.IO, JWT access tokens with secure HttpOnly refresh token rotation cookies, bcrypt password hashing, Mongoose ODM.
- **Database**: MongoDB (MongoDB Atlas ready with automatic in-memory zero-config fallback for seamless local testing).
- **Execution Engine**: By default, Run executes JavaScript and Python in a sandboxed iframe + Web Worker in the browser of the person who pressed it (Python via Pyodide), so the backend needs no Docker and runs on hosts like Render. Optionally, the server mode runs every program in a throwaway Docker container (no network, read-only filesystem, non-root user, memory/CPU/process limits, 5s timeout, 64 KB output cap), behind a bounded job queue, with interactive stdin and batched live stdout/stderr streaming over Socket.IO.

---

## 📁 Repository Structure

```
CollabCode/
├── client/                     # React + Vite Frontend
│   ├── src/
│   │   ├── app/                # App, Router, Providers
│   │   ├── pages/              # Landing, Auth, Dashboard, Workspace, Editor, History, Settings, Profile
│   │   ├── components/         # MonacoEditor, FileExplorer, Presence, Chat, Comments, ExecutionPanel, DiffViewer
│   │   ├── services/           # apiClient, authApi, workspaceApi, fileApi, revisionApi, commentApi, executionApi
│   │   ├── collaboration/      # Socket.IO client, SocketIOYjsProvider
│   │   ├── context/            # AuthContext
│   │   └── styles/             # tokens.css, globals.css
│   └── package.json
│
├── server/                     # Node.js + Express + Socket.IO Backend
│   ├── src/
│   │   ├── config/             # env.js, database.js, socket.js
│   │   ├── models/             # User, Session, Workspace, Membership, Invitation, File, Revision, Comment, Message, Execution, DocumentSnapshot
│   │   ├── modules/            # auth, users, workspaces, files, revisions, comments, executions
│   │   ├── middleware/         # authenticate, authorize, errorHandler, requestId, rateLimiter
│   │   ├── socket/             # Socket.IO auth, rooms, workspace/presence/document/chat handlers
│   │   ├── collaboration/      # Yjs documentManager, documentPersistence, awarenessManager
│   │   ├── jobs/               # revisionSnapshots, cleanupExpiredSessions
│   │   └── tests/              # Full integration test suites (Phases 1-6)
│   ├── package.json
│   └── .env.example
│
├── shared/
│   └── contracts/              # apiSchemas.js, socketEvents.js, constants.js
│
└── package.json
```

---

## 🚀 Getting Started

### 1. Prerequisites
- Node.js v18+ (tested on Node v24)
- npm v10+

### 2. Environment Configuration
Copy `server/.env.example` to `server/.env` and fill it in. `JWT_ACCESS_SECRET` is required: the server will not start without a private value of at least 32 characters (generate one with `openssl rand -hex 32`).
```bash
PORT=5000
CLIENT_URL=http://localhost:5173
MONGODB_URI=mongodb+srv://<user>:<password>@cluster.mongodb.net/collabcode
JWT_ACCESS_SECRET=<output of: openssl rand -hex 32>
JWT_ACCESS_TTL=15m
REFRESH_TOKEN_TTL_DAYS=7
```

For the frontend, `client/.env` may set `VITE_API_BASE_URL` (e.g. `http://localhost:5000`) when the API is served from a different origin. Leave it empty in development to use the Vite proxy. Only `VITE_`-prefixed variables reach the browser, and every one of them is public, so never put a secret in `client/.env`.

> Note: `shared/contracts` uses ES modules that the CommonJS server loads with `require()`, which needs Node.js 20.19+ / 22.12+.

### 3. Code Execution
**Browser mode (default, `VITE_EXECUTION_MODE=browser`).** Run executes the active file in the browser of the person who pressed it. Nothing to install, nothing runs on the server, and it costs nothing to host.

- The program runs in `client/src/sandbox/runner.html`, loaded into `<iframe sandbox="allow-scripts">` via `srcdoc`. The iframe has an opaque origin: no cookies, no storage, no access to the app's DOM or tokens. Its CSP only lets it fetch from `cdn.jsdelivr.net` (for Pyodide).
- Inside it, the code runs in a Web Worker that's terminated after 5 seconds, after 64 KB of output, or on Stop.
- JavaScript runs as browser JavaScript with a small Node-like shim: `console`, `process.stdout.write`, `process.exit`, `require('fs').readFileSync(0)` for stdin, `prompt()`/`input()` for one line of stdin, and top-level `await`. Other Node modules (`http`, `path`, ...) aren't available.
- Python runs on [Pyodide](https://pyodide.org) (CPython compiled to WebAssembly). The first run in a tab downloads the runtime (~10 MB, a few seconds); later runs start instantly. `input()` reads from the STDIN tab. Packages that Pyodide ships, such as numpy, are downloaded on first import.

**Web pages (HTML/CSS/JS).** Pressing Run on an `.html` file, or on a `.css`/`.js` file that an HTML file links to, shows a live preview in the console's PREVIEW tab instead of running the file as a program. The page's local stylesheets and scripts are inlined from the workspace (including unsaved live edits), it renders in an opaque-origin `<iframe sandbox>`, and its `console` output and errors appear in OUTPUT. This works in both execution modes.

**Server mode (`VITE_EXECUTION_MODE=server`).** Run sends the file to the backend, which executes it inside Docker containers. The server needs Docker (Docker Desktop on Windows/macOS) running, plus the language images pulled once. Hosts without Docker, such as Render web services, can't use this mode.
```bash
docker pull node:22-alpine
docker pull python:3.12-alpine
```
Each execution runs with `--network none`, a read-only root filesystem, a non-root user, all capabilities dropped, and memory, CPU and process-count limits. The code is mounted read-only and nothing else from the host is visible. If Docker isn't available, Run Code fails with a clear message rather than running code on the host.

`EXECUTION_SANDBOX=unsafe-local` runs code directly on the host instead. It's meant only for local development and the test suite, and the server refuses it when `NODE_ENV=production`. Limits are configurable with `EXECUTION_TIMEOUT_MS`, `EXECUTION_MEMORY_MB`, `EXECUTION_CPUS`, `EXECUTION_MAX_OUTPUT_BYTES` and `EXECUTION_CONCURRENCY` (see `server/.env.example`).

### 4. Run the Backend Server
```bash
npm run server:dev
```
Server runs at `http://localhost:5000` with REST API mounted at `http://localhost:5000/api/v1` and Socket.IO on the same port.

### 5. Run the Frontend Development Server
In a new terminal:
```bash
npm run client:dev
```
Frontend runs at `http://localhost:5173`.

---

## 🧪 Verification & Test Suites

Run the complete automated integration test suite covering all phases:
```bash
npm test
```

### Tested Phases:
- **Phase 1 (Foundation & Auth)**: Registration, validation, duplicate prevention, password hashing, login, token refresh rotation, profile updates, session management, logout revocation.
- **Phase 2 (Workspaces & Files)**: Workspace CRUD, template starters, cross-workspace security isolation, file tree nesting, duplicate rejection, invitations, recursive deletion.
- **Phase 3 (Real-Time Collaboration & CRDTs)**: Multi-client Socket.IO auth, workspace presence, Yjs document synchronization, concurrent conflict-free editing convergence, debounced MongoDB snapshot persistence.
- **Phase 4 (Collaboration Features)**: Versioned snapshot creation, file diff comparison, safe rollback restore with optimistic concurrency version check, threaded comments, and socket chat.
- **Phase 5 (Reliability & Scale)**: Rate limiter middleware, expired session cleanup cron, snapshot flush job.
- **Phase 6 (Code Execution)**: Async execution submission (202 Accepted), real-time stdout/stderr socket streaming, language allowlisting, process cancellation.
- **Sandbox & Security**: Container lockdown flags, output cap and batched streaming, no leakage of server environment variables, unsandboxed mode refused in production, login brute-force lockout (5 failed attempts per email per IP in 15 minutes).
