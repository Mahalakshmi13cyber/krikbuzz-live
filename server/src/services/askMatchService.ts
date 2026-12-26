import { prisma } from "../db";
import { computeScorecard, getCurrentLoopBalls } from "../domain/scorecard";
import { generateWithServerLlm, LlmGenerateFn } from "./llmClient";

export const FIXED_MATCH_QUERIES = [
  "MATCH_SCORE",
  "LAST_BALL",
  "TOP_BATTER",
  "TOP_BOWLER",
  "BOUNDARIES_COUNT",
  "EXTRAS_BREAKDOWN",
  "UNSUPPORTED",
] as const;

export type MatchQueryId = (typeof FIXED_MATCH_QUERIES)[number];

const UNSUPPORTED_TOPIC_REGEX =
  /\b(weather|temperature|rain|humidity|salary|net worth|age|height|birth|born|wife|auction|ipl|tomorrow|next match|who will win|will .* win|career|test average|odi|ranking|umpire|stadium capacity|crowd|tickets|toss)\b/i;

export function fallbackClassifyQuery(question: string): MatchQueryId {
  const q = question.toLowerCase();
  if (UNSUPPORTED_TOPIC_REGEX.test(q)) {
    return "UNSUPPORTED";
  }
  if (/\b(last ball|latest ball|previous ball|recent ball|last delivery)\b/.test(q)) {
    return "LAST_BALL";
  }
  if (/\b(top batter|top scorer|most runs|highest scorer|best batter|leading run)\b/.test(q)) {
    return "TOP_BATTER";
  }
  if (/\b(top bowler|most wickets|best bowler|leading wicket)\b/.test(q)) {
    return "TOP_BOWLER";
  }
  if (/\b(four|fours|six|sixes|boundary|boundaries)\b/.test(q)) {
    return "BOUNDARIES_COUNT";
  }
  if (/\b(extra|extras|wide|wides|no-ball|noball|no ball)\b/.test(q)) {
    return "EXTRAS_BREAKDOWN";
  }
  if (/\b(score|runs|wickets|overs|target|run rate|innings)\b/.test(q)) {
    return "MATCH_SCORE";
  }
  return "UNSUPPORTED";
}

export function extractAllowedNumbers(data: unknown): Set<string> {
  const allowed = new Set<string>();

  function walk(val: unknown) {
    if (typeof val === "number" && Number.isFinite(val)) {
      allowed.add(String(val));
    } else if (typeof val === "string") {
      const matches = val.match(/\b\d+(?:\.\d+)?\b/g);
      if (matches) {
        for (const m of matches) allowed.add(m);
      }
    } else if (Array.isArray(val)) {
      for (const item of val) walk(item);
    } else if (val && typeof val === "object") {
      for (const v of Object.values(val)) walk(v);
    }
  }

  walk(data);
  return allowed;
}

export function validateNumbersInAnswer(
  answer: string,
  data: unknown
): { valid: boolean; unexpectedNumbers: string[] } {
  const allowed = extractAllowedNumbers(data);
  const found = answer.match(/\b\d+(?:\.\d+)?\b/g) ?? [];
  const unexpectedNumbers = found.filter((num) => !allowed.has(num));
  return {
    valid: unexpectedNumbers.length === 0,
    unexpectedNumbers,
  };
}

export async function executeFixedMatchQuery(
  matchId: string,
  queryId: MatchQueryId
): Promise<Record<string, unknown>> {
  const allBalls = await prisma.ball.findMany({
    where: { matchId },
    orderBy: { seq: "asc" },
  });
  const balls = getCurrentLoopBalls(allBalls);

  switch (queryId) {
    case "MATCH_SCORE": {
      const match = await prisma.match.findUnique({ where: { id: matchId } });
      const sc = computeScorecard(balls, match?.oversLimit);
      const current = sc.innings[sc.innings.length - 1];
      if (!current) {
        return { status: "No balls bowled yet", runs: 0, wickets: 0, overs: "0.0" };
      }
      return {
        battingTeam: current.battingTeam,
        bowlingTeam: current.bowlingTeam,
        innings: current.inningsNumber,
        runs: current.runs,
        wickets: current.wickets,
        overs: current.overs,
        runRate: current.runRate,
        target: sc.target,
      };
    }

    case "LAST_BALL": {
      const last = balls[balls.length - 1];
      if (!last) {
        return { status: "No balls bowled yet" };
      }
      return {
        seq: last.seq,
        battingTeam: last.battingTeam,
        batter: last.batter,
        bowler: last.bowler,
        runs: last.runs,
        extras: last.extras,
        extraType: last.extraType,
        isWicket: last.isWicket,
      };
    }

    case "TOP_BATTER": {
      const stats = new Map<string, { runs: number; ballsFaced: number }>();
      for (const b of balls) {
        const cur = stats.get(b.batter) ?? { runs: 0, ballsFaced: 0 };
        cur.runs += b.runs;
        if (b.extraType !== "wide") cur.ballsFaced += 1;
        stats.set(b.batter, cur);
      }
      const sorted = Array.from(stats.entries()).sort(
        (a, b) => b[1].runs - a[1].runs || a[1].ballsFaced - b[1].ballsFaced
      );
      if (sorted.length === 0) return { status: "No batting data yet" };
      return {
        batter: sorted[0][0],
        runs: sorted[0][1].runs,
        ballsFaced: sorted[0][1].ballsFaced,
      };
    }

    case "TOP_BOWLER": {
      const stats = new Map<string, { wickets: number; runsConceded: number }>();
      for (const b of balls) {
        const cur = stats.get(b.bowler) ?? { wickets: 0, runsConceded: 0 };
        if (b.isWicket) cur.wickets += 1;
        cur.runsConceded += b.runs + b.extras;
        stats.set(b.bowler, cur);
      }
      const sorted = Array.from(stats.entries()).sort(
        (a, b) =>
          b[1].wickets - a[1].wickets || a[1].runsConceded - b[1].runsConceded
      );
      if (sorted.length === 0) return { status: "No bowling data yet" };
      return {
        bowler: sorted[0][0],
        wickets: sorted[0][1].wickets,
        runsConceded: sorted[0][1].runsConceded,
      };
    }

    case "BOUNDARIES_COUNT": {
      let fours = 0;
      let sixes = 0;
      for (const b of balls) {
        if (b.runs === 4) fours += 1;
        if (b.runs === 6) sixes += 1;
      }
      return { fours, sixes, totalBoundaries: fours + sixes };
    }

    case "EXTRAS_BREAKDOWN": {
      let total = 0;
      let wides = 0;
      let noballs = 0;
      for (const b of balls) {
        total += b.extras;
        if (b.extraType === "wide") wides += b.extras;
        if (b.extraType === "noball") noballs += b.extras;
      }
      return { total, wides, noballs };
    }

    default:
      return {};
  }
}

