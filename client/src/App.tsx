import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { LiveBall, useMatchSocket } from "./hooks/useMatchSocket";

interface User {
  id: string;
  email: string;
  name: string;
  role: "fan" | "admin";
}

const BUCKETS = ["0-5", "6-9", "10-14", "15+"] as const;
const TABS = [
  { id: "feed", label: "Feed" },
  { id: "predict", label: "Predict" },
  { id: "chat", label: "Chat" },
  { id: "ask", label: "Ask AI" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function formatBadge(ball: LiveBall): string {
  if (ball.extraType === "wide") return ball.extras > 1 ? `Wd+${ball.extras - 1}` : "Wd";
  if (ball.extraType === "noball") return ball.runs > 0 ? `Nb+${ball.runs}` : "Nb";
  if (ball.isWicket) return "W";
  return String(ball.runs);
}

function badgeClass(ball: LiveBall): string {
  if (ball.isWicket) return "badge wicket";
  if (ball.runs === 4 || ball.runs === 6) return "badge boundary";
  if (ball.extraType) return "badge extra";
  return "badge";
}

function computeClientSummary(balls: LiveBall[]) {
  if (balls.length === 0) return null;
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
  const runRate = legal > 0 ? Number(((runs * 6) / legal).toFixed(2)) : 0;
  const battingTeam = innBalls[0]?.battingTeam ?? "IND";
  const bowlingTeam = innBalls[0]?.bowlingTeam ?? "AUS";
  return {
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    overs,
    runRate,
    currentInnings,
    recent: innBalls.slice(-6),
  };
}

export default function App() {
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [activeTab, setActiveTab] = useState<TabId>("feed");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [predictMsg, setPredictMsg] = useState<string | null>(null);
  const [predictError, setPredictError] = useState<string | null>(null);
  const [predictLoading, setPredictLoading] = useState(false);

  const [chatText, setChatText] = useState("");
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatLoading, setChatLoading] = useState(false);

  const [askQuestion, setAskQuestion] = useState("");
  const [askAnswer, setAskAnswer] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const [askLoading, setAskLoading] = useState(false);

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const {
    balls,
    cachedScorecard,
    leaderboard,
    chatMessages,
    loadingInitial,
    loadError,
    isOnline,
    status,
    lastSeq,
  } = useMatchSocket("demo");

  const summary = useMemo(() => computeClientSummary(balls), [balls]);
  const latestBalls = useMemo(() => [...balls].reverse().slice(0, 12), [balls]);

  useEffect(() => {
    const token = localStorage.getItem("kb_token");
    if (token) {
      fetch("/api/auth/me", {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((res) => (res.ok ? res.json() : Promise.reject()))
        .then((data) => setUser(data.user))
        .catch(() => localStorage.removeItem("kb_token"));
    }
  }, []);

  // Escape key clears transient error banners
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setAuthError(null);
        setPredictError(null);
        setChatError(null);
        setAskError(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    else if (e.key === "ArrowLeft") nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") nextIndex = 0;
    else if (e.key === "End") nextIndex = TABS.length - 1;

    if (nextIndex !== null) {
      e.preventDefault();
      setActiveTab(TABS[nextIndex].id);
      tabRefs.current[nextIndex]?.focus();
    }
  }

  async function handleAuth(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const endpoint = authMode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const payload =
        authMode === "signup" ? { name, email, password } : { email, password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || "Authentication failed");
        return;
      }

      localStorage.setItem("kb_token", data.token);
      setUser(data.user);
    } catch {
      setAuthError("Network error while authenticating.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function submitPrediction(bucket: string) {
    setPredictMsg(null);
    setPredictError(null);
    const token = localStorage.getItem("kb_token");
    if (!token) {
      setPredictError("Please log in below to submit a prediction.");
      return;
    }
    setPredictLoading(true);
    try {
      const res = await fetch("/api/matches/demo/predictions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ bucket }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPredictError(data.error || "Prediction failed");
        return;
      }
      setPredictMsg(`Locked in "${bucket}" for Over ${data.prediction.overNumber}!`);
    } catch {
      setPredictError("Network error submitting prediction.");
    } finally {
      setPredictLoading(false);
    }
  }

  async function sendChat(e: FormEvent) {
    e.preventDefault();
    setChatError(null);
    const token = localStorage.getItem("kb_token");
    if (!token) {
      setChatError("Please log in below to join the chat.");
      return;
    }
    if (!chatText.trim()) return;
    setChatLoading(true);
    try {
      const res = await fetch("/api/matches/demo/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: chatText }),
      });
      const data = await res.json();
      if (!res.ok) {
        setChatError(data.error || "Failed to send message");
        return;
      }
      setChatText("");
    } catch {
      setChatError("Network error sending message.");
    } finally {
      setChatLoading(false);
    }
  }

  async function askTheMatch(e: FormEvent) {
    e.preventDefault();
    setAskError(null);
    if (!askQuestion.trim()) {
      setAskError("Enter a question about the match.");
      return;
    }
    setAskLoading(true);
    try {
      const res = await fetch("/api/matches/demo/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: askQuestion }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAskError(data.error || "Unable to answer.");
        return;
      }
      setAskAnswer(data.answer);
    } catch {
      setAskError("Network error reaching Ask AI.");
    } finally {
      setAskLoading(false);
    }
  }

  function logout() {
    localStorage.removeItem("kb_token");
    setUser(null);
  }

  const displayScore = summary ?? cachedScorecard;

  return (
    <main className="app-shell">
      <header className="header">
        <span className="brand">Krikbuzz Live</span>
        <span
          className={`badge ${!isOnline ? "extra" : ""}`}
          aria-live="polite"
        >
          {!isOnline ? "Offline PWA" : `WS: ${status} (#${lastSeq})`}
        </span>
      </header>

      {loadError && (
        <div className="alert-error" role="alert">
          {loadError}
        </div>
      )}

      {/* Scoreboard with ARIA live region */}
      <section className="card" aria-label="Live Scoreboard" aria-live="polite">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span className="muted">IND vs AUS • Demo Match</span>
          <span className={`badge ${isOnline ? "" : "extra"}`}>
            {isOnline ? "LIVE" : "CACHED"}
          </span>
        </div>

        {loadingInitial && !displayScore ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <div className="skeleton" style={{ width: "65%", height: "28px" }} />
            <div className="skeleton" style={{ width: "45%" }} />
          </div>
        ) : displayScore ? (
          <>
            <div style={{ fontSize: "1.8rem", fontWeight: 800 }}>
              {displayScore.battingTeam} {displayScore.runs}/{displayScore.wickets}{" "}
              <span className="muted" style={{ fontSize: "1rem", fontWeight: 500 }}>
                ({displayScore.overs} ov)
              </span>
            </div>
            <div className="muted">
              Run Rate: {displayScore.runRate ?? 0}
              {!isOnline && " • Offline scorecard active"}
            </div>
            {summary && (
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {summary.recent.map((b) => (
                  <span key={b.seq} className={badgeClass(b)}>
                    {formatBadge(b)}
                  </span>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="empty-state">Waiting for first delivery...</div>
        )}
      </section>

      {/* Keyboard-accessible WAI-ARIA tablist */}
      <div
        className="tabs"
        role="tablist"
        aria-label="Match sections"
        style={{ gridTemplateColumns: "1fr 1fr 1fr 1fr" }}
      >
        {TABS.map((tab, idx) => (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            id={`tab-${tab.id}`}
            role="tab"
            type="button"
            aria-selected={activeTab === tab.id}
            aria-controls={`panel-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            className={`tab ${activeTab === tab.id ? "active" : ""}`}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(e) => handleTabKeyDown(e, idx)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Ball-by-ball Feed */}
      {activeTab === "feed" && (
        <section
          id="panel-feed"
          role="tabpanel"
          aria-labelledby="tab-feed"
          className="card"
          aria-live="polite"
        >
          <h2 style={{ margin: 0, fontSize: "1rem" }}>Ball-by-Ball Feed</h2>
          {status === "connecting" && latestBalls.length === 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <div className="skeleton" />
              <div className="skeleton" style={{ width: "80%" }} />
            </div>
          ) : latestBalls.length === 0 ? (
            <div className="empty-state">
              {isOnline
                ? "No deliveries yet — next ball arrives every 2.5s."
                : "You are offline. Live ball feed will resume when reconnected."}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {latestBalls.map((b) => (
                <div
                  key={b.seq}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "10px",
                    paddingBottom: "8px",
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  <div>
                    <div className="muted" style={{ fontSize: "0.78rem" }}>
                      #{b.seq} • {b.bowler} to {b.batter}
                    </div>
                    <div style={{ fontSize: "0.92rem", marginTop: "2px" }}>
                      {b.commentary}
                    </div>
                  </div>
                  <span className={badgeClass(b)} style={{ alignSelf: "flex-start" }}>
                    {formatBadge(b)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Predictions & Leaderboard */}
      {activeTab === "predict" && (
        <section
          id="panel-predict"
          role="tabpanel"
          aria-labelledby="tab-predict"
          className="card"
          aria-live="polite"
        >
          <h2 style={{ margin: 0, fontSize: "1rem" }}>Predict Next Over Runs</h2>
          <div className="tabs">
            {BUCKETS.map((bucket) => (
              <button
                key={bucket}
                type="button"
                className="btn secondary"
                disabled={predictLoading || !isOnline}
                onClick={() => submitPrediction(bucket)}
              >
                {bucket} runs
              </button>
            ))}
          </div>
          {predictMsg && (
            <div className="alert-info" role="status">
              {predictMsg}
            </div>
          )}
          {predictError && (
            <div className="alert-error" role="alert">
              {predictError}
            </div>
          )}

          <h3 style={{ margin: "6px 0 0", fontSize: "0.95rem" }}>Live Leaderboard</h3>
          {leaderboard.length === 0 ? (
            <div className="empty-state">
              No scored predictions yet. Points award when an over finishes (10 exact, 3 adjacent).
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {leaderboard.map((entry, idx) => (
                <div
                  key={entry.userId}
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
                >
                  <span>
                    #{idx + 1} {entry.name}
                  </span>
                  <span className="badge">{entry.points} pts</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Live Fan Chat */}
      {activeTab === "chat" && (
        <section
          id="panel-chat"
          role="tabpanel"
          aria-labelledby="tab-chat"
          className="card"
          aria-live="polite"
        >
          <h2 style={{ margin: 0, fontSize: "1rem" }}>Live Fan Chat</h2>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              maxHeight: "240px",
              overflowY: "auto",
            }}
          >
            {chatMessages.length === 0 ? (
              <div className="empty-state">No messages yet. Start the cheer!</div>
            ) : (
              chatMessages.map((m) => (
                <div key={m.id} style={{ fontSize: "0.9rem" }}>
                  <strong>{m.userName}:</strong> {m.text}
                </div>
              ))
            )}
          </div>
          <form onSubmit={sendChat} style={{ display: "flex", gap: "8px" }}>
            <label htmlFor="chat-input" className="sr-only">
              Chat message
            </label>
            <input
              id="chat-input"
              className="input"
              style={{ flex: 1 }}
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Cheer for your team..."
              maxLength={500}
              disabled={chatLoading || !isOnline}
            />
            <button
              className="btn"
              type="submit"
              disabled={chatLoading || !isOnline || !chatText.trim()}
            >
              {chatLoading ? "..." : "Send"}
            </button>
          </form>
          {chatError && (
            <div className="alert-error" role="alert">
              {chatError}
            </div>
          )}
        </section>
      )}

      {/* Ask the Match */}
      {activeTab === "ask" && (
        <section
          id="panel-ask"
          role="tabpanel"
          aria-labelledby="tab-ask"
          className="card"
          aria-live="polite"
        >
          <h2 style={{ margin: 0, fontSize: "1rem" }}>Ask the Match (DB-Grounded)</h2>
          <form onSubmit={askTheMatch} style={{ display: "flex", gap: "8px" }}>
            <label htmlFor="ask-input" className="sr-only">
              Ask a question about the match
            </label>
            <input
              id="ask-input"
              className="input"
              style={{ flex: 1 }}
              value={askQuestion}
              onChange={(e) => setAskQuestion(e.target.value)}
              placeholder="e.g. Who is the top scorer?"
              disabled={askLoading || !isOnline}
            />
            <button className="btn" type="submit" disabled={askLoading || !isOnline}>
              {askLoading ? "..." : "Ask"}
            </button>
          </form>
          {askError && (
            <div className="alert-error" role="alert">
              {askError}
            </div>
          )}
          {askLoading ? (
            <div className="skeleton" style={{ width: "85%" }} />
          ) : askAnswer ? (
            <div className="alert-info">{askAnswer}</div>
          ) : (
            <div className="empty-state">
              Ask about score, last ball, top batter, top bowler, boundaries, or extras.
            </div>
          )}
        </section>
      )}

      {/* Auth Section */}
      {user ? (
        <section className="card" aria-label="Account">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontWeight: 700 }}>{user.name}</div>
              <div className="muted">
                {user.email} ({user.role})
              </div>
            </div>
            <button type="button" className="btn secondary" onClick={logout}>
              Log out
            </button>
          </div>
        </section>
      ) : (
        <section className="card" aria-label="Authentication">
          <div className="tabs">
            <button
              type="button"
              className={`tab ${authMode === "login" ? "active" : ""}`}
              onClick={() => {
                setAuthMode("login");
                setAuthError(null);
              }}
            >
              Log In
            </button>
            <button
              type="button"
              className={`tab ${authMode === "signup" ? "active" : ""}`}
              onClick={() => {
                setAuthMode("signup");
                setAuthError(null);
              }}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleAuth} className="card" style={{ padding: 0, border: "none" }}>
            {authMode === "signup" && (
              <div className="field">
                <label htmlFor="name">Name</label>
                <input
                  id="name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Virat Fan"
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="fan@example.com"
              />
            </div>

            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>

            {authError && (
              <div className="alert-error" role="alert">
                {authError}
              </div>
            )}

            <button className="btn" type="submit" disabled={authLoading}>
              {authLoading
                ? "Please wait..."
                : authMode === "signup"
                ? "Create Fan Account"
                : "Log In"}
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
