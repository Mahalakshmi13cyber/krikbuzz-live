import http from "http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { attachWebSocketServer, MatchWebSocketServer } from "../src/ws";
import {
  DEMO_MATCH_ID,
  emitNextDemoBall,
  ensureDemoMatch,
} from "../src/simulator/demoSimulator";

interface ReceivedBall {
  seq: number;
  receivedAt: number;
}

function connectWsClient(url: string): Promise<{
  ws: WebSocket;
  received: ReceivedBall[];
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const received: ReceivedBall[] = [];

    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === "ball" && msg.ball) {
        received.push({ seq: msg.ball.seq, receivedAt: Date.now() });
      }
    });

    ws.once("open", () => resolve({ ws, received }));
    ws.once("error", reject);
  });
}

async function waitForCount(
  arr: ReceivedBall[],
  expectedCount: number,
  timeoutMs = 5000
): Promise<void> {
  const start = Date.now();
  while (arr.length < expectedCount) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(
        `Timed out waiting for ${expectedCount} balls (got ${arr.length})`
      );
    }
    await new Promise((r) => setTimeout(r, 15));
  }
}

describe("WebSocket /ws Load, Catch-Up & Reconnect Tests", () => {
  let server: http.Server;
  let wsServer: MatchWebSocketServer;
  let baseUrl: string;

  beforeAll(async () => {
    await prisma.$connect();
    const app = createApp();
    server = http.createServer(app);
    wsServer = attachWebSocketServer(server, { heartbeatIntervalMs: 5000 });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address() as { port: number };
        baseUrl = `ws://127.0.0.1:${addr.port}/ws`;
        resolve();
      });
    });
  });

  beforeEach(async () => {
    await prisma.ball.deleteMany({ where: { matchId: DEMO_MATCH_ID } });
    await prisma.match.deleteMany({ where: { id: DEMO_MATCH_ID } });
    await ensureDemoMatch();
  });

  afterAll(async () => {
    wsServer.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.ball.deleteMany({ where: { matchId: DEMO_MATCH_ID } });
    await prisma.match.deleteMany({ where: { id: DEMO_MATCH_ID } });
    await prisma.$disconnect();
  });

  it("delivers every ball within 1s to 50 concurrent clients and handles disconnect/reconnect with no gaps", async () => {
    const CLIENT_COUNT = 50;
    const INITIAL_BALLS = 10;

    // 1. Connect 50 concurrent clients with since=0
    const clients = await Promise.all(
      Array.from({ length: CLIENT_COUNT }, () =>
        connectWsClient(`${baseUrl}?matchId=${DEMO_MATCH_ID}&since=0`)
      )
    );

    const sentAtBySeq = new Map<number, number>();

    // 2. Emit 10 balls and broadcast to all 50 clients
    for (let i = 0; i < INITIAL_BALLS; i++) {
      const ball = await emitNextDemoBall();
      sentAtBySeq.set(ball.seq, Date.now());
      wsServer.broadcastBall(ball);
    }

    // 3. Verify all 50 clients received all 10 balls in exact order within 1000ms
    await Promise.all(
      clients.map((c) => waitForCount(c.received, INITIAL_BALLS, 5000))
    );

    const expectedSeqs = Array.from({ length: INITIAL_BALLS }, (_, i) => i + 1);
    for (const c of clients) {
      expect(c.received.map((r) => r.seq)).toEqual(expectedSeqs);
      for (const r of c.received) {
        const sentAt = sentAtBySeq.get(r.seq)!;
        const latencyMs = r.receivedAt - sentAt;
        expect(latencyMs).toBeLessThan(1000);
      }
    }

    // 4. Disconnect client 0 after seq=10
    const disconnected = clients[0];
    disconnected.ws.close();
    await new Promise((r) => setTimeout(r, 50));

    // 5. Emit balls 11, 12, 13 while client 0 is disconnected
    for (let i = 0; i < 3; i++) {
      const ball = await emitNextDemoBall();
      wsServer.broadcastBall(ball);
    }

    // 6. Reconnect client 0 with since=10 while concurrently emitting ball 14
    const reconnectPromise = connectWsClient(
      `${baseUrl}?matchId=${DEMO_MATCH_ID}&since=10`
    );
    const ball14Promise = emitNextDemoBall().then((b) => {
      wsServer.broadcastBall(b);
      return b;
    });

    const [reconnected] = await Promise.all([reconnectPromise, ball14Promise]);

    await waitForCount(reconnected.received, 4, 5000);
    // Give a brief moment to ensure no duplicate arrives
    await new Promise((r) => setTimeout(r, 50));

    expect(reconnected.received.map((r) => r.seq)).toEqual([11, 12, 13, 14]);

    // Clean up all open sockets
    reconnected.ws.close();
    for (let i = 1; i < clients.length; i++) {
      clients[i].ws.close();
    }
  });
});
