// Automatische Hintergrund-Zugbewertung (FIFO-Queue mit Cache-Vorteil auf fenBefore)
import { state } from './state.js';

const EMPTY_COUNTS = () => ({
  book: 0,
  brilliant: 0,
  great: 0,
  best: 0,
  excellent: 0,
  good: 0,
  inaccuracy: 0,
  mistake: 0,
  miss: 0,
  blunder: 0
});

function computeAccuracyFromLosses(losses) {
  if (!Array.isArray(losses) || losses.length === 0) return 100;
  let sum = 0;
  for (const wl of losses) {
    const loss = Math.max(0, Number(wl) || 0);
    const acc = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
    sum += acc;
  }
  return Math.round((sum / losses.length) * 10) / 10;
}

function estimateRoughRating(accuracy, moveCount, counts) {
  if (!moveCount) return 1500;
  let rating = 400 + Math.pow(Math.max(0, Math.min(100, accuracy)) / 100, 1.8) * 2550;
  rating += Math.min(150, (counts.brilliant || 0) * 60 + (counts.great || 0) * 25);
  rating -= Math.min(400, (counts.blunder || 0) * 85 + (counts.mistake || 0) * 35);
  if (moveCount < 8) {
    const w = moveCount / 8;
    rating = 1500 * (1 - w) + rating * w;
  }
  const clamped = Math.max(400, Math.min(3000, rating));
  return Math.round(clamped / 50) * 50;
}

/**
 * Erstellt aus state.moves & state.reviewByPly eine vollständige Live-Summary
 * (kompatibel zu state.reviewSummary inkl. Genauigkeit, 10-Kategorien-Counts & Brilliants).
 */
export function buildLiveSummary(moves = [], reviewByPly = new Map()) {
  const counts = { w: EMPTY_COUNTS(), b: EMPTY_COUNTS() };
  const whiteLosses = [];
  const blackLosses = [];
  const brilliants = [];
  const missedBrilliants = [];
  const keyMoments = [];
  let evaluatedCount = 0;

  for (let i = 0; i < moves.length; i++) {
    const ply = i + 1;
    const mv = moves[i];
    if (!mv) continue;
    const rev = reviewByPly instanceof Map ? reviewByPly.get(ply) : null;
    const fenTurn = typeof mv.fenBefore === 'string' ? mv.fenBefore.trim().split(/\s+/)[1] : null;
    const color = rev?.color || (fenTurn === 'w' || fenTurn === 'b' ? fenTurn : (i % 2 === 0 ? 'w' : 'b'));
    const cls = rev?.classification || null;

    if (cls) {
      evaluatedCount += 1;
      if (cls.type !== 'book') {
        if (color === 'w') whiteLosses.push(cls.winLoss ?? 0);
        else blackLosses.push(cls.winLoss ?? 0);
      }
      if (counts[color][cls.type] !== undefined) {
        counts[color][cls.type] += 1;
      }
      if (cls.type === 'brilliant') {
        brilliants.push({
          ply,
          color,
          san: mv.san,
          fen: mv.fenBefore,
          move: mv.uci,
          motif: cls.motif || null,
          reason: cls.reason || null
        });
      } else if (cls.missedBrilliant) {
        missedBrilliants.push({
          ply,
          color,
          playedSan: mv.san,
          bestSan: cls.bestSan,
          bestMove: cls.bestMove,
          fen: mv.fenBefore
        });
      }
      if (['brilliant', 'great', 'miss', 'mistake', 'blunder'].includes(cls.type) || cls.missedBrilliant) {
        keyMoments.push({
          ply,
          color,
          san: mv.san,
          move: mv.uci,
          type: cls.type,
          symbol: cls.symbol,
          label: cls.label,
          bestSan: cls.bestSan,
          winLoss: cls.winLoss,
          motif: cls.motif || null,
          coachText: cls.coachText || ''
        });
      }
    } else if (mv.isBrilliant) {
      // Vorläufiger Brillant aus Live-Engine-Markierung, bis die Klassifizierung fertig ist
      counts[color].brilliant += 1;
      brilliants.push({
        ply,
        color,
        san: mv.san,
        fen: mv.fenBefore,
        move: mv.uci,
        motif: null,
        reason: 'Live erkanntes Opfer (!!) — Feinprüfung läuft'
      });
    }
  }

  const whiteAccuracy = computeAccuracyFromLosses(whiteLosses);
  const blackAccuracy = computeAccuracyFromLosses(blackLosses);
  const whiteBrilliants = counts.w.brilliant;
  const blackBrilliants = counts.b.brilliant;
  const totalBrilliants = whiteBrilliants + blackBrilliants;

  return {
    isLiveAuto: true,
    pending: evaluatedCount < moves.length,
    evaluatedCount,
    totalMoves: moves.length,
    whiteAccuracy,
    blackAccuracy,
    whiteRating: estimateRoughRating(whiteAccuracy, whiteLosses.length, counts.w),
    blackRating: estimateRoughRating(blackAccuracy, blackLosses.length, counts.b),
    counts,
    brilliants,
    missedBrilliants,
    keyMoments: keyMoments.slice(0, 12),
    whiteBrilliants,
    blackBrilliants,
    totalBrilliants
  };
}

