export type ExtraType = "wide" | "noball" | null;

export interface BallInput {
  seq?: number;
  loopNumber?: number;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  extras: number;
  extraType?: string | null;
  isWicket: boolean;
  wicketType?: string | null;
  isInningsEnd?: boolean;
  batter?: string;
  bowler?: string;
  commentary?: string;
}

export interface InningsScorecard {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  extras: {
    total: number;
    wides: number;
    noballs: number;
  };
  runRate: number;
  isCompleted: boolean;
  recentBalls: string[];
  currentOver: string[];
}

export interface MatchScorecard {
  currentInnings: number;
  innings: InningsScorecard[];
  target: number | null;
  lastSeq: number;
}

export function isLegalDelivery(ball: Pick<BallInput, "extraType">): boolean {
  return ball.extraType !== "wide" && ball.extraType !== "noball";
}

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInOver = legalBalls % 6;
  return `${completedOvers}.${ballsInOver}`;
}

export function formatBallBadge(ball: Pick<BallInput, "runs" | "extras" | "extraType" | "isWicket">): string {
  if (ball.extraType === "wide") {
    const total = ball.runs + ball.extras;
    return total > 1 ? `Wd+${total - 1}` : "Wd";
  }
  if (ball.extraType === "noball") {
    const bat = ball.runs;
    if (ball.isWicket) return "Nb+W";
    return bat > 0 ? `Nb+${bat}` : "Nb";
  }
  if (ball.isWicket) {
    return ball.runs > 0 ? `W+${ball.runs}` : "W";
  }
  return String(ball.runs);
}

export function getCurrentLoopBalls<T extends { loopNumber?: number }>(balls: T[]): T[] {
  if (balls.length === 0) return [];
  let maxLoop = 1;
  for (const b of balls) {
    const loop = b.loopNumber ?? 1;
    if (loop > maxLoop) maxLoop = loop;
  }
  return balls.filter((b) => (b.loopNumber ?? 1) === maxLoop);
}

export function computeScorecard(balls: BallInput[], oversLimit?: number): MatchScorecard {
  if (balls.length === 0) {
    return {
      currentInnings: 1,
      innings: [],
      target: null,
      lastSeq: 0,
    };
  }

  const ordered = [...balls].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const inningsMap = new Map<number, InningsScorecard & { _overBuffer: string[] }>();

  let lastSeq = 0;

  for (const ball of ordered) {
    if (typeof ball.seq === "number" && ball.seq > lastSeq) {
      lastSeq = ball.seq;
    }

    let inn = inningsMap.get(ball.innings);
    if (!inn) {
      inn = {
        inningsNumber: ball.innings,
        battingTeam: ball.battingTeam,
        bowlingTeam: ball.bowlingTeam,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        overs: "0.0",
        extras: { total: 0, wides: 0, noballs: 0 },
        runRate: 0,
        isCompleted: false,
        recentBalls: [],
        currentOver: [],
        _overBuffer: [],
      };
      inningsMap.set(ball.innings, inn);
    }

    // If an innings is already completed, ignore any stray balls in that same innings
    if (inn.isCompleted) {
      continue;
    }

    const deliveryRuns = ball.runs + ball.extras;
    inn.runs += deliveryRuns;
    inn.extras.total += ball.extras;
    if (ball.extraType === "wide") {
      inn.extras.wides += ball.extras;
    } else if (ball.extraType === "noball") {
      inn.extras.noballs += ball.extras;
    }

    if (ball.isWicket) {
      inn.wickets = Math.min(10, inn.wickets + 1);
    }

    const legal = isLegalDelivery(ball);
    if (legal) {
      inn.legalBalls += 1;
    }

    const badge = formatBallBadge(ball);
    inn.recentBalls = [...inn.recentBalls, badge].slice(-6);

    // Reset over buffer if previous over just finished on a legal ball and this is the first ball of a new over
    if (legal && inn.legalBalls > 1 && (inn.legalBalls - 1) % 6 === 0) {
      inn._overBuffer = [badge];
    } else if (!legal && inn.legalBalls > 0 && inn.legalBalls % 6 === 0 && inn._overBuffer.length >= 6) {
      inn._overBuffer = [badge];
    } else {
      inn._overBuffer.push(badge);
    }
    inn.currentOver = [...inn._overBuffer];

    inn.overs = formatOvers(inn.legalBalls);
    inn.runRate =
      inn.legalBalls > 0 ? Number(((inn.runs * 6) / inn.legalBalls).toFixed(2)) : 0;

    if (
      ball.isInningsEnd ||
      inn.wickets >= 10 ||
      (typeof oversLimit === "number" && oversLimit > 0 && inn.legalBalls >= oversLimit * 6)
    ) {
      inn.isCompleted = true;
    }
  }

  const inningsList: InningsScorecard[] = Array.from(inningsMap.values())
    .sort((a, b) => a.inningsNumber - b.inningsNumber)
    .map(({ _overBuffer, ...rest }) => rest);

  const firstInnings = inningsList.find((i) => i.inningsNumber === 1);
  const target = firstInnings && firstInnings.isCompleted ? firstInnings.runs + 1 : null;
  const currentInnings = inningsList[inningsList.length - 1]?.inningsNumber ?? 1;

  return {
    currentInnings,
    innings: inningsList,
    target,
    lastSeq,
  };
}
