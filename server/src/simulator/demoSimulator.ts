import { Ball } from "@prisma/client";
import { prisma } from "../db";

export const DEMO_MATCH_ID = "demo";
export const DEMO_INTERVAL_MS = 2500;

interface ScriptedBall {
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  extras: number;
  extraType: "wide" | "noball" | null;
  isWicket: boolean;
  wicketType: string | null;
  isInningsEnd: boolean;
  batter: string;
  bowler: string;
  commentary: string;
}

export const DEMO_SCRIPT: ScriptedBall[] = [
  // Innings 1: IND batting (2 overs = 12 legal balls + 2 extras = 14 deliveries)
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 4,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "R. Sharma",
    bowler: "M. Starc",
    commentary: "Crisp cover drive through the gap for four!",
  },
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 0,
    extras: 1,
    extraType: "wide",
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "R. Sharma",
    bowler: "M. Starc",
    commentary: "Wide down the leg side, extra run to India.",
  },
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 6,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "R. Sharma",
    bowler: "M. Starc",
    commentary: "Pulled high over deep square leg for a massive six!",
  },
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 1,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "R. Sharma",
    bowler: "M. Starc",
    commentary: "Tapped to mid-on for a quick single.",
  },
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 0,
    extras: 0,
    extraType: null,
    isWicket: true,
    wicketType: "bowled",
    isInningsEnd: false,
    batter: "S. Gill",
    bowler: "M. Starc",
    commentary: "WICKET! Full and straight, castles the off stump!",
  },
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 2,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "V. Kohli",
    bowler: "M. Starc",
    commentary: "Flicked off the pads into the deep for a brace.",
  },
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 0,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "V. Kohli",
    bowler: "M. Starc",
    commentary: "Good length outside off, defended solidly. End of over 1.",
  },
  // Over 2
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 4,
    extras: 1,
    extraType: "noball",
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "R. Sharma",
    bowler: "P. Cummins",
    commentary: "NO BALL! Overstepped and whipped away to the boundary for four!",
  },
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 1,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "R. Sharma",
    bowler: "P. Cummins",
    commentary: "Driven to long-off for a single on the free hit.",
  },
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 6,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "V. Kohli",
    bowler: "P. Cummins",
    commentary: "Lofted straight down the ground — six runs!",
  },
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 0,
    extras: 0,
    extraType: null,
    isWicket: true,
    wicketType: "caught",
    isInningsEnd: false,
    batter: "V. Kohli",
    bowler: "P. Cummins",
    commentary: "WICKET! Top edge and safely taken at point.",
  },
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 2,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "S. Yadav",
    bowler: "P. Cummins",
    commentary: "Scooped behind square for two runs.",
  },
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 4,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "S. Yadav",
    bowler: "P. Cummins",
    commentary: "Slicing cut past backward point for four!",
  },
  {
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 1,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: true,
    batter: "S. Yadav",
    bowler: "P. Cummins",
    commentary: "Single to deep mid-wicket. End of Innings 1!",
  },

  // Innings 2: AUS chasing (2 overs = 12 legal balls + 2 extras = 14 deliveries)
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 4,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "T. Head",
    bowler: "J. Bumrah",
    commentary: "Slashed hard through covers for four!",
  },
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 0,
    extras: 0,
    extraType: null,
    isWicket: true,
    wicketType: "lbw",
    isInningsEnd: false,
    batter: "T. Head",
    bowler: "J. Bumrah",
    commentary: "WICKET! Toe-crushing yorker, plumb in front!",
  },
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 0,
    extras: 1,
    extraType: "wide",
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "M. Marsh",
    bowler: "J. Bumrah",
    commentary: "Wide outside off stump.",
  },
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 6,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "M. Marsh",
    bowler: "J. Bumrah",
    commentary: "Slogged over long-on for a maximum!",
  },
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 1,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "M. Marsh",
    bowler: "J. Bumrah",
    commentary: "Worked into the leg side for one.",
  },
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 0,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "G. Maxwell",
    bowler: "J. Bumrah",
    commentary: "Sharp slower ball, beaten on the outside edge.",
  },
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 2,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "G. Maxwell",
    bowler: "J. Bumrah",
    commentary: "Reverse-swept for two! End of over 1.",
  },
  // Over 2
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 0,
    extras: 1,
    extraType: "noball",
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "M. Marsh",
    bowler: "A. Singh",
    commentary: "NO BALL! High full toss, free hit coming up.",
  },
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 4,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "M. Marsh",
    bowler: "A. Singh",
    commentary: "Smashed past mid-off for four!",
  },
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 0,
    extras: 0,
    extraType: null,
    isWicket: true,
    wicketType: "caught",
    isInningsEnd: false,
    batter: "M. Marsh",
    bowler: "A. Singh",
    commentary: "WICKET! Caught at deep long-off!",
  },
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 6,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "G. Maxwell",
    bowler: "A. Singh",
    commentary: "Switch-hit over third man for six!",
  },
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 2,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "G. Maxwell",
    bowler: "A. Singh",
    commentary: "Driven hard to deep cover for two.",
  },
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 1,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: false,
    batter: "G. Maxwell",
    bowler: "A. Singh",
    commentary: "Quick single to keep the strike.",
  },
  {
    innings: 2,
    battingTeam: "AUS",
    bowlingTeam: "IND",
    runs: 4,
    extras: 0,
    extraType: null,
    isWicket: false,
    wicketType: null,
    isInningsEnd: true,
    batter: "M. Stoinis",
    bowler: "A. Singh",
    commentary: "Four to finish the innings! Match loop complete.",
  },
];

