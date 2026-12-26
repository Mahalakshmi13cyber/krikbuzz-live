# Krikbuzz Live — Specification

## 1. Overview & Architecture

Krikbuzz Live is a real-time, mobile-first cricket match centre built with a unified TypeScript architecture:

- **Backend**: Node.js + Express + `ws` (WebSocket server attached to the same HTTP server)
- **Database**: PostgreSQL with Prisma ORM
- **Frontend**: React + Vite (mobile-first UI), built and served statically by the same Express server in production
- **In-Scope**: Single-server deployment serving `/api/*`, `/ws`, and static frontend assets
- **Out of Scope**: Redis (in-memory pub/sub / `ws` room broadcast is used for single-instance real-time fanout)

---

## 2. Requirements (M1–M7)

> **Note**: M1 is fully specified from the problem statement and user contract. M2–M7 are outlined from the overview/architecture and partial endpoints provided; exact contracts for M2–M7 should be confirmed against the remaining problem statement before implementation.

- **M1 — Authentication & Roles (Current Milestone)**
  - Users can sign up (`fan` role only) and log in with email & password.
  - Passwords hashed with `bcrypt`.
  - Stateless JWT Bearer token authentication.
  - Server-side middleware enforces `fan` and `admin` roles.
  - Signup never accepts a `role` from the client (always creates a `fan`).
  - Admin user is seeded idempotently from environment variables (`ADMIN_EMAIL`, `ADMIN_PASSWORD`).

- **M2 — Matches & Live Scoreboard** *(Pending full contract)*
  - `GET /api/matches` lists available/live/completed matches.
  - Mobile-first live scoreboard view.

- **M3 — Ball-by-Ball Feed & Catch-Up** *(Pending full contract)*
  - `GET /api/matches/:id/balls?since=<seq>` returns `{ "balls": [...] }` with every ball after `seq`.
  - Admin/scorer endpoints to record ball events.

- **M4 — Real-Time WebSocket Fanout (`/ws`)** *(Pending full contract)*
  - WebSocket endpoint `/ws?matchId=<id>&since=<seq>`.
  - Sends missed balls after `since` on connect/reconnect, then streams live updates in `< 1s`.
  - Every ball is a JSON message with `"type": "ball"` (exact payload fields TBD).

- **M5 — Live Commentary** *(Pending full contract)*
  - AI-assisted or live ball-by-ball commentary stream.

- **M6 — Predictions / Polls** *(Pending full contract)*
  - Interactive fan predictions during a match.

- **M7 — Live Fan Chat** *(Pending full contract)*
  - Real-time match chat room for authenticated fans.

---

## 3. API & WebSocket Contract

### 3.1 Health Check
- **Endpoint**: `GET /api/health`
- **Auth**: Public
- **Response `200 OK`**:
  ```json
  { "status": "ok" }
  ```

### 3.2 Sign Up
- **Endpoint**: `POST /api/auth/signup`
- **Auth**: Public
- **Request Body**:
  ```json
  {
    "email": "fan@example.com",
    "password": "securepassword",
    "name": "Virat Fan"
  }
  ```
- **Behavior**:
  - Validates `email` (valid email format), `password` (non-empty string, min 6 chars), and `name` (non-empty string).
  - Never accepts `role` from the client; always assigns `role: "fan"`.
  - Hashes password with `bcrypt`.
- **Response `201 Created`** *(Assumption)*:
  ```json
  {
    "token": "<jwt>",
    "user": {
      "id": "<uuid>",
      "email": "fan@example.com",
      "name": "Virat Fan",
      "role": "fan",
      "createdAt": "2026-12-26T16:00:00.000Z"
    }
  }
  ```

### 3.3 Log In
- **Endpoint**: `POST /api/auth/login`
- **Auth**: Public
- **Request Body**:
  ```json
  {
    "email": "fan@example.com",
    "password": "securepassword"
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "token": "<jwt>",
    "user": {
      "id": "<uuid>",
      "email": "fan@example.com",
      "name": "Virat Fan",
      "role": "fan",
      "createdAt": "2026-12-26T16:00:00.000Z"
    }
  }
  ```

