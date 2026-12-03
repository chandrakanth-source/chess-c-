import React, { useEffect, useMemo, useState } from "react";
import PieceIcon from "./PieceIcon.jsx";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const INITIAL_BOARD = [
  "rnbqkbnr",
  "pppppppp",
  "........",
  "........",
  "........",
  "........",
  "PPPPPPPP",
  "RNBQKBNR",
];

function squareName(boardRowIdx, colIdx) {
  const rank = 8 - boardRowIdx;
  return `${FILES[colIdx]}${rank}`;
}

function isWhitePiece(ch) {
  return ch !== "." && ch === ch.toUpperCase();
}

function formatEval(centipawns) {
  const val = centipawns / 100;
  return `${val > 0 ? "+" : ""}${val.toFixed(2)}`;
}

function evalBarPercent(centipawns) {
  const clamped = Math.max(-1500, Math.min(1500, centipawns));
  return 50 + (clamped / 1500) * 45;
}

export default function App() {
  const [mode, setMode] = useState("ai"); // "ai" | "local"
  const [humanSide, setHumanSide] = useState("WHITE");
  const [aiDepth, setAiDepth] = useState(2);
  const [flipped, setFlipped] = useState(false);

  const [moves, setMoves] = useState([]);
  const [game, setGame] = useState({
    board: INITIAL_BOARD,
    sideToMove: "WHITE",
    inCheck: false,
    checkmate: false,
    stalemate: false,
    gameOver: false,
    result: "ONGOING",
    evaluation: 0,
    moveCount: 0,
    captureCount: 0,
    legalMoves: [],
    history: [],
  });

  const [selectedSquare, setSelectedSquare] = useState(null);
  const [pendingPromo, setPendingPromo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function postApi(endpoint, payload) {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Engine request failed");
    }
    return data;
  }

  async function syncState(nextMoves) {
    setBusy(true);
    setError("");
    try {
      const data = await postApi("/api/state", { moves: nextMoves });
      setGame(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    syncState([]);
  }, []);

  useEffect(() => {
    if (
      mode === "ai" &&
      !busy &&
      !error &&
      !pendingPromo &&
      !game.gameOver &&
      game.sideToMove !== humanSide
    ) {
      triggerAiMove(moves);
    }
  }, [mode, humanSide, busy, error, game.sideToMove, game.gameOver, moves, pendingPromo]);

  async function triggerAiMove(currentMoves) {
    setBusy(true);
    setError("");
    try {
      const data = await postApi("/api/ai-move", {
        moves: currentMoves,
        depth: aiDepth,
      });
      if (data.aiMove) {
        setMoves([...currentMoves, { from: data.aiMove.from, to: data.aiMove.to, promotion: "q" }]);
      }
      setGame(data);
      setSelectedSquare(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function executeMove(from, to, promotion = "q") {
    setBusy(true);
    setError("");
    try {
      const data = await postApi("/api/move", {
        moves,
        from,
        to,
        promotion,
      });
      setMoves([...moves, { from, to, promotion }]);
      setGame(data);
      setSelectedSquare(null);
      setPendingPromo(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const legalTargetsForSelected = useMemo(() => {
    const map = new Map();
    if (!selectedSquare) return map;
    for (const m of game.legalMoves || []) {
      if (m.from === selectedSquare) {
        map.set(m.to, m);
      }
    }
    return map;
  }, [selectedSquare, game.legalMoves]);

  const lastMove = useMemo(() => {
    if (!game.history || game.history.length === 0) return null;
    return game.history[game.history.length - 1];
  }, [game.history]);

  const capturedPieces = useMemo(() => {
    const byWhite = [];
    const byBlack = [];
    for (const h of game.history || []) {
      if (h.captured && h.captured !== ".") {
        if (isWhitePiece(h.captured)) {
          byBlack.push(h.captured);
        } else {
          byWhite.push(h.captured);
        }
      }
    }
    return { byWhite, byBlack };
  }, [game.history]);

  const movePairs = useMemo(() => {
    const pairs = [];
    const hist = game.history || [];
    for (let i = 0; i < hist.length; i += 2) {
      pairs.push({
        num: i / 2 + 1,
        white: hist[i],
        black: hist[i + 1] || null,
      });
    }
    return pairs;
  }, [game.history]);

  function handleSquareClick(sq, pieceChar) {
    if (busy || game.gameOver || pendingPromo) return;
    if (mode === "ai" && game.sideToMove !== humanSide) return;

    const targetMove = legalTargetsForSelected.get(sq);
    if (selectedSquare && targetMove) {
      if (targetMove.promotion) {
        setPendingPromo({ from: selectedSquare, to: sq });
      } else {
        executeMove(selectedSquare, sq);
      }
      return;
    }

    if (pieceChar !== ".") {
      const pieceSide = isWhitePiece(pieceChar) ? "WHITE" : "BLACK";
      if (pieceSide === game.sideToMove) {
        setSelectedSquare(sq === selectedSquare ? null : sq);
        return;
      }
    }
    setSelectedSquare(null);
  }

  function handleNewGame(nextMode = mode, nextHumanSide = humanSide) {
    setSelectedSquare(null);
    setPendingPromo(null);
    setError("");
    setMoves([]);
    setMode(nextMode);
    setHumanSide(nextHumanSide);
    setFlipped(nextMode === "ai" && nextHumanSide === "BLACK");
    syncState([]);
  }

  function handleUndo() {
    if (busy || moves.length === 0) return;
    const stepBack = mode === "ai" && game.sideToMove === humanSide && moves.length >= 2 ? 2 : 1;
    const nextMoves = moves.slice(0, moves.length - stepBack);
    setSelectedSquare(null);
    setPendingPromo(null);
    setMoves(nextMoves);
    syncState(nextMoves);
  }

  const rowsOrder = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const colsOrder = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  let statusText = `${game.sideToMove === "WHITE" ? "White" : "Black"} to move`;
  let statusClass = "badge";
  if (game.result === "WHITE_WINS") {
    statusText = "Checkmate — White Wins!";
    statusClass = "badge win";
  } else if (game.result === "BLACK_WINS") {
    statusText = "Checkmate — Black Wins!";
    statusClass = "badge win";
  } else if (game.result === "DRAW") {
    statusText = game.stalemate ? "Stalemate — Draw" : "Draw (50-move rule)";
    statusClass = "badge win";
  } else if (game.inCheck) {
    statusText = `${game.sideToMove === "WHITE" ? "White" : "Black"} is in Check!`;
    statusClass = "badge check";
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="title-group">
          <h1>Chess C++ Engine + React</h1>
          <p className="subtitle">Powered by your C++ MoveGenerator, GameState &amp; Minimax AI</p>
        </div>
        <div className="header-badges">
          {busy && <span className="badge">Thinking…</span>}
          <span className={statusClass}>{statusText}</span>
        </div>
      </header>

      <main className="main-layout">
        <section className="board-column">
          <div className="eval-bar-wrap">
            <div className="eval-bar" title="C++ Evaluation::evaluate score">
              <div
                className="eval-fill"
                style={{ width: `${evalBarPercent(game.evaluation)}%` }}
              />
            </div>
            <span className="eval-label">Eval {formatEval(game.evaluation)}</span>
          </div>

          <div className="board-frame">
            <div className="board-grid">
              {rowsOrder.map((rIdx, visualRow) =>
                colsOrder.map((cIdx, visualCol) => {
                  const sq = squareName(rIdx, cIdx);
                  const pieceChar = game.board[rIdx]?.[cIdx] || ".";
                  const isLight = (rIdx + cIdx) % 2 === 0;
                  const isSelected = selectedSquare === sq;
                  const legalTarget = legalTargetsForSelected.get(sq);
                  const isLastMove = lastMove && (lastMove.from === sq || lastMove.to === sq);
                  const isKingInCheck =
                    game.inCheck &&
                    ((game.sideToMove === "WHITE" && pieceChar === "K") ||
                      (game.sideToMove === "BLACK" && pieceChar === "k"));

                  const cls = [
                    "square",
                    isLight ? "light" : "dark",
                    isLastMove ? "last-move" : "",
                    isSelected ? "selected" : "",
                    isKingInCheck ? "in-check" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");

                  return (
                    <button
                      key={sq}
                      type="button"
                      className={cls}
                      onClick={() => handleSquareClick(sq, pieceChar)}
                      aria-label={`Square ${sq}`}
                    >
                      {visualCol === 0 && <span className="coord-rank">{8 - rIdx}</span>}
                      {visualRow === 7 && <span className="coord-file">{FILES[cIdx]}</span>}
                      <PieceIcon symbol={pieceChar} />
                      {legalTarget &&
                        (pieceChar !== "." ? (
                          <span className="capture-ring" />
                        ) : (
                          <span className="move-dot" />
                        ))}
                    </button>
                  );
                })
              )}
            </div>

            {pendingPromo && (
              <div className="promo-overlay">
                <div className="promo-card">
                  <p>Choose promotion piece</p>
                  <div className="promo-options">
                    {["q", "r", "b", "n"].map((p) => {
                      const sym = game.sideToMove === "WHITE" ? p.toUpperCase() : p;
                      return (
                        <button
                          key={p}
                          type="button"
                          className="promo-btn"
                          onClick={() => executeMove(pendingPromo.from, pendingPromo.to, p)}
                        >
                          <PieceIcon symbol={sym} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        <aside className="side-panel">
          {error && <div className="error-banner">{error}</div>}

          <div className="control-section">
            <label>Mode</label>
            <div className="segmented">
              <button
                type="button"
                className={`seg-btn ${mode === "ai" ? "active" : ""}`}
                onClick={() => handleNewGame("ai", humanSide)}
              >
                Vs C++ AI
              </button>
              <button
                type="button"
                className={`seg-btn ${mode === "local" ? "active" : ""}`}
                onClick={() => handleNewGame("local", humanSide)}
              >
                2-Player Local
              </button>
            </div>
          </div>

          {mode === "ai" && (
            <>
              <div className="control-section">
                <label>Play As</label>
                <div className="segmented">
                  <button
                    type="button"
                    className={`seg-btn ${humanSide === "WHITE" ? "active" : ""}`}
                    onClick={() => handleNewGame("ai", "WHITE")}
                  >
                    White
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${humanSide === "BLACK" ? "active" : ""}`}
                    onClick={() => handleNewGame("ai", "BLACK")}
                  >
                    Black
                  </button>
                </div>
              </div>

              <div className="control-section">
                <label>AI Search Depth (Minimax)</label>
                <div className="segmented three">
                  {[1, 2, 3].map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={`seg-btn ${aiDepth === d ? "active" : ""}`}
                      onClick={() => setAiDepth(d)}
                    >
                      Depth {d}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div className="action-row">
            <button type="button" className="btn primary" onClick={() => handleNewGame()}>
              New Game
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleUndo}
              disabled={busy || moves.length === 0}
            >
              Undo
            </button>
            <button type="button" className="btn" onClick={() => setFlipped((f) => !f)}>
              Flip Board
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => triggerAiMove(moves)}
              disabled={busy || game.gameOver}
            >
              AI Move
            </button>
          </div>

          <div className="captured-box">
            <div className="captured-row">
              <span className="captured-label">White:</span>
              {capturedPieces.byWhite.map((pc, i) => (
                <span key={i} className="captured-piece">
                  <PieceIcon symbol={pc} />
                </span>
              ))}
            </div>
            <div className="captured-row">
              <span className="captured-label">Black:</span>
              {capturedPieces.byBlack.map((pc, i) => (
                <span key={i} className="captured-piece">
                  <PieceIcon symbol={pc} />
                </span>
              ))}
            </div>
          </div>

          <div className="control-section">
            <label>Move History ({game.moveCount})</label>
            <div className="history-box">
              {movePairs.length === 0 ? (
                <p className="history-empty">Click a piece to start playing.</p>
              ) : (
                <table className="history-table">
                  <tbody>
                    {movePairs.map((pair) => (
                      <tr key={pair.num}>
                        <td className="history-num">{pair.num}.</td>
                        <td>
                          {pair.white.from}→{pair.white.to}
                        </td>
                        <td>{pair.black ? `${pair.black.from}→${pair.black.to}` : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
