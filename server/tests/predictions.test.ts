import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import {
  getNextPredictableOver,
  getOverState,
  runsToBucket,
  scorePrediction,
} from "../src/domain/predictions";
import { scoreOverIfCompleted } from "../src/services/predictionService";
import { ensureDemoMatch } from "../src/simulator/demoSimulator";

const app = createApp();

describe("Predictions Domain & Integration Tests", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.prediction.deleteMany();
    await prisma.scoredOver.deleteMany();
    await prisma.ball.deleteMany({ where: { matchId: "demo" } });
    await prisma.match.deleteMany({ where: { id: "demo" } });
    await prisma.user.deleteMany();
    await ensureDemoMatch();
  });

  afterAll(async () => {
    await prisma.prediction.deleteMany();
    await prisma.scoredOver.deleteMany();
    await prisma.ball.deleteMany({ where: { matchId: "demo" } });
    await prisma.match.deleteMany({ where: { id: "demo" } });
    await prisma.user.deleteMany();
    await prisma.$disconnect();
  });

  it("maps runs to buckets and scores 10 exact, 3 adjacent, 0 otherwise", () => {
    expect(runsToBucket(0)).toBe("0-5");
    expect(runsToBucket(5)).toBe("0-5");
    expect(runsToBucket(6)).toBe("6-9");
    expect(runsToBucket(9)).toBe("6-9");
    expect(runsToBucket(10)).toBe("10-14");
    expect(runsToBucket(14)).toBe("10-14");
    expect(runsToBucket(15)).toBe("15+");

    expect(scorePrediction("6-9", "6-9")).toBe(10);
    expect(scorePrediction("0-5", "6-9")).toBe(3);
    expect(scorePrediction("10-14", "6-9")).toBe(3);
    expect(scorePrediction("0-5", "10-14")).toBe(0);
    expect(scorePrediction("0-5", "15+")).toBe(0);
  });

  it("locks an over as soon as its first delivery (even a wide) is bowled", async () => {
    const signup = await request(app).post("/api/auth/signup").send({
      email: "predfan@example.com",
      password: "password123",
      name: "Pred Fan",
    });
    const token = signup.body.token;

    // Before ball 1, over 1 is open
    const okRes = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${token}`)
      .send({ overNumber: 1, bucket: "6-9" });
    expect(okRes.status).toBe(201);

    // Duplicate prediction for same fan + same over is rejected by DB unique constraint (409)
    const dupRes = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${token}`)
      .send({ overNumber: 1, bucket: "10-14" });
    expect(dupRes.status).toBe(409);

    // Bowl a wide in over 1 -> over 1 is now started & locked!
    await prisma.ball.create({
      data: {
        matchId: "demo",
        seq: 1,
        loopNumber: 1,
        innings: 1,
        battingTeam: "IND",
        bowlingTeam: "AUS",
        runs: 0,
        extras: 1,
        extraType: "wide",
        isWicket: false,
        batter: "R. Sharma",
        bowler: "M. Starc",
        commentary: "Wide",
      },
    });

    const signup2 = await request(app).post("/api/auth/signup").send({
      email: "latefan@example.com",
      password: "password123",
      name: "Late Fan",
    });

    const lockedRes = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${signup2.body.token}`)
      .send({ overNumber: 1, bucket: "6-9" });
    expect(lockedRes.status).toBe(409);

    // Over 2 should still be predictable
    const over2Res = await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${signup2.body.token}`)
      .send({ overNumber: 2, bucket: "10-14" });
    expect(over2Res.status).toBe(201);

    expect(getNextPredictableOver([{ seq: 1, innings: 1, battingTeam: "IND", bowlingTeam: "AUS", runs: 0, extras: 1, extraType: "wide", isWicket: false }], 2)).toBe(2);
    expect(getOverState([{ seq: 1, innings: 1, battingTeam: "IND", bowlingTeam: "AUS", runs: 0, extras: 1, extraType: "wide", isWicket: false }], 1).started).toBe(true);
  });

  it("scores completed overs once and never scores twice", async () => {
    const fanA = await request(app).post("/api/auth/signup").send({
      email: "fana@example.com",
      password: "password123",
      name: "Fan A",
    });
    const fanB = await request(app).post("/api/auth/signup").send({
      email: "fanb@example.com",
      password: "password123",
      name: "Fan B",
    });

    // Fan A predicts 6-9 (exact), Fan B predicts 0-5 (adjacent)
    await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fanA.body.token}`)
      .send({ overNumber: 1, bucket: "6-9" });

    await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fanB.body.token}`)
      .send({ overNumber: 1, bucket: "0-5" });

    // Bowl 6 legal balls totaling 8 runs (bucket 6-9)
    for (let seq = 1; seq <= 6; seq++) {
      await prisma.ball.create({
        data: {
          matchId: "demo",
          seq,
          loopNumber: 1,
          innings: 1,
          battingTeam: "IND",
          bowlingTeam: "AUS",
          runs: seq === 1 ? 4 : seq === 2 ? 4 : 0,
          extras: 0,
          isWicket: false,
          batter: "R. Sharma",
          bowler: "M. Starc",
          commentary: "Ball",
        },
      });
    }

    const firstScore = await scoreOverIfCompleted("demo", 1, 1, 1);
    expect(firstScore.scored).toBe(true);
    expect(firstScore.leaderboard).toEqual([
      {
        userId: fanA.body.user.id,
        name: "Fan A",
        points: 10,
        predictionsCount: 1,
      },
      {
        userId: fanB.body.user.id,
        name: "Fan B",
        points: 3,
        predictionsCount: 1,
      },
    ]);

    // Second scoring attempt must be a no-op (never score twice)
    const secondScore = await scoreOverIfCompleted("demo", 1, 1, 1);
    expect(secondScore.scored).toBe(false);

    const lbRes = await request(app).get("/api/matches/demo/leaderboard");
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.leaderboard[0].points).toBe(10);
    expect(lbRes.body.leaderboard[1].points).toBe(3);
  });
});
