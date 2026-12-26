import { Router } from "express";
import { prisma } from "../db";
import { LlmGenerateFn } from "../services/llmClient";
import { askMatch } from "../services/askMatchService";

export function createAskRouter(llmFn?: LlmGenerateFn) {
  const router = Router({ mergeParams: true });

  router.post("/ask", async (req, res) => {
    try {
      const matchId = (req.params as Record<string, string>).id;
      const { question } = req.body ?? {};

      if (typeof question !== "string" || question.trim().length === 0 || question.trim().length > 300) {
        res.status(400).json({
          error: "Question must be between 1 and 300 characters",
        });
        return;
      }

      const match = await prisma.match.findUnique({ where: { id: matchId } });
      if (!match) {
        res.status(404).json({ error: "Match not found" });
        return;
      }

      const result = await askMatch(matchId, question.trim(), llmFn);
      res.status(200).json(result);
    } catch (err) {
      console.error("POST ask error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  return router;
}
