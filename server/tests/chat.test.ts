import http from "http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import WebSocket from "ws";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { attachWebSocketServer, MatchWebSocketServer } from "../src/ws";
import { ensureDemoMatch } from "../src/simulator/demoSimulator";
import { SlidingWindowRateLimiter } from "../src/services/rateLimiter";

describe("Chat, Rate Limit & LLM Moderation Tests", () => {
  let server: http.Server;
  let wsServer: MatchWebSocketServer;
  let wsBaseUrl: string;
  let rateLimiter: SlidingWindowRateLimiter;
  let mockLlmShouldThrow = false;
  let mockLlmAllowed = true;

  const app = createApp({
    onChatMessage: (matchId, message) => {
      wsServer?.broadcastEvent(matchId, { type: "chat", message });
    },
    llmModerator: async () => {
      if (mockLlmShouldThrow) {
        throw new Error("LLM service unavailable");
      }
      return {
        allowed: mockLlmAllowed,
        reason: mockLlmAllowed ? undefined : "Flagged by LLM",
      };
    },
    chatRateLimiter: (rateLimiter = new SlidingWindowRateLimiter(5, 10_000)),
  });

  beforeAll(async () => {
    await prisma.$connect();
    server = http.createServer(app);
    wsServer = attachWebSocketServer(server, { heartbeatIntervalMs: 5000 });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address() as { port: number };
        wsBaseUrl = `ws://127.0.0.1:${addr.port}/ws`;
        resolve();
      });
    });
  });

  beforeEach(async () => {
    mockLlmShouldThrow = false;
    mockLlmAllowed = true;
    rateLimiter.reset();
    await prisma.chatMessage.deleteMany();
    await prisma.match.deleteMany({ where: { id: "demo" } });
    await prisma.user.deleteMany();
    await ensureDemoMatch();
  });

  afterAll(async () => {
    wsServer.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.chatMessage.deleteMany();
    await prisma.match.deleteMany({ where: { id: "demo" } });
    await prisma.user.deleteMany();
    await prisma.$disconnect();
  });

  it("enforces max 5 messages per 10 seconds per user", async () => {
    const signup = await request(app).post("/api/auth/signup").send({
      email: "chatter@example.com",
      password: "password123",
      name: "Chatter",
    });
    const token = signup.body.token;

    for (let i = 1; i <= 5; i++) {
      const res = await request(app)
        .post("/api/matches/demo/chat")
        .set("Authorization", `Bearer ${token}`)
        .send({ text: `Go India! #${i}` });
      expect(res.status).toBe(201);
    }

    const sixth = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "Message 6 should be rate limited" });
    expect(sixth.status).toBe(429);
  });

  it("returns 422 when LLM flags abuse, and falls back to word-list if LLM fails", async () => {
    const signup = await request(app).post("/api/auth/signup").send({
      email: "mod@example.com",
      password: "password123",
      name: "Mod Tester",
    });
    const token = signup.body.token;

    // 1. LLM flags abuse -> 422
    mockLlmAllowed = false;
    const llmRejected = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "subtle toxic message" });
    expect(llmRejected.status).toBe(422);

    // 2. LLM fails -> fallback word-list catches abuse -> 422
    mockLlmShouldThrow = true;
    const fallbackRejected = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "you are an idiot" });
    expect(fallbackRejected.status).toBe(422);
    expect(fallbackRejected.body.method).toBe("wordlist");

    // 3. LLM fails -> fallback word-list allows clean message -> 201
    const fallbackAllowed = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "What a cover drive!" });
    expect(fallbackAllowed.status).toBe(201);
  });

  it("broadcasts clean chat messages in realtime over /ws", async () => {
    const signup = await request(app).post("/api/auth/signup").send({
      email: "livechat@example.com",
      password: "password123",
      name: "Live Chatter",
    });
    const token = signup.body.token;

    const ws = new WebSocket(`${wsBaseUrl}?matchId=demo&since=0`);
    await new Promise<void>((resolve) => ws.once("open", () => resolve()));

    const receivedPromise = new Promise<{ type: string; message: { text: string } }>(
      (resolve) => {
        ws.on("message", (data) => {
          const parsed = JSON.parse(data.toString());
          if (parsed.type === "chat") {
            resolve(parsed);
          }
        });
      }
    );

    const postRes = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "Sixer!" });
    expect(postRes.status).toBe(201);

    const wsMsg = await receivedPromise;
    expect(wsMsg.type).toBe("chat");
    expect(wsMsg.message.text).toBe("Sixer!");

    ws.close();
  });
});
