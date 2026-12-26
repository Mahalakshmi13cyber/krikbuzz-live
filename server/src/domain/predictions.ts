import { BallInput, isLegalDelivery } from "./scorecard";

export const PREDICTION_BUCKETS = ["0-5", "6-9", "10-14", "15+"] as const;
export type PredictionBucket = (typeof PREDICTION_BUCKETS)[number];

export function isValidBucket(value: unknown): value is PredictionBucket {
  return (
    typeof value === "string" &&
    (PREDICTION_BUCKETS as readonly string[]).includes(value)
  );
}

export function runsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) return "0-5";
  if (runs <= 9) return "6-9";
  if (runs <= 14) return "10-14";
  return "15+";
}

export function scorePrediction(
  predicted: PredictionBucket,
  actual: PredictionBucket
): number {
  const predIdx = PREDICTION_BUCKETS.indexOf(predicted);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actual);
  if (predIdx === -1 || actualIdx === -1) return 0;
  if (predIdx === actualIdx) return 10;
  if (Math.abs(predIdx - actualIdx) === 1) return 3;
  return 0;
}

export interface OverState {
  overNumber: number;
  started: boolean;
  completed: boolean;
  runs: number;
  legalBalls: number;
}

export function getOverState(
  ballsInInnings: BallInput[],
  overNumber: number
): OverState {
  const ordered = [...ballsInInnings].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  let legalCount = 0;
  let started = false;
  let completed = false;
  let overRuns = 0;
  let overLegalBalls = 0;

  for (const ball of ordered) {
    const ballOver = Math.floor(legalCount / 6) + 1;
    if (ballOver === overNumber) {
      started = true;
      overRuns += ball.runs + ball.extras;
      if (isLegalDelivery(ball)) {
        overLegalBalls += 1;
      }
      if (ball.isInningsEnd) {
        completed = true;
      }
    }
    if (isLegalDelivery(ball)) {
      legalCount += 1;
    }
    if (legalCount >= overNumber * 6) {
      completed = true;
    }
  }

  return {
    overNumber,
    started,
    completed,
    runs: overRuns,
    legalBalls: overLegalBalls,
  };
}

export function getNextPredictableOver(
  ballsInInnings: BallInput[],
  oversLimit: number
): number | null {
  for (let over = 1; over <= oversLimit; over++) {
    const state = getOverState(ballsInInnings, over);
    if (!state.started) {
      return over;
    }
  }
  return null;
}
