import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { requireAuth } from "../middleware/auth";
import {
  getNextPredictableOver,
  getOverState,
  isValidBucket,
} from "../domain/predictions";
import { getLeaderboard } from "../services/predictionService";

export const predictionsRouter = Router({ mergeParams: true });

predictionsRouter.get("/leaderboard", async (req, res) => {
  try {
    const matchId = (req.params as Record<string, string>).id;
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      res.status(404).json({ error: "Match not found" });
      return;
    }

    const leaderboard = await getLeaderboard(matchId);
    res.status(200).json({ leaderboard });
  } catch (err) {
    console.error("GET leaderboard error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

predictionsRouter.get("/predictions/state", async (req, res) => {
  try {
    const matchId = (req.params as Record<string, string>).id;
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      res.status(404).json({ error: "Match not found" });
      return;
    }

    const latestBall = await prisma.ball.findFirst({
      where: { matchId },
      orderBy: { seq: "desc" },
    });

    const loopNumber = latestBall?.loopNumber ?? 1;
    const innings = latestBall?.innings ?? 1;

    const ballsInInnings = await prisma.ball.findMany({
      where: { matchId, loopNumber, innings },
      orderBy: { seq: "asc" },
    });

    const nextOver = getNextPredictableOver(ballsInInnings, match.oversLimit);
    res.status(200).json({
      loopNumber,
      innings,
      nextPredictableOver: nextOver,
    });
  } catch (err) {
    console.error("GET predictions/state error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

predictionsRouter.post("/predictions", requireAuth, async (req, res) => {
  try {
    const matchId = String(req.params.id);
    const { bucket, overNumber: requestedOver, innings: requestedInnings } =
      req.body ?? {};

    if (!isValidBucket(bucket)) {
      res.status(400).json({
        error: "Invalid bucket. Expected one of: 0-5, 6-9, 10-14, 15+",
      });
      return;
    }

    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      res.status(404).json({ error: "Match not found" });
      return;
    }

    const latestBall = await prisma.ball.findFirst({
      where: { matchId },
      orderBy: { seq: "desc" },
    });

    const loopNumber = latestBall?.loopNumber ?? 1;
    const currentInnings = latestBall?.innings ?? 1;
    const innings =
      typeof requestedInnings === "number" ? requestedInnings : currentInnings;

    const ballsInInnings = await prisma.ball.findMany({
      where: { matchId, loopNumber, innings },
      orderBy: { seq: "asc" },
    });

    const overNumber =
      typeof requestedOver === "number"
        ? requestedOver
        : getNextPredictableOver(ballsInInnings, match.oversLimit);

    if (
      overNumber === null ||
      !Number.isInteger(overNumber) ||
      overNumber < 1 ||
      overNumber > match.oversLimit
    ) {
      res.status(400).json({ error: "No valid upcoming over to predict" });
      return;
    }

    const overState = getOverState(ballsInInnings, overNumber);
    if (overState.started) {
      res.status(409).json({ error: "Over has already started and is locked" });
      return;
    }

    const prediction = await prisma.prediction.create({
      data: {
        matchId,
        userId: req.user!.id,
        loopNumber,
        innings,
        overNumber,
        bucket,
      },
    });

    res.status(201).json({ prediction });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      res.status(409).json({ error: "You have already predicted this over" });
      return;
    }
    console.error("POST predictions error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});
