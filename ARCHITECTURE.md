# Krikbuzz Live — Architecture

This document describes how Krikbuzz Live actually works in the codebase today.

## System Overview

One Node.js + Express + `ws` process (`server/src/index.ts`) serves the REST API (`/api/*`), the WebSocket hub (`/ws`), and the built React + Vite PWA (`client/dist`). PostgreSQL (via Prisma) is the only database.

```mermaid
flowchart LR
  Client["React + Vite PWA<br/>(useMatchSocket, sw.js)"]
  API["Express API<br/>(/api/auth, /api/matches, /predictions, /chat, /ask)"]
  WS["WebSocket Hub<br/>(/ws?matchId=...&since=...)"]
  Sim["Demo Simulator<br/>(1 ball / 2.5s)"]
  Queue["CommentaryQueue<br/>(async, 2s timeout + fallback)"]
  DB["PostgreSQL + Prisma<br/>(User, Match, Ball, Prediction, ScoredOver, ChatMessage)"]
  LLM["External LLM APIs<br/>(Groq / Gemini / OpenAI Moderation)"]

  Client -- "HTTP JSON + Bearer JWT" --> API
  Client <-- "WebSocket (ball, commentary, leaderboard, chat)" --> WS
  API <--> DB
  Sim -- "1. Insert Ball (seq + 1)" --> DB
  Sim -- "2. broadcastBall" --> WS
  Sim -- "3. enqueue ball" --> Queue
  Sim -- "4. scoreOverIfCompleted" --> DB
  Sim -- "5. broadcastEvent (leaderboard)" --> WS
  Queue -- "1-line prompt (ball data only)" --> LLM
  Queue -- "broadcastEvent (commentary)" --> WS
  API -- "Moderation / Query + Phrasing" --> LLM
  WS -- "Catch-up query (seq > since)" --> DB
```

---

## Data Model (`prisma/schema.prisma`)

