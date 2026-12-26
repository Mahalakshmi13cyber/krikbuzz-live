import { useEffect, useRef, useState } from "react";

export interface LiveBall {
  id: string;
  matchId: string;
  seq: number;
  loopNumber: number;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  extras: number;
  extraType: string | null;
  isWicket: boolean;
  wicketType: string | null;
  isInningsEnd: boolean;
  batter: string;
  bowler: string;
  commentary: string;
  createdAt: string;
}

export interface OfflineScorecardSummary {
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate?: number;
  target?: number | null;
  recentBalls?: string[];
  updatedAt: string;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  predictionsCount: number;
}

export interface ChatMsg {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export type SocketStatus = "connecting" | "connected" | "reconnecting" | "offline";

export function useMatchSocket(matchId: string) {
  const storageKey = `kb_offline_scorecard_${matchId}`;

  const [balls, setBalls] = useState<LiveBall[]>([]);
  const [cachedScorecard, setCachedScorecard] =
    useState<OfflineScorecardSummary | null>(() => {
      try {
        const raw = localStorage.getItem(storageKey);
        return raw ? (JSON.parse(raw) as OfflineScorecardSummary) : null;
      } catch {
        return null;
      }
    });
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMsg[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [status, setStatus] = useState<SocketStatus>("connecting");
  const [lastSeq, setLastSeq] = useState<number>(0);

  const lastSeqRef = useRef<number>(0);
  const seenSeqsRef = useRef<Set<number>>(new Set());
  const commentaryBySeqRef = useRef<Map<number, string>>(new Map());

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => {
      setIsOnline(false);
      setStatus("offline");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingInitial(true);
    setLoadError(null);

    Promise.allSettled([
      fetch("/api/matches").then((r) => (r.ok ? r.json() : Promise.reject())),
      fetch(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`).then((r) =>
        r.ok ? r.json() : Promise.reject()
      ),
      fetch(`/api/matches/${encodeURIComponent(matchId)}/chat`).then((r) =>
        r.ok ? r.json() : Promise.reject()
      ),
    ])
      .then(([matchesRes, lbRes, chatRes]) => {
        if (!active) return;

        if (matchesRes.status === "fulfilled" && Array.isArray(matchesRes.value?.matches)) {
          const match = matchesRes.value.matches.find(
            (m: { id: string }) => m.id === matchId
          );
          const inn = match?.scorecard?.innings?.slice(-1)[0];
          if (inn) {
            const snap: OfflineScorecardSummary = {
              battingTeam: inn.battingTeam,
              bowlingTeam: inn.bowlingTeam,
              runs: inn.runs,
              wickets: inn.wickets,
              overs: inn.overs,
              runRate: inn.runRate,
              target: match.scorecard.target ?? null,
              recentBalls: inn.recentBalls ?? [],
              updatedAt: new Date().toISOString(),
            };
            setCachedScorecard(snap);
            try {
              localStorage.setItem(storageKey, JSON.stringify(snap));
            } catch {
              // ignore storage quota errors
            }
          }
        } else if (!navigator.onLine) {
          setLoadError(null); // Offline mode uses cached scorecard gracefully
        } else {
          setLoadError("Could not load match metadata.");
        }

        if (lbRes.status === "fulfilled" && lbRes.value?.leaderboard) {
          setLeaderboard(lbRes.value.leaderboard);
        }
        if (chatRes.status === "fulfilled" && chatRes.value?.messages) {
          setChatMessages(chatRes.value.messages);
        }
      })
      .finally(() => {
        if (active) setLoadingInitial(false);
      });

    return () => {
      active = false;
    };
  }, [matchId, storageKey]);

  useEffect(() => {
    let unmounted = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;

    function connect() {
      if (unmounted) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setStatus("offline");
        retryTimer = window.setTimeout(connect, 2000);
        return;
      }

      setStatus(attempt === 0 ? "connecting" : "reconnecting");

      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(
        matchId
      )}&since=${lastSeqRef.current}`;

      ws = new WebSocket(url);

      ws.onopen = () => {
        if (unmounted) return;
        attempt = 0;
        setStatus("connected");
      };

      ws.onmessage = (event) => {
        if (unmounted) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "ball" && msg.ball) {
            const ball: LiveBall = msg.ball;
            if (seenSeqsRef.current.has(ball.seq)) return;
            seenSeqsRef.current.add(ball.seq);

            const queuedCommentary = commentaryBySeqRef.current.get(ball.seq);
            const enrichedBall = queuedCommentary
              ? { ...ball, commentary: queuedCommentary }
              : ball;

            if (ball.seq > lastSeqRef.current) {
              lastSeqRef.current = ball.seq;
              setLastSeq(ball.seq);
            }

            setBalls((prev) => {
              const next = [...prev, enrichedBall];
              next.sort((a, b) => a.seq - b.seq);
              return next;
            });
          } else if (
            msg.type === "commentary" &&
            typeof msg.seq === "number" &&
            msg.text
          ) {
            commentaryBySeqRef.current.set(msg.seq, msg.text);
            setBalls((prev) =>
              prev.map((b) =>
                b.seq === msg.seq ? { ...b, commentary: msg.text } : b
              )
            );
          } else if (msg.type === "leaderboard" && Array.isArray(msg.leaderboard)) {
            setLeaderboard(msg.leaderboard);
          } else if (msg.type === "chat" && msg.message) {
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === msg.message.id)) return prev;
              return [...prev, msg.message].slice(-50);
            });
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setStatus(navigator.onLine ? "reconnecting" : "offline");
        const delay = Math.min(5000, 500 * Math.pow(2, attempt));
        attempt += 1;
        retryTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    }

    connect();

    return () => {
      unmounted = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      ws?.close();
    };
  }, [matchId]);

  // Persist latest live summary to localStorage for offline PWA scorecard
  useEffect(() => {
    if (balls.length === 0) return;
    const maxLoop = balls.reduce((m, b) => Math.max(m, b.loopNumber), 1);
    const loopBalls = balls.filter((b) => b.loopNumber === maxLoop);
    const currentInnings = loopBalls[loopBalls.length - 1]?.innings ?? 1;
    const innBalls = loopBalls.filter((b) => b.innings === currentInnings);
    const runs = innBalls.reduce((s, b) => s + b.runs + b.extras, 0);
    const wickets = innBalls.filter((b) => b.isWicket).length;
    const legal = innBalls.filter(
      (b) => b.extraType !== "wide" && b.extraType !== "noball"
    ).length;
    const overs = `${Math.floor(legal / 6)}.${legal % 6}`;
    const snap: OfflineScorecardSummary = {
      battingTeam: innBalls[0]?.battingTeam ?? "IND",
      bowlingTeam: innBalls[0]?.bowlingTeam ?? "AUS",
      runs,
      wickets,
      overs,
      runRate: legal > 0 ? Number(((runs * 6) / legal).toFixed(2)) : 0,
      updatedAt: new Date().toISOString(),
    };
    setCachedScorecard(snap);
    try {
      localStorage.setItem(storageKey, JSON.stringify(snap));
    } catch {
      // ignore
    }
  }, [balls, storageKey]);

  return {
    balls,
    cachedScorecard,
    leaderboard,
    chatMessages,
    loadingInitial,
    loadError,
    isOnline,
    status,
    lastSeq,
  };
}
