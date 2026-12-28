import { Chess } from 'chess.js';
import { cpToWinProb, parseUciMove, wdlToWhiteWinProb } from './utils.js';
import { detectTacticMotif, evaluateSacrifice } from './sacrifice.js';

/**
 * Berechnet die Gesamt-Genauigkeit (0..100%) aus einer Liste von Gewinnwahrscheinlichkeits-Verlusten.
 */
export function computeAccuracy(winLosses) {
  if (!Array.isArray(winLosses) || winLosses.length === 0) return 100;
  let sum = 0;
  for (const wl of winLosses) {
    const loss = Math.max(0, Number(wl) || 0);
    const acc = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
    sum += acc;
  }
  return Math.round((sum / winLosses.length) * 10) / 10;
}

function evalToWhiteWinProb(analysis) {
  if (!analysis) return null;
  if (analysis.wdlWhite) {
    const p = wdlToWhiteWinProb(analysis.wdlWhite);
    if (p !== null) return p;
  }
  return cpToWinProb(analysis.scoreWhite, analysis.mateWhite);
}

/**
 * Klassifiziert einen gespielten Zug anhand der Engine-Analyse davor und danach.
 */
export function classifyMove({ fenBefore, playedUci, analysisBefore, analysisAfter, isBook = false }) {
  if (isBook) {
    return {
      type: 'book',
      symbol: '📖',
      label: 'Buchzug',
      winBefore: 50,
      winAfter: 50,
      winLoss: 0,
      moveAccuracy: 100,
      missedBrilliant: false,
      bestMove: playedUci,
      bestSan: null,
      motif: null,
      reason: 'Eröffnungstheorie (Buchzug)'
    };
  }

  if (!fenBefore || !playedUci || !analysisBefore) return null;

  let moverColor = 'w';
  let deliveredMate = false;
  try {
    const c = new Chess(fenBefore);
    moverColor = c.turn();
    const parsed = parseUciMove(playedUci);
    if (parsed) {
      const m = c.move(parsed);
      if (m && c.isCheckmate()) deliveredMate = true;
    }
  } catch {
    return null;
  }

  const winWhiteBefore = evalToWhiteWinProb(analysisBefore) ?? 50;
  const winWhiteAfter = deliveredMate
    ? (moverColor === 'w' ? 100 : 0)
    : analysisAfter
      ? (evalToWhiteWinProb(analysisAfter) ?? winWhiteBefore)
      : winWhiteBefore;

  const winBefore = moverColor === 'w' ? winWhiteBefore : 100 - winWhiteBefore;
  const winAfter = moverColor === 'w' ? winWhiteAfter : 100 - winWhiteAfter;
  const winLoss = deliveredMate ? 0 : Math.max(0, winBefore - winAfter);
  const moveAccuracy = Math.round(
    Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669)) * 10
  ) / 10;

  const candidates = analysisBefore.candidates || [];
  const bestCand = candidates[0] || null;
  const secondCand = candidates[1] || null;
  const normPlayed = playedUci.toLowerCase();
  const playedCand = candidates.find((c) => c.move === normPlayed) || null;
  const isTopEngineMove = Boolean(bestCand && normPlayed === bestCand.move);

  const moverBestEvalCp = bestCand && bestCand.scoreType === 'cp'
    ? (bestCand.cp ?? bestCand.score ?? 0)
    : null;
  const notCrushing = moverBestEvalCp === null || moverBestEvalCp <= 450;

  let isBrilliant = Boolean(playedCand?.isBrilliantCandidate);
  let sacInfo = playedCand?.sacrifice || null;
  if (!isBrilliant && notCrushing && winLoss <= 3.5 && winAfter >= 42 && winBefore <= 88) {
    const pvLine = [normPlayed, ...(analysisAfter?.pv || [])];
    const checkSac = evaluateSacrifice(fenBefore, pvLine);
    if (checkSac.isSacrifice) {
      isBrilliant = true;
      sacInfo = {
        ...checkSac,
        motif: detectTacticMotif(fenBefore, pvLine, checkSac)
      };
    }
  }

  let isOnlyMove = false;
  if (isTopEngineMove && secondCand) {
    const bestWin = moverColor === 'w'
      ? (evalToWhiteWinProb(bestCand) ?? 50)
      : 100 - (evalToWhiteWinProb(bestCand) ?? 50);
    const secondWin = moverColor === 'w'
      ? (evalToWhiteWinProb(secondCand) ?? 50)
      : 100 - (evalToWhiteWinProb(secondCand) ?? 50);
    if (
      (bestCand.scoreType === 'mate' && bestCand.mateIn > 0 && secondCand.scoreType !== 'mate') ||
      (bestCand.score - secondCand.score >= 150) ||
      (bestWin - secondWin >= 15)
    ) {
      isOnlyMove = true;
    }
  }

  let type;
  let symbol;
  let label;
  if (isBrilliant) {
    type = 'brilliant';
    symbol = '!!';
    label = 'Brillant';
  } else if (isOnlyMove) {
    type = 'great';
    symbol = '!';
    label = 'Großartig';
  } else if (isTopEngineMove || winLoss <= 1.5) {
    type = 'best';
    symbol = '★';
    label = 'Bester Zug';
  } else if (winLoss <= 5) {
    type = 'good';
    symbol = '✓';
    label = 'Gut';
  } else if (winLoss <= 11) {
    type = 'inaccuracy';
    symbol = '?!';
    label = 'Ungenauigkeit';
  } else if (winLoss <= 22) {
    type = 'mistake';
    symbol = '?';
    label = 'Fehler';
  } else {
    type = 'blunder';
    symbol = '??';
    label = 'Patzer';
  }

  const missedBrilliant = Boolean(
    analysisBefore.isBrilliant &&
    normPlayed !== analysisBefore.move &&
    winLoss > 6
  );

  return {
    type,
    symbol,
    label,
    winBefore: Math.round(winBefore * 10) / 10,
    winAfter: Math.round(winAfter * 10) / 10,
    winLoss: Math.round(winLoss * 10) / 10,
    moveAccuracy,
    missedBrilliant,
    bestMove: analysisBefore.bestMove,
    bestSan: bestCand?.san || analysisBefore.san,
    motif: sacInfo?.motif || null,
    reason: sacInfo?.reason || (isBrilliant ? analysisBefore.reason : null)
  };
}

