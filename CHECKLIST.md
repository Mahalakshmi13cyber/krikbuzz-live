# Krikbuzz Live — Implementation Checklist

## Milestone 0: Foundation & Spec
- [x] `SPEC.md` with M1–M7, contract, assumptions, data model, and folder structure
- [x] Root `package.json`, TypeScript config, `.env.example`
- [x] Prisma schema (`User`, `Role`) and Postgres connection
- [x] Idempotent admin seed script (`ADMIN_EMAIL`, `ADMIN_PASSWORD`)
- [x] Express + `ws` + static Vite serving in single server
- [x] Mobile-first React + Vite client skeleton

## Milestone 1: Auth & Roles (Required Contract)
- [x] `GET /api/health` → `200 { "status": "ok" }`
- [x] `POST /api/auth/signup` `{ email, password, name }` → `201 { token, user }` (role always `fan`)
- [x] `POST /api/auth/login` `{ email, password }` → `200 { token, user }`
- [x] `bcrypt` password hashing
- [x] JWT Bearer auth middleware (`401` on missing/invalid token)
- [x] Server-enforced role middleware (`403` on wrong role)
- [x] Contract tests passing (`10/10`)

## Milestone 2–7: Live Match Centre
- [x] `GET /api/matches`
- [x] `GET /api/matches/:id/balls?since=<seq>` → `{ "balls": [...] }`
- [x] Demo ball simulator (`matchId = "demo"`, 2.5s interval, looping with strictly increasing `seq`)
- [x] Pure scorecard computation functions + unit tests
- [x] `WS /ws?matchId=<id>&since=<seq>` catch-up, buffering, heartbeat, slow-client handling, & 50-client load test
- [x] Live scoreboard UI (mobile-first) with auto-reconnect (`since=<lastSeq>`)
- [x] Over-runs predictions (`0-5`, `6-9`, `10-14`, `15+`), locking, DB unique constraint, idempotent scoring (10/3/0), & live leaderboard
- [x] Realtime match chat, 5 msgs / 10s rate limit, LLM moderation (`422`) with word-list fallback