let cbs = {
  onMoveClassified: () => {},
  onQueueDrained: () => {}
};

let sessionToken = 0;
let queue = [];
let draining = false;
let activeAbort = null;
let drainWaiters = [];

function resolveDrainWaiters() {
  const list = drainWaiters;
  drainWaiters = [];
  for (const fn of list) {
    try { fn(); } catch { /* ignore */ }
  }
}

export function initLiveEval(callbacks = {}) {
  cbs = { ...cbs, ...callbacks };
}

export function resetLiveEval() {
  sessionToken += 1;
  queue = [];
  if (activeAbort) {
    try { activeAbort.abort(); } catch { /* ignore */ }
    activeAbort = null;
  }
  draining = false;
  resolveDrainWaiters();
}

export function pruneLiveEvalAfterPly(maxPly) {
  queue = queue.filter((j) => j.ply <= maxPly);
}

export function getLiveEvalStatus() {
  return { active: draining, pendingCount: queue.length + (draining ? 1 : 0) };
}

export function waitForLiveEvalDrain(gameId, timeoutMs = 2500) {
  const hasPendingForGame = () => draining || queue.some((j) => !gameId || j.gameId === gameId);
  if (!hasPendingForGame()) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    drainWaiters.push(done);
  });
}

export function enqueueMoveClassification(job) {
  if (!state.autoLiveEval || state.mode === 'trainer') return;
  if (!job || !job.gameId || !job.ply || !job.fenBefore || !job.uci) return;
  if (queue.some((item) => item.gameId === job.gameId && item.ply === job.ply)) return;
  queue.push(job);
  if (!draining) {
    drainQueue();
  }
}

async function drainQueue() {
  if (draining) return;
  draining = true;
  const myToken = sessionToken;

  try {
    while (queue.length > 0 && myToken === sessionToken) {
      const job = queue.shift();
      if (!job || job.gameId !== state.gameId) continue;
      if (state.reviewByPly.has(job.ply)) continue;
      const moveRef = state.moves[job.ply - 1];
      if (!moveRef || moveRef.uci !== job.uci) continue;

      const ac = new AbortController();
      activeAbort = ac;
      try {
        const res = await fetch('/api/classify-move', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fenBefore: job.fenBefore,
            fenAfter: job.fenAfter,
            playedUci: job.uci,
            baseFen: job.baseFen,
            sanHistory: job.sanHistory,
            uciMovesBefore: job.uciMovesBefore,
            depth: 12,
            multiPV: 3,
            isKnownBrilliant: Boolean(job.isKnownBrilliant)
          }),
          signal: ac.signal
        });
        if (myToken !== sessionToken || job.gameId !== state.gameId) break;
        if (!res.ok) continue;
        const data = await res.json();
        if (myToken !== sessionToken || job.gameId !== state.gameId) break;
        const cls = data?.classification || null;
        if (!cls) continue;

        const targetMv = state.moves[job.ply - 1];
        if (!targetMv || targetMv.uci !== job.uci) continue;

        const prevWasBril = Boolean(targetMv.isBrilliant);
        const wasNewBrilliant = cls.type === 'brilliant' && !prevWasBril;

        targetMv.classification = cls.type;
        targetMv.symbol = cls.symbol;
        if (cls.type === 'brilliant') targetMv.isBrilliant = true;

        state.reviewByPly.set(job.ply, {
          ply: job.ply,
          color: job.color,
          move: job.uci,
          san: job.san,
          fenBefore: job.fenBefore,
          fenAfter: job.fenAfter,
          scoreWhite: data.scoreWhite ?? 0,
          mateWhite: data.mateWhite ?? null,
          wdlWhite: data.wdlWhite || null,
          classification: cls,
          bestAnalysis: data.bestAnalysis || null
        });
        state.evalHistory.set(job.ply, {
          scoreType: data.mateWhite !== null && data.mateWhite !== undefined ? 'mate' : 'cp',
          scoreWhite: data.scoreWhite ?? 0,
          mateWhite: data.mateWhite ?? null,
          wdlWhite: data.wdlWhite || null
        });

        const summary = buildLiveSummary(state.moves, state.reviewByPly);
        if (!state.reviewing && (!state.reviewSummary || state.reviewSummary.isLiveAuto)) {
          state.reviewSummary = summary;
        }
        cbs.onMoveClassified?.({
          ply: job.ply,
          color: job.color,
          classification: cls,
          wasNewBrilliant,
          fromEngine: Boolean(job.fromEngine),
          summary
        });
      } catch (err) {
        if (err?.name === 'AbortError' || myToken !== sessionToken) break;
      } finally {
        if (activeAbort === ac) activeAbort = null;
      }
    }
  } finally {
    if (myToken === sessionToken) {
      draining = false;
      const summary = buildLiveSummary(state.moves, state.reviewByPly);
      if (!state.reviewing && state.moves.length > 0 && (!state.reviewSummary || state.reviewSummary.isLiveAuto)) {
        state.reviewSummary = summary;
      }
      resolveDrainWaiters();
      cbs.onQueueDrained?.({ gameId: state.gameId, summary });
    }
  }
}

