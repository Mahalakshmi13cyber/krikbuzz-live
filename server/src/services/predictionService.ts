import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import {
  getOverState,
  PredictionBucket,
  runsToBucket,
  scorePrediction,
} from "../domain/predictions";

export interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  predictionsCount: number;
}

export async function getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const rows = await prisma.prediction.groupBy({
    by: ["userId"],
    where: {
      matchId,
      scoredAt: { not: null },
    },
    _sum: {
      pointsAwarded: true,
    },
    _count: {
      _all: true,
    },
  });

  if (rows.length === 0) return [];

  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: { id: true, name: true },
  });
  const nameById = new Map(users.map((u) => [u.id, u.name]));

  return rows
    .map((r) => ({
      userId: r.userId,
      name: nameById.get(r.userId) ?? "Fan",
      points: r._sum.pointsAwarded ?? 0,
      predictionsCount: r._count._all,
    }))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}

export async function scoreOverIfCompleted(
  matchId: string,
  loopNumber: number,
  innings: number,
  overNumber: number
): Promise<{ scored: boolean; leaderboard?: LeaderboardEntry[] }> {
  const ballsInInnings = await prisma.ball.findMany({
    where: { matchId, loopNumber, innings },
    orderBy: { seq: "asc" },
  });

  const overState = getOverState(ballsInInnings, overNumber);
  if (!overState.completed) {
    return { scored: false };
  }

  const actualBucket = runsToBucket(overState.runs);

  try {
    const scoredNow = await prisma.$transaction(async (tx) => {
      // Unique constraint on ScoredOver guarantees an over is NEVER scored twice
      await tx.scoredOver.create({
        data: {
          matchId,
          loopNumber,
          innings,
          overNumber,
          actualRuns: overState.runs,
          bucket: actualBucket,
        },
      });

      const unscored = await tx.prediction.findMany({
        where: {
          matchId,
          loopNumber,
          innings,
          overNumber,
          scoredAt: null,
        },
      });

      const now = new Date();
      for (const pred of unscored) {
        const pts = scorePrediction(
          pred.bucket as PredictionBucket,
          actualBucket
        );
        await tx.prediction.updateMany({
          where: { id: pred.id, scoredAt: null },
          data: {
            pointsAwarded: pts,
            scoredAt: now,
          },
        });
      }

      return true;
    });

    if (!scoredNow) {
      return { scored: false };
    }

    const leaderboard = await getLeaderboard(matchId);
    return { scored: true, leaderboard };
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      // Already scored concurrently
      return { scored: false };
    }
    throw err;
  }
}
