import { describe, expect, it } from "vitest";
import {
  BallInput,
  computeScorecard,
  formatBallBadge,
  formatOvers,
  getCurrentLoopBalls,
  isLegalDelivery,
} from "../src/domain/scorecard";

function makeBall(overrides: Partial<BallInput>): BallInput {
  return {
    seq: 1,
    innings: 1,
    battingTeam: "IND",
    bowlingTeam: "AUS",
    runs: 0,
    extras: 0,
    extraType: null,
    isWicket: false,
    isInningsEnd: false,
    ...overrides,
  };
}

describe("Scorecard pure functions", () => {
  it("formats overs from legal ball counts only", () => {
    expect(formatOvers(0)).toBe("0.0");
    expect(formatOvers(1)).toBe("0.1");
    expect(formatOvers(5)).toBe("0.5");
    expect(formatOvers(6)).toBe("1.0");
    expect(formatOvers(7)).toBe("1.1");
    expect(formatOvers(12)).toBe("2.0");
  });

  it("identifies legal vs illegal deliveries (wides and no-balls)", () => {
    expect(isLegalDelivery({ extraType: null })).toBe(true);
    expect(isLegalDelivery({ extraType: undefined })).toBe(true);
    expect(isLegalDelivery({ extraType: "wide" })).toBe(false);
    expect(isLegalDelivery({ extraType: "noball" })).toBe(false);
  });

  it("formats ball badges for runs, wides, no-balls, and wickets", () => {
    expect(formatBallBadge({ runs: 4, extras: 0, extraType: null, isWicket: false })).toBe("4");
    expect(formatBallBadge({ runs: 0, extras: 0, extraType: null, isWicket: true })).toBe("W");
    expect(formatBallBadge({ runs: 0, extras: 1, extraType: "wide", isWicket: false })).toBe("Wd");
    expect(formatBallBadge({ runs: 0, extras: 2, extraType: "wide", isWicket: false })).toBe("Wd+1");
    expect(formatBallBadge({ runs: 0, extras: 1, extraType: "noball", isWicket: false })).toBe("Nb");
    expect(formatBallBadge({ runs: 6, extras: 1, extraType: "noball", isWicket: false })).toBe("Nb+6");
  });

  it("computes empty scorecard for no balls", () => {
    expect(computeScorecard([])).toEqual({
      currentInnings: 1,
      innings: [],
      target: null,
      lastSeq: 0,
    });
  });

  it("counts legal balls for overs while adding runs from wides and no-balls", () => {
    const balls: BallInput[] = [
      makeBall({ seq: 1, runs: 4 }),
      makeBall({ seq: 2, runs: 0, extras: 1, extraType: "wide" }),
      makeBall({ seq: 3, runs: 6, extras: 1, extraType: "noball" }),
      makeBall({ seq: 4, runs: 1 }),
      makeBall({ seq: 5, runs: 0, isWicket: true }),
    ];

    const sc = computeScorecard(balls, 2);
    expect(sc.lastSeq).toBe(5);
    expect(sc.currentInnings).toBe(1);
    expect(sc.innings).toHaveLength(1);

    const inn1 = sc.innings[0];
    expect(inn1.runs).toBe(13); // 4 + 1(wd) + 7(nb+6) + 1 + 0
    expect(inn1.wickets).toBe(1);
    expect(inn1.legalBalls).toBe(3); // wide and noball do not count as legal balls
    expect(inn1.overs).toBe("0.3");
    expect(inn1.extras).toEqual({ total: 2, wides: 1, noballs: 1 });
    expect(inn1.isCompleted).toBe(false);
    expect(inn1.currentOver).toEqual(["4", "Wd", "Nb+6", "1", "W"]);
  });

  it("completes innings on oversLimit, 10 wickets, or explicit isInningsEnd and sets target for innings 2", () => {
    const balls: BallInput[] = [
      // 1-over innings (6 legal balls)
      makeBall({ seq: 1, innings: 1, runs: 6 }),
      makeBall({ seq: 2, innings: 1, runs: 4 }),
      makeBall({ seq: 3, innings: 1, runs: 0, isWicket: true }),
      makeBall({ seq: 4, innings: 1, runs: 2 }),
      makeBall({ seq: 5, innings: 1, runs: 1 }),
      makeBall({ seq: 6, innings: 1, runs: 0, isInningsEnd: true }),
      // Innings 2 begins
      makeBall({
        seq: 7,
        innings: 2,
        battingTeam: "AUS",
        bowlingTeam: "IND",
        runs: 4,
      }),
    ];

    const sc = computeScorecard(balls, 1);
    expect(sc.currentInnings).toBe(2);
    expect(sc.target).toBe(14); // 13 + 1
    expect(sc.innings[0].isCompleted).toBe(true);
    expect(sc.innings[0].overs).toBe("1.0");
    expect(sc.innings[1].runs).toBe(4);
    expect(sc.innings[1].overs).toBe("0.1");
    expect(sc.innings[1].isCompleted).toBe(false);
  });

  it("filters to the latest loopNumber via getCurrentLoopBalls", () => {
    const balls = [
      makeBall({ seq: 1, loopNumber: 1, runs: 6 }),
      makeBall({ seq: 2, loopNumber: 2, runs: 1 }),
      makeBall({ seq: 3, loopNumber: 2, runs: 4 }),
    ];
    const current = getCurrentLoopBalls(balls);
    expect(current.map((b) => b.seq)).toEqual([2, 3]);
    expect(computeScorecard(current).innings[0].runs).toBe(5);
  });
});
