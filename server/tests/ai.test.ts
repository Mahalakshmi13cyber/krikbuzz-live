import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { ensureDemoMatch } from "../src/simulator/demoSimulator";
import {
  CommentaryEvent,
  CommentaryQueue,
  generateBallCommentaryLine,
} from "../src/services/commentaryService";
import {
  askMatch,
  validateNumbersInAnswer,
} from "../src/services/askMatchService";
import { LlmGenerateFn } from "../src/services/llmClient";

describe("Commentary Queue & Ask-the-Match AI Tests", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.ball.deleteMany({ where: { matchId: "demo" } });
    await prisma.match.deleteMany({ where: { id: "demo" } });
    await ensureDemoMatch();
  });

  afterAll(async () => {
    await prisma.ball.deleteMany({ where: { matchId: "demo" } });
    await prisma.match.deleteMany({ where: { id: "demo" } });
    await prisma.$disconnect();
  });

  describe("Async Commentary Queue & Fallback", () => {
    it("processes balls in queue, respects timeout, and falls back to template on 429 rate limit", async () => {
      const events: CommentaryEvent[] = [];
      let callCount = 0;

      const mockLlm: LlmGenerateFn = async () => {
        callCount += 1;
        if (callCount === 1) {
          return "What a cracking drive through the covers by R. Sharma!";
        }
        if (callCount === 2) {
          throw new Error("HTTP 429 Too Many Requests");
        }
        // Call 3: hang past timeout
        return new Promise((resolve) => setTimeout(() => resolve("Too late"), 500));
      };

      const queue = new CommentaryQueue({
        onCommentary: (ev) => {
          events.push(ev);
        },
        llmFn: mockLlm,
        timeoutMs: 50,
      });

      queue.enqueue({
        matchId: "demo",
        seq: 1,
        innings: 1,
        battingTeam: "IND",
        bowlingTeam: "AUS",
        runs: 4,
        extras: 0,
        isWicket: false,
        batter: "R. Sharma",
        bowler: "M. Starc",
      });

      queue.enqueue({
        matchId: "demo",
        seq: 2,
        innings: 1,
        battingTeam: "IND",
        bowlingTeam: "AUS",
        runs: 0,
        extras: 0,
        isWicket: true,
        wicketType: "bowled",
        batter: "S. Gill",
        bowler: "M. Starc",
      });

      queue.enqueue({
        matchId: "demo",
        seq: 3,
        innings: 1,
        battingTeam: "IND",
        bowlingTeam: "AUS",
        runs: 6,
        extras: 0,
        isWicket: false,
        batter: "V. Kohli",
        bowler: "P. Cummins",
      });

      await queue.drain();

      expect(events).toHaveLength(3);
      expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
      expect(events[0].method).toBe("llm");
      expect(events[1].method).toBe("template");
      expect(events[1].text).toContain("WICKET");
      expect(events[2].method).toBe("template");
      expect(events[2].text).toContain("SIX");
    });

    it("falls back to template directly when generateBallCommentaryLine fails", async () => {
      const res = await generateBallCommentaryLine(
        {
          matchId: "demo",
          seq: 1,
          innings: 1,
          battingTeam: "IND",
          bowlingTeam: "AUS",
          runs: 0,
          extras: 1,
          extraType: "wide",
          isWicket: false,
          batter: "R. Sharma",
          bowler: "M. Starc",
        },
        async () => {
          throw new Error("Rate limited");
        }
      );

      expect(res.method).toBe("template");
      expect(res.text).toContain("Wide ball");
    });
  });

  describe("Ask the Match (DB-Computed Numbers & Trick Questions)", () => {
    beforeEach(async () => {
      await prisma.ball.createMany({
        data: [
          {
            matchId: "demo",
            seq: 1,
            loopNumber: 1,
            innings: 1,
            battingTeam: "IND",
            bowlingTeam: "AUS",
            runs: 4,
            extras: 0,
            isWicket: false,
            batter: "R. Sharma",
            bowler: "M. Starc",
            commentary: "Four",
          },
          {
            matchId: "demo",
            seq: 2,
            loopNumber: 1,
            innings: 1,
            battingTeam: "IND",
            bowlingTeam: "AUS",
            runs: 6,
            extras: 1,
            extraType: "noball",
            isWicket: false,
            batter: "R. Sharma",
            bowler: "M. Starc",
            commentary: "Six off no-ball",
          },
        ],
      });
    });

    it("validates numbers and rejects any number not in the DB result", () => {
      const data = { battingTeam: "IND", runs: 11, wickets: 0, overs: "0.1" };
      expect(
        validateNumbersInAnswer("IND are 11/0 in 0.1 overs.", data).valid
      ).toBe(true);

      const bad = validateNumbersInAnswer(
        "IND are 250/3 in 0.1 overs.",
        data
      );
      expect(bad.valid).toBe(false);
      expect(bad.unexpectedNumbers).toEqual(["250", "3"]);
    });

    it("rejects hallucinated numbers from LLM and never returns them", async () => {
      const hallucinatingLlm: LlmGenerateFn = async ({ prompt }) => {
        if (!prompt.includes("Verified DB result")) {
          return JSON.stringify({ query: "MATCH_SCORE" });
        }
        // Hallucinates 999 runs!
        return "India is cruising at 999/4 in 0.1 overs!";
      };

      const res = await askMatch("demo", "What is the current score?", hallucinatingLlm);
      expect(res.refused).toBe(false);
      expect(res.llmRejected).toBe(true);
      expect(res.unexpectedNumbers).toContain("999");
      expect(res.answer).not.toContain("999");
      expect(res.answer).toContain("11/0");
    });

    it("refuses trick questions that the match database cannot answer", async () => {
      const app = createApp();
      const trickQuestions = [
        "What is the weather in Melbourne right now?",
        "What is Virat Kohli's IPL auction salary?",
        "Who will win tomorrow's match?",
        "What is the stadium crowd capacity?",
      ];

      for (const question of trickQuestions) {
        const res = await request(app)
          .post("/api/matches/demo/ask")
          .send({ question });
        expect(res.status).toBe(200);
        expect(res.body.refused).toBe(true);
        expect(res.body.query).toBe("UNSUPPORTED");
      }
    });

    it("answers valid DB queries accurately via POST /api/matches/:id/ask", async () => {
      const app = createApp();
      const res = await request(app)
        .post("/api/matches/demo/ask")
        .send({ question: "How many fours and sixes so far?" });

      expect(res.status).toBe(200);
      expect(res.body.refused).toBe(false);
      expect(res.body.query).toBe("BOUNDARIES_COUNT");
      expect(res.body.data).toEqual({
        fours: 1,
        sixes: 1,
        totalBoundaries: 2,
      });
    });
  });
});
