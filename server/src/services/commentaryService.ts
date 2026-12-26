import { generateWithServerLlm, LlmGenerateFn } from "./llmClient";

export interface BallCommentaryInput {
  matchId: string;
  seq: number;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  extras: number;
  extraType?: string | null;
  isWicket: boolean;
  wicketType?: string | null;
  isInningsEnd?: boolean;
  batter: string;
  bowler: string;
}

export interface CommentaryEvent {
  type: "commentary";
  matchId: string;
  seq: number;
  text: string;
  method: "llm" | "template";
}

export function templateCommentary(ball: BallCommentaryInput): string {
  const suffix = ball.isInningsEnd ? " End of the innings!" : "";
  if (ball.isWicket) {
    return `WICKET! ${ball.bowler} dismisses ${ball.batter} (${ball.wicketType || "out"})!${suffix}`;
  }
  if (ball.extraType === "wide") {
    return `Wide ball from ${ball.bowler} to ${ball.batter}, ${ball.extras} extra.${suffix}`;
  }
  if (ball.extraType === "noball") {
    return `No-ball by ${ball.bowler}! ${ball.batter} takes ${ball.runs} off the bat.${suffix}`;
  }
  if (ball.runs === 6) {
    return `SIX! ${ball.batter} launches ${ball.bowler} into the stands!${suffix}`;
  }
  if (ball.runs === 4) {
    return `FOUR! ${ball.batter} pierces the field off ${ball.bowler}!${suffix}`;
  }
  if (ball.runs === 0) {
    return `Dot ball — ${ball.bowler} keeps ${ball.batter} quiet.${suffix}`;
  }
  return `${ball.batter} works ${ball.bowler} for ${ball.runs} run${ball.runs === 1 ? "" : "s"}.${suffix}`;
}

export async function generateBallCommentaryLine(
  ball: BallCommentaryInput,
  llmFn: LlmGenerateFn = generateWithServerLlm,
  timeoutMs = 2000
): Promise<{ text: string; method: "llm" | "template" }> {
  const ballDataOnly = {
    battingTeam: ball.battingTeam,
    bowlingTeam: ball.bowlingTeam,
    batter: ball.batter,
    bowler: ball.bowler,
    runs: ball.runs,
    extras: ball.extras,
    extraType: ball.extraType ?? null,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType ?? null,
    isInningsEnd: Boolean(ball.isInningsEnd),
  };

  try {
    const llmPromise = llmFn({
      systemPrompt:
        "You are a live cricket commentator. Write exactly ONE short, energetic sentence describing ONLY this delivery. Do not invent any score totals or facts not in the JSON.",
      prompt: `Ball data: ${JSON.stringify(ballDataOnly)}`,
      timeoutMs,
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Commentary timeout")), timeoutMs)
    );

    const raw = await Promise.race([llmPromise, timeoutPromise]);
    const singleLine = raw.replace(/\s+/g, " ").trim();
    if (!singleLine) {
      return { text: templateCommentary(ball), method: "template" };
    }
    return { text: singleLine, method: "llm" };
  } catch {
    return { text: templateCommentary(ball), method: "template" };
  }
}

export class CommentaryQueue {
  private readonly queue: BallCommentaryInput[] = [];
  private processing = false;
  private drainResolvers: Array<() => void> = [];
  private readonly llmFn: LlmGenerateFn;
  private readonly timeoutMs: number;
  private readonly onCommentary: (event: CommentaryEvent) => void | Promise<void>;

  constructor(options: {
    onCommentary: (event: CommentaryEvent) => void | Promise<void>;
    llmFn?: LlmGenerateFn;
    timeoutMs?: number;
  }) {
    this.onCommentary = options.onCommentary;
    this.llmFn = options.llmFn ?? generateWithServerLlm;
    this.timeoutMs = options.timeoutMs ?? 2000;
  }

  enqueue(ball: BallCommentaryInput): void {
    this.queue.push(ball);
    if (!this.processing) {
      void this.processLoop();
    }
  }

  private async processLoop(): Promise<void> {
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const ball = this.queue.shift()!;
        const { text, method } = await generateBallCommentaryLine(
          ball,
          this.llmFn,
          this.timeoutMs
        );
        await this.onCommentary({
          type: "commentary",
          matchId: ball.matchId,
          seq: ball.seq,
          text,
          method,
        });
      }
    } finally {
      this.processing = false;
      const resolvers = this.drainResolvers.splice(0);
      for (const r of resolvers) r();
    }
  }

  drain(): Promise<void> {
    if (!this.processing && this.queue.length === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.drainResolvers.push(resolve);
    });
  }
}
