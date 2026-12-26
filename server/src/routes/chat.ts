import { Router } from "express";
import { ChatMessage } from "@prisma/client";
import { prisma } from "../db";
import { requireAuth } from "../middleware/auth";
import {
  LlmModeratorFn,
  moderateChatMessage,
} from "../services/moderationService";
import { SlidingWindowRateLimiter } from "../services/rateLimiter";

export interface ChatRouterOptions {
  onMessage?: (matchId: string, message: ChatMessage) => void;
  llmModerator?: LlmModeratorFn;
  rateLimiter?: SlidingWindowRateLimiter;
}

export function createChatRouter(options: ChatRouterOptions = {}) {
  const router = Router({ mergeParams: true });
  const rateLimiter =
    options.rateLimiter ?? new SlidingWindowRateLimiter(5, 10_000);

  router.get("/chat", async (req, res) => {
    try {
      const matchId = (req.params as Record<string, string>).id;
      const match = await prisma.match.findUnique({ where: { id: matchId } });
      if (!match) {
        res.status(404).json({ error: "Match not found" });
        return;
      }

      const messages = await prisma.chatMessage.findMany({
        where: { matchId },
        orderBy: { createdAt: "desc" },
        take: 50,
      });

      res.status(200).json({ messages: messages.reverse() });
    } catch (err) {
      console.error("GET chat error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  router.post("/chat", requireAuth, async (req, res) => {
    try {
      const matchId = (req.params as Record<string, string>).id;
      const { text } = req.body ?? {};

      if (typeof text !== "string" || text.trim().length === 0 || text.trim().length > 500) {
        res.status(400).json({
          error: "Message text must be between 1 and 500 characters",
        });
        return;
      }

      const match = await prisma.match.findUnique({ where: { id: matchId } });
      if (!match) {
        res.status(404).json({ error: "Match not found" });
        return;
      }

      const userId = req.user!.id;
      const limit = rateLimiter.consume(userId);
      if (!limit.allowed) {
        res.status(429).json({
          error: "Rate limit exceeded: max 5 messages per 10 seconds",
          retryAfterMs: limit.retryAfterMs,
        });
        return;
      }

      const trimmed = text.trim();
      const mod = await moderateChatMessage(trimmed, options.llmModerator);
      if (!mod.allowed) {
        res.status(422).json({
          error: mod.reason || "Message rejected by moderation",
          method: mod.method,
        });
        return;
      }

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { name: true },
      });

      const message = await prisma.chatMessage.create({
        data: {
          matchId,
          userId,
          userName: user?.name ?? "Fan",
          text: trimmed,
        },
      });

      options.onMessage?.(matchId, message);
      res.status(201).json({ message });
    } catch (err) {
      console.error("POST chat error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  return router;
}
