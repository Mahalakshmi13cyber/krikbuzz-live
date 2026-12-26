export interface ModerationResult {
  allowed: boolean;
  method: "llm" | "wordlist";
  reason?: string;
}

export type LlmModeratorFn = (
  text: string
) => Promise<{ allowed: boolean; reason?: string }>;

const ABUSE_WORDS = [
  "fuck",
  "shit",
  "bitch",
  "asshole",
  "bastard",
  "dick",
  "cunt",
  "slut",
  "whore",
  "motherfucker",
  "idiot",
  "moron",
  "loser",
  "kill yourself",
  "kys",
  "scam",
  "cheat",
];

const ABUSE_REGEXES = ABUSE_WORDS.map(
  (w) => new RegExp(`\\b${w.replace(/\s+/g, "\\s+")}\\b`, "i")
);

export function moderateWithWordList(text: string): ModerationResult {
  for (const regex of ABUSE_REGEXES) {
    if (regex.test(text)) {
      return {
        allowed: false,
        method: "wordlist",
        reason: "Contains prohibited language",
      };
    }
  }
  return { allowed: true, method: "wordlist" };
}

export async function defaultLlmModerator(
  text: string
): Promise<{ allowed: boolean; reason?: string }> {
  const apiKey =
    process.env.LLM_MODERATION_API_KEY || process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("No LLM moderation API key configured");
  }

  const res = await fetch("https://api.openai.com/v1/moderations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ input: text }),
    signal: AbortSignal.timeout(3000),
  });

  if (!res.ok) {
    throw new Error(`LLM moderation HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    results?: Array<{ flagged?: boolean }>;
  };
  const flagged = Boolean(data.results?.[0]?.flagged);
  return flagged
    ? { allowed: false, reason: "Flagged by LLM moderation" }
    : { allowed: true };
}

export async function moderateChatMessage(
  text: string,
  llmFn: LlmModeratorFn = defaultLlmModerator
): Promise<ModerationResult> {
  try {
    const res = await llmFn(text);
    return {
      allowed: res.allowed,
      reason: res.reason,
      method: "llm",
    };
  } catch {
    return moderateWithWordList(text);
  }
}