- **`User`**: `id` (UUID), `email` (unique), `name`, `passwordHash` (`bcrypt`), `role` (`fan` | `admin`), `createdAt`, `updatedAt`. Signup always sets `role: fan`; the admin user is seeded from `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `prisma/seed.ts`.
- **`Match`**: `id` (string, e.g. `"demo"`), `title`, `teamA`, `teamB`, `status`, `oversLimit` (default `2`), timestamps.
- **`Ball`**: `id`, `matchId`, `seq`, `loopNumber`, `innings`, `battingTeam`, `bowlingTeam`, `runs`, `extras`, `extraType` (`"wide"` | `"noball"` | `null`), `isWicket`, `wicketType`, `isInningsEnd`, `batter`, `bowler`, `commentary`, `createdAt`. Has `@@unique([matchId, seq])` and `@@index([matchId, seq])`.
- **`Prediction`**: `id`, `matchId`, `userId`, `loopNumber`, `innings`, `overNumber`, `bucket`, `pointsAwarded`, `scoredAt`, `createdAt`. Has `@@unique([matchId, loopNumber, innings, overNumber, userId])` so one fan can only submit one prediction per over.
- **`ScoredOver`**: `id`, `matchId`, `loopNumber`, `innings`, `overNumber`, `actualRuns`, `bucket`, `scoredAt`. Has `@@unique([matchId, loopNumber, innings, overNumber])` so an over is never scored twice.
- **`ChatMessage`**: `id`, `matchId`, `userId`, `userName`, `text`, `createdAt`, indexed by `[matchId, createdAt]`.

---

## How a Ball Flows to Fans

1. `startDemoSimulator` (`server/src/simulator/demoSimulator.ts`) runs every `2500ms` and calls `emitNextDemoBall()`.
2. `emitNextDemoBall()` reads the highest `seq` for `matchId = "demo"` from PostgreSQL and inserts the next ball from `DEMO_SCRIPT` with `seq = latest.seq + 1`. When a 2-innings loop finishes, `loopNumber` increments by `1`, while `seq` keeps increasing forever (even across server restarts).
3. `server/src/index.ts` immediately calls `broadcastBall(ball)` so all connected WebSocket clients get `{ "type": "ball", "ball": ... }` first.
4. `index.ts` then calls `commentaryQueue.enqueue(ball)` (`server/src/services/commentaryService.ts`). A FIFO worker sends **only that ball's data** to Groq or Gemini with a `2000ms` timeout. If the LLM fails, times out, or is unconfigured, `templateCommentary(ball)` generates a deterministic one-line fallback. The result is sent as a separate WebSocket message: `{ "type": "commentary", "matchId", "seq", "text", "method" }`.
5. `index.ts` checks `scoreOverIfCompleted(...)` for the current innings. If an over just finished, it scores predictions and pushes `{ "type": "leaderboard", "matchId", "leaderboard" }` over WebSocket.

---

## How Reconnect Replay Uses `seq`

1. On the client, `useMatchSocket` (`client/src/hooks/useMatchSocket.ts`) tracks the highest `seq` seen in `lastSeqRef.current` and deduplicates incoming balls with `seenSeqsRef`.
2. When a connection drops, the client auto-reconnects with exponential backoff (`500ms` up to `5000ms`) to `/ws?matchId=<id>&since=<lastSeq>`.
3. On the server, `attachWebSocketServer` (`server/src/ws/index.ts`) runs a 4-step handshake to prevent gaps:
   - **Subscribe & buffer first**: Immediately registers the socket in `mode: "buffering"` (`lastSentSeq = since`). Any live ball arriving while the database query runs is pushed into `state.buffer`.
   - **Replay from Postgres**: Queries `prisma.ball.findMany({ where: { matchId, seq: { gt: since } }, orderBy: { seq: "asc" } })` and sends each ball via `safeSendBall`.
   - **Flush & deduplicate**: Synchronously sorts `state.buffer` by `seq` and sends only balls where `ball.seq > state.lastSentSeq`.
   - **Go live**: Sets `state.mode = "live"` in the same turn so no live ball can slip between the flush and live delivery.
4. Heartbeat (`ping`/`pong` every `30s`) terminates dead sockets, and `safeSendBall` terminates slow clients whose `ws.bufferedAmount` exceeds `1 MiB`.

---

## Prediction Locking and Scoring

- **Buckets**: `PREDICTION_BUCKETS` in `server/src/domain/predictions.ts` are `"0-5"`, `"6-9"`, `"10-14"`, and `"15+"`.
- **Over locking**: `POST /api/matches/:id/predictions` calls `getOverState(ballsInInnings, overNumber)`. As soon as **any** delivery (including a wide or no-ball) is bowled in `overNumber`, `started` becomes `true` and the server rejects predictions for that over with HTTP `409`.
- **One per fan per over**: Enforced by PostgreSQL via `@@unique([matchId, loopNumber, innings, overNumber, userId])` on `Prediction` (returning HTTP `409` on duplicate).
- **Idempotent scoring**: `scoreOverIfCompleted` (`server/src/services/predictionService.ts`) runs inside `prisma.$transaction`:
  - Inserts a `ScoredOver` row (its unique constraint guarantees an over can never be scored twice).
  - Awards `10` points for an exact bucket match, `3` for an adjacent bucket (`Math.abs(predIdx - actualIdx) === 1`), and `0` otherwise, updating only rows where `scoredAt: null`.

---

## Chat Rate Limit and Moderation

- **Rate limit**: `createChatRouter` (`server/src/routes/chat.ts`) uses `SlidingWindowRateLimiter(5, 10_000)` (`server/src/services/rateLimiter.ts`) per `userId`, returning HTTP `429` if a user sends more than 5 messages in 10 seconds.
- **Moderation**: `moderateChatMessage` (`server/src/services/moderationService.ts`) calls `defaultLlmModerator` (OpenAI `/v1/moderations` with a `3000ms` timeout when `LLM_MODERATION_API_KEY` or `OPENAI_API_KEY` is set). If the request fails or no key is set, it falls back to `moderateWithWordList`. Rejected messages return HTTP `422`.
- Clean messages are saved to `ChatMessage` and broadcast to the match room via `{ "type": "chat", "message" }`.

---

## How AI Answers Avoid Invented Numbers

In `askMatch` (`server/src/services/askMatchService.ts`):

1. **Fixed query list & off-topic refusal**: The question is mapped to one of 6 fixed query IDs (`MATCH_SCORE`, `LAST_BALL`, `TOP_BATTER`, `TOP_BOWLER`, `BOUNDARIES_COUNT`, `EXTRAS_BREAKDOWN`) or `UNSUPPORTED`. Off-topic/trick questions (weather, salaries, future winners, stadium capacity, etc.) are caught by `UNSUPPORTED_TOPIC_REGEX` or LLM routing and refused (`refused: true`).
2. **Code computes every number**: `executeFixedMatchQuery` reads the match's `Ball` rows from Postgres and computes all totals, overs, run rates, and counts in TypeScript.
3. **Numeric verification guard**: When the LLM phrases the JSON result into a sentence, `validateNumbersInAnswer(phrased, data)` extracts all numbers (`\b\d+(?:\.\d+)?\b`) from the LLM output and checks that every single one exists in `extractAllowedNumbers(data)`. If any number is not in the DB result, the LLM response is rejected (`llmRejected: true`) and `formatVerifiedTemplate` is returned instead.

---

## Limitations

- **Single-instance in-memory state**: WebSocket rooms (`clientsByMatch`), `CommentaryQueue`, and `SlidingWindowRateLimiter` live in a single Node process (Redis is not used).
- **Demo match only**: `demoSimulator.ts` drives `"demo"` automatically; there are no admin endpoints or UI to create custom matches or manually score balls (only `/api/admin/ping` exists as an admin-role route).
- **Offline fallback when LLM keys are unset**: Without `GROQ_API_KEY`, `GEMINI_API_KEY`, or `LLM_MODERATION_API_KEY`, commentary, Ask AI, and chat moderation use their built-in template, keyword, and word-list fallbacks.
- **Unoptimized scorecard queries**: `GET /api/matches` and `executeFixedMatchQuery` load all balls for a match and recompute in memory on each request.

---

## What Breaks First at 100,000 Fans

1. **PostgreSQL connection & query storm on reconnect (breaks first)**:
   - Every `/ws` connect runs `prisma.ball.findMany`, and `GET /api/matches` loads all match balls. If 100,000 fans reconnect after a mobile network blip, Postgres connections and CPU will saturate first.
   - **Fix**: Cache recent balls in a Redis Sorted Set (`ZRANGEBYSCORE` for `seq > since`), cache the computed scorecard in Redis, and place PgBouncer in front of Postgres.
2. **Single Node process limits**:
   - One Node process cannot hold 100,000 concurrent WebSockets comfortably, serializes JSON per client, and keeps rate-limit/queue state in local memory.
   - **Fix**: Run multiple stateless WS gateway instances behind a load balancer, fan out events via Redis Pub/Sub, pre-serialize each ball JSON payload once per broadcast, and move `SlidingWindowRateLimiter` to Redis.
