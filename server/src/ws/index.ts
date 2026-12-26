import { Server as HttpServer } from "http";
import { WebSocket, WebSocketServer } from "ws";
import { Ball } from "@prisma/client";
import { prisma } from "../db";

export interface AttachWsOptions {
  heartbeatIntervalMs?: number;
  maxBufferedBytes?: number;
}

export interface MatchWebSocketServer {
  wss: WebSocketServer;
  broadcastBall: (ball: Ball) => void;
  broadcastEvent: (matchId: string, event: unknown) => void;
  close: () => void;
}

interface ClientState {
  ws: WebSocket;
  matchId: string;
  mode: "buffering" | "live";
  buffer: Ball[];
  lastSentSeq: number;
  isAlive: boolean;
}

const DEFAULT_HEARTBEAT_MS = 30_000;
const DEFAULT_MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MiB

export function attachWebSocketServer(
  server: HttpServer,
  options: AttachWsOptions = {}
): MatchWebSocketServer {
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_MS;
  const maxBufferedBytes = options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;

  const wss = new WebSocketServer({ server, path: "/ws" });
  const clientsByMatch = new Map<string, Set<ClientState>>();
  const stateByWs = new WeakMap<WebSocket, ClientState>();

  function removeClient(state: ClientState) {
    const set = clientsByMatch.get(state.matchId);
    if (set) {
      set.delete(state);
      if (set.size === 0) {
        clientsByMatch.delete(state.matchId);
      }
    }
  }

  function safeSendBall(state: ClientState, ball: Ball): boolean {
    if (state.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (state.ws.bufferedAmount > maxBufferedBytes) {
      // Slow-client protection: drop/terminate client so it cannot backpressure the server
      removeClient(state);
      state.ws.terminate();
      return false;
    }
    if (ball.seq <= state.lastSentSeq) {
      return true;
    }
    state.lastSentSeq = ball.seq;
    state.ws.send(JSON.stringify({ type: "ball", ball }));
    return true;
  }

  wss.on("connection", async (ws, req) => {
    const url = new URL(req.url || "/ws", "http://localhost");
    const matchId = url.searchParams.get("matchId")?.trim();
    const sinceParam = url.searchParams.get("since");

    if (!matchId) {
      ws.close(1008, "matchId is required");
      return;
    }

    let since = 0;
    if (sinceParam !== null && sinceParam !== "") {
      const parsed = Number(sinceParam);
      if (!Number.isInteger(parsed) || parsed < 0) {
        ws.close(1008, "Invalid since parameter");
        return;
      }
      since = parsed;
    }

    // Step 1: Subscribe immediately in buffering mode so no live balls are missed during DB catch-up
    const state: ClientState = {
      ws,
      matchId,
      mode: "buffering",
      buffer: [],
      lastSentSeq: since,
      isAlive: true,
    };

    stateByWs.set(ws, state);
    let matchSet = clientsByMatch.get(matchId);
    if (!matchSet) {
      matchSet = new Set();
      clientsByMatch.set(matchId, matchSet);
    }
    matchSet.add(state);

    ws.on("pong", () => {
      state.isAlive = true;
    });

    ws.on("close", () => {
      removeClient(state);
    });

    ws.on("error", () => {
      removeClient(state);
    });

    try {
      // Step 2: Fetch all stored balls after `since`
      const storedBalls = await prisma.ball.findMany({
        where: {
          matchId,
          seq: { gt: since },
        },
        orderBy: { seq: "asc" },
      });

      if (ws.readyState !== WebSocket.OPEN) {
        removeClient(state);
        return;
      }

      for (const ball of storedBalls) {
        if (!safeSendBall(state, ball)) {
          return;
        }
      }

      // Step 3: Flush buffered live balls in seq order, skipping duplicates
      if (state.buffer.length > 0) {
        state.buffer.sort((a, b) => a.seq - b.seq);
        for (const bufferedBall of state.buffer) {
          if (!safeSendBall(state, bufferedBall)) {
            return;
          }
        }
        state.buffer = [];
      }

      // Step 4: Switch to live mode (synchronous with flush above, so no gap)
      state.mode = "live";
    } catch (err) {
      console.error("WS catch-up error:", err);
      removeClient(state);
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(1011, "Internal server error");
      }
    }
  });

  // Heartbeat interval to detect dead connections
  const heartbeatTimer = setInterval(() => {
    for (const client of wss.clients) {
      const state = stateByWs.get(client);
      if (!state) continue;
      if (!state.isAlive) {
        removeClient(state);
        client.terminate();
        continue;
      }
      state.isAlive = false;
      client.ping();
    }
  }, heartbeatIntervalMs);

  function broadcastBall(ball: Ball) {
    const subscribers = clientsByMatch.get(ball.matchId);
    if (!subscribers || subscribers.size === 0) return;

    for (const state of Array.from(subscribers)) {
      if (state.mode === "buffering") {
        state.buffer.push(ball);
      } else {
        safeSendBall(state, ball);
      }
    }
  }

  function broadcastEvent(matchId: string, event: unknown) {
    const subscribers = clientsByMatch.get(matchId);
    if (!subscribers || subscribers.size === 0) return;
    const payload = JSON.stringify(event);
    for (const state of Array.from(subscribers)) {
      if (state.ws.readyState !== WebSocket.OPEN) continue;
      if (state.ws.bufferedAmount > maxBufferedBytes) {
        removeClient(state);
        state.ws.terminate();
        continue;
      }
      state.ws.send(payload);
    }
  }

  function close() {
    clearInterval(heartbeatTimer);
    for (const client of wss.clients) {
      client.terminate();
    }
    wss.close();
    clientsByMatch.clear();
  }

  return { wss, broadcastBall, broadcastEvent, close };
}