export function formatVerifiedTemplate(
  queryId: MatchQueryId,
  data: Record<string, unknown>
): string {
  switch (queryId) {
    case "MATCH_SCORE":
      if (data.status) return String(data.status);
      return `${data.battingTeam} are ${data.runs}/${data.wickets} in ${data.overs} overs (RR ${data.runRate})${
        data.target ? `, chasing ${data.target}` : ""
      }.`;
    case "LAST_BALL":
      if (data.status) return String(data.status);
      return `Ball #${data.seq}: ${data.bowler} to ${data.batter}, ${data.runs} runs${
        data.extras ? ` + ${data.extras} ${data.extraType || "extra"}` : ""
      }${data.isWicket ? " (WICKET)" : ""}.`;
    case "TOP_BATTER":
      if (data.status) return String(data.status);
      return `${data.batter} leads with ${data.runs} runs off ${data.ballsFaced} balls.`;
    case "TOP_BOWLER":
      if (data.status) return String(data.status);
      return `${data.bowler} leads with ${data.wickets} wickets for ${data.runsConceded} runs.`;
    case "BOUNDARIES_COUNT":
      return `There have been ${data.fours} fours and ${data.sixes} sixes (${data.totalBoundaries} total boundaries).`;
    case "EXTRAS_BREAKDOWN":
      return `Total extras: ${data.total} (${data.wides} wides, ${data.noballs} no-balls).`;
    default:
      return "I can only answer questions about the current match data in the database.";
  }
}

export interface AskMatchResult {
  answer: string;
  refused: boolean;
  query: MatchQueryId;
  data: Record<string, unknown>;
  llmRejected?: boolean;
  unexpectedNumbers?: string[];
}

export async function askMatch(
  matchId: string,
  question: string,
  llmFn: LlmGenerateFn = generateWithServerLlm
): Promise<AskMatchResult> {
  // Step 1: Select query from fixed allowlist (with off-topic guard + fallback classifier)
  let queryId: MatchQueryId = fallbackClassifyQuery(question);

  if (queryId !== "UNSUPPORTED") {
    try {
      const rawChoice = await llmFn({
        systemPrompt: `You route cricket match questions to ONE query ID from this exact list: ${FIXED_MATCH_QUERIES.join(
          ", "
        )}. If the question asks for anything not answerable from live match ball-by-ball data (like weather, salaries, career stats, future winners, or off-topic facts), return UNSUPPORTED. Reply ONLY with JSON: {"query":"<ID>"}.`,
        prompt: question,
        timeoutMs: 2000,
      });
      const jsonMatch = rawChoice.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as { query?: string };
        if (
          parsed.query &&
          (FIXED_MATCH_QUERIES as readonly string[]).includes(parsed.query)
        ) {
          queryId = parsed.query as MatchQueryId;
        }
      }
    } catch {
      // Keep fallbackClassifyQuery result
    }
  }

  if (queryId === "UNSUPPORTED") {
    return {
      answer:
        "I can only answer questions about the current match data in the database (score, last ball, top batter, top bowler, boundaries, and extras).",
      refused: true,
      query: "UNSUPPORTED",
      data: {},
    };
  }

  // Step 2: Compute all numbers deterministically from Postgres
  const data = await executeFixedMatchQuery(matchId, queryId);

  // Step 3: Let LLM phrase the result, then reject any number not present in `data`
  try {
    const phrased = await llmFn({
      systemPrompt:
        "Phrase a concise 1-sentence answer using ONLY the facts and exact numbers in the provided JSON. Do NOT compute, round differently, or introduce any new numbers.",
      prompt: `Question: ${question}\nVerified DB result: ${JSON.stringify(data)}`,
      timeoutMs: 2000,
    });

    const check = validateNumbersInAnswer(phrased, data);
    if (!check.valid) {
      return {
        answer: formatVerifiedTemplate(queryId, data),
        refused: false,
        query: queryId,
        data,
        llmRejected: true,
        unexpectedNumbers: check.unexpectedNumbers,
      };
    }

    return {
      answer: phrased,
      refused: false,
      query: queryId,
      data,
    };
  } catch {
    return {
      answer: formatVerifiedTemplate(queryId, data),
      refused: false,
      query: queryId,
      data,
    };
  }
}