// Separate, begrenzte FIFO-Queue für parallele Turnier-Bretter (bis zu 4 gleichzeitig)
const MAX_SLOT_QUEUE = 24;
let slotSessionToken = 0;
let slotQueue = [];
let slotDraining = false;
let slotActiveAbort = null;

export function resetSlotLiveEval() {
  slotSessionToken += 1;
  slotQueue = [];
  if (slotActiveAbort) {
    try { slotActiveAbort.abort(); } catch { /* ignore */ }
    slotActiveAbort = null;
  }
  slotDraining = false;
}

export function enqueueSlotMoveClassification(job, onClassified) {
  if (!state.autoLiveEval || !job || !job.fenBefore || !job.uci) return;
  if (slotQueue.some((item) => item.job.slotGameId === job.slotGameId && item.job.ply === job.ply)) return;
  if (slotQueue.length >= MAX_SLOT_QUEUE) {
    const nonBrilIdx = slotQueue.findIndex((item) => !item.job.isKnownBrilliant);
    if (nonBrilIdx >= 0) slotQueue.splice(nonBrilIdx, 1);
    else slotQueue.shift();
  }
  slotQueue.push({ job, onClassified });
  if (!slotDraining) {
    drainSlotQueue();
  }
}

async function drainSlotQueue() {
  if (slotDraining) return;
  slotDraining = true;
  const myToken = slotSessionToken;

  try {
    while (slotQueue.length > 0 && myToken === slotSessionToken) {
      const entry = slotQueue.shift();
      if (!entry?.job) continue;
      const { job, onClassified } = entry;
      const ac = new AbortController();
      slotActiveAbort = ac;
      try {
        const res = await fetch('/api/classify-move', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fenBefore: job.fenBefore,
            fenAfter: job.fenAfter,
            playedUci: job.uci,
            baseFen: job.baseFen,
            sanHistory: job.sanHistory,
            uciMovesBefore: job.uciMovesBefore,
            depth: 10,
            multiPV: 3,
            isKnownBrilliant: Boolean(job.isKnownBrilliant)
          }),
          signal: ac.signal
        });
        if (myToken !== slotSessionToken) break;
        if (!res.ok) continue;
        const data = await res.json();
        if (myToken !== slotSessionToken) break;
        if (typeof onClassified === 'function') {
          onClassified(data, job);
        }
      } catch (err) {
        if (err?.name === 'AbortError' || myToken !== slotSessionToken) break;
      } finally {
        if (slotActiveAbort === ac) slotActiveAbort = null;
      }
    }
  } finally {
    if (myToken === slotSessionToken) {
      slotDraining = false;
    }
  }
}

