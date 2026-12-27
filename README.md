# Krikbuzz Live

A real-time, mobile-first cricket match centre with live ball-by-ball WebSocket streaming, gap-free reconnect catch-up, over-runs predictions, moderated fan chat, async AI commentary, DB-grounded Q&A, and an installable offline-capable PWA.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for a detailed walkthrough of the data model, WebSocket replay, prediction locking/scoring, moderation, AI number-guardrails, and scaling limits.

---

## Architecture

```text
+-------------------------------------------------------------------+
|                  Mobile-First React + Vite PWA                    |
|  - Scoreboard, Feed, Predict + Leaderboard, Chat, Ask AI          |
|  - Service Worker (/sw.js) + localStorage offline scorecard       |
|  - Auto-reconnect WS client (?matchId=demo&since=<lastSeq>)       |
+---------------------------------+---------------------------------+
                                  | HTTP (/api/*) + WebSocket (/ws)
                                  v
+-------------------------------------------------------------------+
|                Single Node + Express + ws Server                  |
|                                                                   |
|  - Auth & Roles: bcrypt + JWT Bearer + fan/admin middleware       |
|  - Demo Simulator: 1 ball / 2.5s, strictly increasing seq         |
|  - WS Fanout: subscribe+buffer -> DB catch-up -> flush -> live    |
|  - Predictions: server over-lock, DB unique, idempotent scoring   |
|  - Chat: 5 msgs/10s limiter + LLM/word-list moderation (HTTP 422) |
|  - CommentaryQueue: async 1-line LLM + timeout + template fallback|
|  - Ask AI: fixed DB queries + strict numeric verification guard   |
+----------------+----------------------------------+---------------+
                 |                                  |
                 v                                  v
+--------------------------------+   +------------------------------+
|     PostgreSQL + Prisma ORM    |   |   Groq / Gemini / OpenAI API |
|  User, Match, Ball, Prediction |   |   (Server-only API keys)     |
|  ScoredOver, ChatMessage       |   +------------------------------+
+--------------------------------+
```

---

## Setup

### Prerequisites
- Node.js 22+
- PostgreSQL 16+ (or Docker)

### Local Development
1. **Install dependencies**:
   ```bash
   npm install
   npm --prefix client install
   ```
2. **Start PostgreSQL** (via Docker):
   ```bash
   docker run -d --name krikbuzz-pg \
     -e POSTGRES_USER=postgres \
     -e POSTGRES_PASSWORD=postgres \
     -e POSTGRES_DB=krikbuzz_live \
     -p 5432:5432 postgres:16-alpine
   ```
3. **Configure environment**:
   ```bash
   cp .env.example .env
   ```
4. **Push Prisma schema & seed admin**:
   ```bash
   npx prisma generate
   npx prisma db push
   npm run prisma:seed
   ```
5. **Run dev servers** (Express + Vite):
   ```bash
   npm run dev
   ```
6. **Production build & single-server start**:
   ```bash
   npm run build
   npm start
   ```

---

## Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | No | `3000` | HTTP + WebSocket server port |
| `NODE_ENV` | No | `development` | `development` or `production` |
| `DATABASE_URL` | Yes | — | PostgreSQL connection string |
| `JWT_SECRET` | Yes | dev fallback | Secret for signing/verifying Bearer JWTs |
| `ADMIN_EMAIL` | Seed | — | Admin user email for `npm run prisma:seed` |
| `ADMIN_PASSWORD` | Seed | — | Admin user password for `npm run prisma:seed` |
| `ADMIN_NAME` | No | `Krikbuzz Admin` | Admin display name |
| `GROQ_API_KEY` | No | — | Server-only Groq API key (commentary & Ask AI) |
| `GEMINI_API_KEY` | No | — | Server-only Gemini API key (commentary & Ask AI) |
| `LLM_MODERATION_API_KEY` | No | — | Server-only OpenAI moderation key (falls back to word-list) |

---

## Test Commands

```bash
# Run all unit, contract, load, prediction, chat, and AI tests
npm test

# Build both client and server
npm run build
```

Test suites in `server/tests/`:
- `auth.contract.test.ts`: `/api/health`, `/api/auth/signup`, `/api/auth/login`, role enforcement, admin seed
- `scorecard.unit.test.ts`: pure scorecard & legal-over calculations
- `matches.contract.test.ts`: `/api/matches`, `/api/matches/:id/balls?since=<seq>`, simulator loop `seq` monotonicity
- `ws.load.test.ts`: 50 concurrent WS clients (`< 1s` latency) + disconnect/reconnect gap-free catch-up
- `predictions.test.ts`: bucket scoring (10/3/0), server over-lock, DB unique constraint, idempotent scoring
- `chat.test.ts`: 5 msgs/10s rate limit, LLM `422` moderation + word-list fallback, live WS broadcast
- `ai.test.ts`: async commentary queue + `429`/timeout template fallback, DB-grounded Ask AI + trick-question refusal

---

## Limitations
- **Single-Instance Scope**: Redis is out of scope, so WebSocket fanout, commentary queuing, and chat rate limiting run in-memory within a single Node process.
- **Demo Match Loop**: Only the `"demo"` match simulator is seeded by default; admin match-creation/scoring endpoints are not yet exposed beyond `/api/admin/ping`.
- **Partial Contract Assumptions**: `SPEC.md` documents explicit assumptions for auth error formats, status codes (`201`/`400`/`401`/`403`/`409`), and `ADMIN_EMAIL`/`ADMIN_PASSWORD` env vars where the full problem-statement excerpt was not provided.
- **LLM Keys**: Without `GROQ_API_KEY`, `GEMINI_API_KEY`, or `LLM_MODERATION_API_KEY` set, commentary, Ask AI phrasing, and chat moderation automatically use their deterministic template/keyword/word-list fallbacks.