function buildResultFromCandidate(result, chosen, reasonOverride = null, overrides = {}) {
  const isBrilliant = Boolean(chosen.isBrilliantCandidate);
  const plannedSacrifice = overrides.plannedSacrifice !== undefined
    ? overrides.plannedSacrifice
    : (chosen.setup?.plannedSacrifice || null);
  const isBrilliantSetup = overrides.isBrilliantSetup !== undefined
    ? Boolean(overrides.isBrilliantSetup)
    : false;
  return {
    ...result,
    move: chosen.move,
    san: chosen.san,
    from: chosen.from,
    to: chosen.to,
    promotion: chosen.promotion,
    isBrilliant,
    isBrilliantSetup,
    plannedSacrifice,
    setupReasons: overrides.setupReasons ?? (isBrilliantSetup ? (chosen.setup?.reasons || []) : []),
    score: chosen.score,
    scoreType: chosen.scoreType,
    cp: chosen.cp,
    mateIn: chosen.mateIn,
    scoreWhite: chosen.scoreWhite,
    mateWhite: chosen.mateWhite,
    wdlWhite: chosen.wdlWhite ?? null,
    depth: chosen.depth,
    pv: chosen.pv,
    pvSan: chosen.pvSan,
    motif: chosen.sacrifice?.motif || plannedSacrifice?.motif || null,
    sacrifice: chosen.sacrifice,
    reason: reasonOverride || (isBrilliant ? chosen.sacrifice?.reason : result.reason)
  };
}

/**
 * Wählt abhängig von Persönlichkeit/Elo einen Zug aus den MultiPV-Kandidaten.
 */