### 3.4 Auth & Role Enforcement
- **Header**: `Authorization: Bearer <token>`
- **Protected Sample / Verification Routes**:
  - `GET /api/auth/me` — requires valid Bearer token (`fan` or `admin`), returns `{ "user": { ... } }`.
  - `GET /api/admin/ping` (or admin routes) — requires valid Bearer token with `role === "admin"`, returns `403` for `fan`.

### 3.5 Partial / Upcoming Endpoints (M2–M4)
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>` → `{ "balls": [...] }` (every ball after `seq`)
- `WS /ws?matchId=<id>&since=<seq>` → JSON messages with `"type": "ball"` (full schema TBD)

---

## 4. Assumptions (Marked Explicitly)

Since admin seed env vars and auth error formats were not included in the provided contract excerpt, the following standard conventions are assumed:

1. **Admin Seed Env Vars**: `ADMIN_EMAIL` and `ADMIN_PASSWORD` (with optional `ADMIN_NAME`, defaulting to `"Admin"`).
2. **Error Response Format**:
   ```json
   { "error": "Human-readable error message" }
   ```
3. **HTTP Status Codes**:
   - `201`: Successful signup (`POST /api/auth/signup`)
   - `200`: Successful health check (`GET /api/health`) and login (`POST /api/auth/login`)
   - `400`: Invalid/missing input (malformed email, missing `name`/`password`, short password)
   - `401`: Bad credentials on login, missing `Authorization: Bearer` header, or invalid/expired JWT
   - `403`: Authenticated user lacks required role (e.g., `fan` accessing an `admin` route)
   - `409`: Duplicate email on signup
4. **User Object Shape**: `{ id, email, name, role, createdAt }` (never includes `passwordHash`).
5. **JWT Claims**: `{ sub: user.id, email: user.email, role: user.role }` signed with `JWT_SECRET`.

---

## 5. Data Model (Prisma / PostgreSQL)

### Current (M1)
- **`User`**
  - `id`: `String @id @default(uuid())`
  - `email`: `String @unique`
  - `name`: `String`
  - `passwordHash`: `String`
  - `role`: `Role @default(FAN)` (`enum Role { fan admin }`)
  - `createdAt`: `DateTime @default(now())`
  - `updatedAt`: `DateTime @updatedAt`

### Planned (M2–M7)
- `Match` (teams, status, innings/score summary, timestamps)
- `Ball` (matchId, seq, over, ballInOver, runs, extras, wicket, commentary, createdAt)
- `Prediction` & `PredictionVote`
- `ChatMessage`

---

## 6. Folder Structure

```text
krikbuzz-live/
├── SPEC.md
├── CHECKLIST.md
├── package.json              # Root workspace scripts (dev, build, start, test)
├── .env.example
├── prisma/
│   ├── schema.prisma
│   └── seed.ts               # Idempotent admin seed from ADMIN_EMAIL / ADMIN_PASSWORD
├── server/
│   ├── tsconfig.json
│   ├── src/
│   │   ├── index.ts          # HTTP + Express + ws + static frontend entrypoint
│   │   ├── app.ts            # Express app factory (testable without binding port)
│   │   ├── config.ts         # Env config & validation
│   │   ├── db.ts             # PrismaClient singleton
│   │   ├── middleware/
│   │   │   └── auth.ts       # requireAuth (Bearer JWT) & requireRole('admin' | 'fan')
│   │   ├── routes/
│   │   │   ├── health.ts     # GET /api/health
│   │   │   ├── auth.ts       # POST /api/auth/signup, POST /api/auth/login, GET /api/auth/me
│   │   │   └── admin.ts      # Admin-only routes (protected by requireAuth + requireRole('admin'))
│   │   └── ws/
│   │       └── index.ts      # WebSocket (/ws) server setup
│   └── tests/
│       └── auth.contract.test.ts
└── client/
    ├── package.json
    ├── index.html
    ├── vite.config.ts
    └── src/
        ├── main.tsx
        ├── App.tsx           # Mobile-first shell
        └── index.css
```
