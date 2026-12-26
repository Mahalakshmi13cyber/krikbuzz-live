import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import {
  DEMO_MATCH_ID,
  DEMO_SCRIPT,
  emitNextDemoBall,
  ensureDemoMatch,
} from "../src/simulator/demoSimulator";

const app = createApp();

describe("Matches, Balls & Demo Simulator Contract Tests", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.ball.deleteMany({ where: { matchId: DEMO_MATCH_ID } });
    await prisma.match.deleteMany({ where: { id: DEMO_MATCH_ID } });
    await ensureDemoMatch();
  });

  afterAll(async () => {
    await prisma.ball.deleteMany({ where: { matchId: DEMO_MATCH_ID } });
    await prisma.match.deleteMany({ where: { id: DEMO_MATCH_ID } });
    await prisma.$disconnect();
  });

  it("GET /api/matches returns demo match with computed scorecard", async () => {
    await emitNextDemoBall(); // 4 runs
    await emitNextDemoBall(); // wide (1 extra)

    const res = await request(app).get("/api/matches");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.matches)).toBe(true);

    const demo = res.body.matches.find((m: { id: string }) => m.id === "demo");
    expect(demo).toBeDefined();
    expect(demo.latestSeq).toBe(2);
    expect(demo.scorecard.innings[0].runs).toBe(5);
    expect(demo.scorecard.innings[0].legalBalls).toBe(1);
    expect(demo.scorecard.innings[0].overs).toBe("0.1");
  });

  it("GET /api/matches/:id/balls?since=<seq> returns every ball after seq", async () => {
    await emitNextDemoBall();
    await emitNextDemoBall();
    await emitNextDemoBall();

    const allRes = await request(app).get("/api/matches/demo/balls");
    expect(allRes.status).toBe(200);
    expect(allRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([1, 2, 3]);

    const sinceRes = await request(app).get("/api/matches/demo/balls?since=1");
    expect(sinceRes.status).toBe(200);
    expect(sinceRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([2, 3]);

    const caughtUpRes = await request(app).get("/api/matches/demo/balls?since=3");
    expect(caughtUpRes.status).toBe(200);
    expect(caughtUpRes.body.balls).toEqual([]);
  });

  it("returns 404 for unknown match and 400 for invalid since param", async () => {
    const notFound = await request(app).get("/api/matches/unknown/balls");
    expect(notFound.status).toBe(404);

    const badSince = await request(app).get("/api/matches/demo/balls?since=-1");
    expect(badSince.status).toBe(400);

    const nanSince = await request(app).get("/api/matches/demo/balls?since=abc");
    expect(nanSince.status).toBe(400);
  });

  it("loops forever while keeping per-match seq strictly increasing across loops and restarts", async () => {
    const totalToEmit = DEMO_SCRIPT.length + 3;
    const seqs: number[] = [];

    for (let i = 0; i < totalToEmit; i++) {
      const ball = await emitNextDemoBall();
      seqs.push(ball.seq);
    }

    // seq must be 1..totalToEmit strictly increasing
    expect(seqs).toEqual(Array.from({ length: totalToEmit }, (_, i) => i + 1));

    // Verify loopNumber incremented to 2 after DEMO_SCRIPT.length balls
    const res = await request(app).get(`/api/matches/demo/balls?since=${DEMO_SCRIPT.length}`);
    expect(res.status).toBe(200);
    expect(res.body.balls).toHaveLength(3);
    expect(res.body.balls[0].loopNumber).toBe(2);
    expect(res.body.balls[0].seq).toBe(DEMO_SCRIPT.length + 1);
  });
});