export function pickMoveForStyle(fen, result, { style = 'tal', elo = 1600, rng = Math.random, nativeEloActive = false } = {}) {
  if (!result || !Array.isArray(result.candidates) || result.candidates.length === 0) {
    return result;
  }

  const candidates = result.candidates;
  const best = candidates[0];

  if (style === 'tal' || style === 'architect') {
    return result;
  }

  if (style === 'gm') {
    const brilliant = candidates.find((c) => c.isBrilliantCandidate);
    if (
      brilliant &&
      best.scoreType === 'cp' &&
      brilliant.scoreType === 'cp' &&
      (best.cp - brilliant.cp) <= 25
    ) {
      return buildResultFromCandidate(result, brilliant, `Großmeister-Opfer: ${brilliant.sacrifice?.reason || ''}`, { isBrilliantSetup: false });
    }
    if (brilliant && best.scoreType === 'mate' && brilliant.scoreType === 'mate' && brilliant.mateIn === best.mateIn) {
      return buildResultFromCandidate(result, brilliant, 'Großmeister-Matt-Opfer', { isBrilliantSetup: false });
    }
    return buildResultFromCandidate(result, best, 'Objektiv stärkster Großmeister-Zug', { isBrilliantSetup: false, plannedSacrifice: null });
  }

  if (style === 'trap') {
    const pool = candidates.filter((c) => {
      if (best.scoreType === 'mate' && best.mateIn > 0) {
        return c.scoreType === 'mate' && c.mateIn > 0 && c.mateIn <= best.mateIn;
      }
      if (best.scoreType === 'cp' && c.scoreType === 'cp') {
        return (best.cp - c.cp) <= 45;
      }
      return c.move === best.move;
    });
    const brilliant = pool.find((c) => c.isBrilliantCandidate);
    if (brilliant) return buildResultFromCandidate(result, brilliant, 'Taktik-Falle mit Opfer', { isBrilliantSetup: false });
    const planned = pool.find((c) => c.setup?.plannedSacrifice);
    if (planned) {
      const ps = planned.setup.plannedSacrifice;
      return buildResultFromCandidate(result, planned, `Taktik-Falle: bereitet ${ps.san}!! in ${ps.inMoves} ${ps.inMoves === 1 ? 'Zug' : 'Zügen'} vor`, { isBrilliantSetup: true });
    }
    const setupCand = pool.find((c) => c.move === result.move && result.isBrilliantSetup);
    if (setupCand) {
      return buildResultFromCandidate(result, setupCand, result.reason, { isBrilliantSetup: true, setupReasons: result.setupReasons });
    }
    const checking = pool.find((c) => c.san.includes('+') || c.san.includes('#'));
    if (checking) return buildResultFromCandidate(result, checking, 'Taktik-Falle: scharfes Schachgebot', { isBrilliantSetup: false });
    const capturing = pool.find((c) => c.san.includes('x'));
    if (capturing) return buildResultFromCandidate(result, capturing, 'Taktik-Falle: erzwingendes Schlagen', { isBrilliantSetup: false });
    return buildResultFromCandidate(result, best, 'Schärfster Engine-Zug', { isBrilliantSetup: false });
  }

  if (style === 'human') {
    const clampedElo = Math.max(800, Math.min(2600, Number(elo) || 1600));
    if (nativeEloActive) {
      const tag = best.isBrilliantCandidate
        ? `Menschlich (~${clampedElo} Elo, UCI-Elo): geniales Opfer entdeckt!`
        : `Menschlich (~${clampedElo} Elo, UCI-Elo)`;
      return buildResultFromCandidate(result, best, tag, { isBrilliantSetup: false });
    }

    const safePool = candidates.filter(
      (c) => !(c.scoreType === 'mate' && c.mateIn === -1)
    );
    const pool = safePool.length > 0 ? safePool : candidates;
    const temperature = Math.max(8, 300 * Math.exp(-0.0020 * (clampedElo - 800)));

    const maxScore = Math.max(...pool.map((c) => c.score));
    const weights = pool.map((c) => {
      const diff = Math.min(600, Math.max(0, maxScore - c.score));
      return Math.exp(-diff / temperature);
    });
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    let r = Math.max(0, Math.min(0.999999, rng())) * total;
    let picked = pool[0];
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        picked = pool[i];
        break;
      }
    }
    const tag = picked.isBrilliantCandidate
      ? `Menschlich (~${clampedElo} Elo): geniales Opfer entdeckt!`
      : `Menschlich (~${clampedElo} Elo)`;
    return buildResultFromCandidate(result, picked, tag);
  }

  return result;
}
