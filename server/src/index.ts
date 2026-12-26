import http from "http";
import { config } from "./config";
import { createApp } from "./app";
import { attachWebSocketServer } from "./ws";
import { prisma } from "./db";
import { startDemoSimulator } from "./simulator/demoSimulator";
import { scoreOverIfCompleted } from "./services/predictionService";
import { CommentaryQueue } from "./services/commentaryService";

let broadcastEventFn: (matchId: string, event: unknown) => void = () => {};

const app = createApp({
  onChatMessage: (matchId, message) => {
    broadcastEventFn(matchId, { type: "chat", message });
  },
});

const server = http.createServer(app);
const { broadcastBall, broadcastEvent, close: closeWs } =
  attachWebSocketServer(server);
broadcastEventFn = broadcastEvent;

const commentaryQueue = new CommentaryQueue({
  onCommentary: (event) => {
    broadcastEvent(event.matchId, event);
  },
});

const stopSimulator = startDemoSimulator(async (ball) => {
  // 1. Broadcast the ball first
  broadcastBall(ball);
  // 2. Generate one-line commentary asynchronously in queue and send as separate message
  commentaryQueue.enqueue(ball);

  // Check if any over in this innings just completed and score predictions
  try {
    const match = await prisma.match.findUnique({
      where: { id: ball.matchId },
      select: { oversLimit: true },
    });
    const oversLimit = match?.oversLimit ?? 2;
    for (let over = 1; over <= oversLimit; over++) {
      const res = await scoreOverIfCompleted(
        ball.matchId,
        ball.loopNumber,
        ball.innings,
        over
      );
      if (res.scored && res.leaderboard) {
        broadcastEvent(ball.matchId, {
          type: "leaderboard",
          matchId: ball.matchId,
          leaderboard: res.leaderboard,
        });
      }
    }
  } catch (err) {
    console.error("Prediction scoring error:", err);
  }
});

server.listen(config.port, () => {
  console.log(`Krikbuzz Live listening on port ${config.port}`);
});

async function shutdown() {
  stopSimulator();
  closeWs();
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