export async function ensureDemoMatch() {
  return prisma.match.upsert({
    where: { id: DEMO_MATCH_ID },
    update: {},
    create: {
      id: DEMO_MATCH_ID,
      title: "IND vs AUS — Live Demo",
      teamA: "IND",
      teamB: "AUS",
      status: "live",
      oversLimit: 2,
    },
  });
}

export async function emitNextDemoBall(): Promise<Ball> {
  await ensureDemoMatch();

  const latest = await prisma.ball.findFirst({
    where: { matchId: DEMO_MATCH_ID },
    orderBy: { seq: "desc" },
  });

  let nextSeq = 1;
  let loopNumber = 1;
  let scriptIndex = 0;

  if (latest) {
    nextSeq = latest.seq + 1;
    const countInLoop = await prisma.ball.count({
      where: { matchId: DEMO_MATCH_ID, loopNumber: latest.loopNumber },
    });
    if (countInLoop >= DEMO_SCRIPT.length) {
      loopNumber = latest.loopNumber + 1;
      scriptIndex = 0;
    } else {
      loopNumber = latest.loopNumber;
      scriptIndex = countInLoop;
    }
  }

  const template = DEMO_SCRIPT[scriptIndex];
  return prisma.ball.create({
    data: {
      matchId: DEMO_MATCH_ID,
      seq: nextSeq,
      loopNumber,
      innings: template.innings,
      battingTeam: template.battingTeam,
      bowlingTeam: template.bowlingTeam,
      runs: template.runs,
      extras: template.extras,
      extraType: template.extraType,
      isWicket: template.isWicket,
      wicketType: template.wicketType,
      isInningsEnd: template.isInningsEnd,
      batter: template.batter,
      bowler: template.bowler,
      commentary: template.commentary,
    },
  });
}

export function startDemoSimulator(onBall?: (ball: Ball) => void): () => void {
  let running = false;

  ensureDemoMatch().catch((err) => {
    console.error("Failed to ensure demo match:", err);
  });

  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const ball = await emitNextDemoBall();
      if (onBall) {
        onBall(ball);
      }
    } catch (err) {
      console.error("Demo simulator tick error:", err);
    } finally {
      running = false;
    }
  }, DEMO_INTERVAL_MS);

  return () => clearInterval(timer);
}
