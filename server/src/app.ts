import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import { ChatMessage } from "@prisma/client";
import { healthRouter } from "./routes/health";
import { authRouter } from "./routes/auth";
import { adminRouter } from "./routes/admin";
import { matchesRouter } from "./routes/matches";
import { predictionsRouter } from "./routes/predictions";
import { createChatRouter } from "./routes/chat";
import { createAskRouter } from "./routes/ask";
import { LlmModeratorFn } from "./services/moderationService";
import { LlmGenerateFn } from "./services/llmClient";
import { SlidingWindowRateLimiter } from "./services/rateLimiter";

export interface CreateAppOptions {
  onChatMessage?: (matchId: string, message: ChatMessage) => void;
  llmModerator?: LlmModeratorFn;
  llmGenerate?: LlmGenerateFn;
  chatRateLimiter?: SlidingWindowRateLimiter;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();

  app.use(cors());
  app.use(express.json());

  app.use("/api/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/matches", matchesRouter);
  app.use("/api/matches/:id", predictionsRouter);
  app.use(
    "/api/matches/:id",
    createChatRouter({
      onMessage: options.onChatMessage,
      llmModerator: options.llmModerator,
      rateLimiter: options.chatRateLimiter,
    })
  );
  app.use("/api/matches/:id", createAskRouter(options.llmGenerate));

  // Serve built React + Vite frontend from the same Express server
  const clientDistPath = path.resolve(__dirname, "../../client/dist");
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api") || req.path.startsWith("/ws")) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistPath, "index.html"));
    });
  }

  return app;
}
