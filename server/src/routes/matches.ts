import { Router } from "express";
import { prisma } from "../db";
import { computeScorecard, getCurrentLoopBalls } from "../domain/scorecard";

export const matchesRouter = Router();

matchesRouter.get("/", async (_req, res) => {
  try {
    const matches = await prisma.match.findMany({
      orderBy: { createdAt: "asc" },
      include: {
        balls: {
          orderBy: { seq: "asc" },
        },
      },
    });

    const result = matches.map((m) => {
      const currentLoopBalls = getCurrentLoopBalls(m.balls);
      const scorecard = computeScorecard(currentLoopBalls, m.oversLimit);
      const latestSeq = m.balls.length > 0 ? m.balls[m.balls.length - 1].seq : 0;

      return {
        id: m.id,
        title: m.title,
        teamA: m.teamA,
        teamB: m.teamB,
        status: m.status,
        oversLimit: m.oversLimit,
        latestSeq,
        scorecard,
      };
    });

    res.status(200).json({ matches: result });
  } catch (err) {
    console.error("GET /api/matches error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

matchesRouter.get("/:id/balls", async (req, res) => {
  try {
    const { id } = req.params;
    const sinceRaw = req.query.since;

    let since = 0;
    if (sinceRaw !== undefined) {
      const parsed = Number(sinceRaw);
      if (
        typeof sinceRaw !== "string" ||
        sinceRaw.trim() === "" ||
        !Number.isInteger(parsed) ||
        parsed < 0
      ) {
        res.status(400).json({ error: "Invalid since parameter" });
        return;
      }
      since = parsed;
    }

    const match = await prisma.match.findUnique({ where: { id } });
    if (!match) {
      res.status(404).json({ error: "Match not found" });
      return;
    }

    const balls = await prisma.ball.findMany({
      where: {
        matchId: id,
        seq: { gt: since },
      },
      orderBy: { seq: "asc" },
    });

    res.status(200).json({ balls });
  } catch (err) {
    console.error("GET /api/matches/:id/balls error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});
