import { Chess } from 'chess.js';
import {
  fenCorePrefix,
  findKingSquareOnBoard,
  parseUciMove
} from './utils.js';
import {
  isQueenTradeMove,
  kingZonePressure
} from './setup.js';
import { normalizeWeaknessProfile } from './weakness.js';

function getEvalLossCp(best, cand) {
  if (best?.scoreType === 'cp' && cand?.scoreType === 'cp') {
    return Math.max(0, (best.cp ?? best.score ?? 0) - (cand.cp ?? cand.score ?? 0));
  }
  return 0;
}

function getPlannedSac(cand) {
  return cand?.architect?.plannedSacrifice || cand?.setup?.plannedSacrifice || cand?.lookaheadSacrifice || null;
}

function countQueensOnBoard(chess) {
  let myQueen = false;
  let oppQueen = false;
  const myColor = chess.turn();
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type !== 'q') continue;
      if (sq.color === myColor) myQueen = true;
      else oppQueen = true;
    }
  }
  return { myQueen, oppQueen, both: myQueen && oppQueen };
}

function countMutualTension(chess) {
  if (typeof chess.attackers !== 'function') return 0;
  let tension = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type === 'k') continue;
      const attackerColor = sq.color === 'w' ? 'b' : 'w';
      if (chess.attackers(sq.square, attackerColor).length > 0) {
        tension += 1;
      }
    }
  }
  return tension;
}

function countAttackedEnemyPieces(chess, moverColor) {
  if (typeof chess.attackers !== 'function') {
    return { total: 0, heavy: 0, undefended: 0, list: [] };
  }
  const oppColor = moverColor === 'w' ? 'b' : 'w';
  let total = 0;
  let heavy = 0;
  let undefended = 0;
  const list = [];
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== oppColor || sq.type === 'p' || sq.type === 'k') continue;
      if (chess.attackers(sq.square, moverColor).length > 0) {
        total += 1;
        if (sq.type === 'q' || sq.type === 'r') heavy += 1;
        if (chess.attackers(sq.square, oppColor).length === 0) undefended += 1;
        list.push({ square: sq.square, type: sq.type });
      }
    }
  }
  return { total, heavy, undefended, list };
}

function countPassedPawns(chess, color) {
  const oppColor = color === 'w' ? 'b' : 'w';
  const myPawns = [];
  const oppPawns = [];
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type !== 'p') continue;
      const file = sq.square.charCodeAt(0) - 97;
      const rank = parseInt(sq.square[1], 10);
      if (sq.color === color) myPawns.push({ file, rank });
      else oppPawns.push({ file, rank });
    }
  }
  let total = 0;
  let advanced = 0;
  for (const p of myPawns) {
    const blocked = oppPawns.some((op) => {
      if (Math.abs(op.file - p.file) > 1) return false;
      return color === 'w' ? op.rank > p.rank : op.rank < p.rank;
    });
    if (!blocked) {
      total += 1;
      if (color === 'w' ? p.rank >= 5 : p.rank <= 4) advanced += 1;
    }
  }
  return { total, advanced };
}

function countDoubledPawns(chess, color) {
  const files = new Map();
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== color || sq.type !== 'p') continue;
      const f = sq.square[0];
      files.set(f, (files.get(f) || 0) + 1);
    }
  }
  let doubled = 0;
  for (const count of files.values()) {
    if (count > 1) doubled += count - 1;
  }
  return doubled;
}

function countNonPawnPieces(chess) {
  let count = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq && sq.type !== 'p' && sq.type !== 'k') count += 1;
    }
  }
  return count;
}

function isOppositeColorBishopsEndgame(chess) {
  const bishops = { w: [], b: [] };
  let otherPieces = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type === 'k' || sq.type === 'p') continue;
      if (sq.type === 'b') {
        const file = sq.square.charCodeAt(0) - 97;
        const rank = parseInt(sq.square[1], 10);
        bishops[sq.color].push((file + rank) % 2);
      } else {
        otherPieces += 1;
      }
    }
  }
  return otherPieces === 0 && bishops.w.length === 1 && bishops.b.length === 1 && bishops.w[0] !== bishops.b[0];
}

function countForkTargetsFromSquare(chess, fromSq, moverColor) {
  const oppColor = moverColor === 'w' ? 'b' : 'w';
  if (typeof chess.attackers !== 'function') {
    return { total: 0, valuable: 0, attacksKing: false };
  }
  let total = 0;
  let valuable = 0;
  let attacksKing = false;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== oppColor) continue;
      if (chess.attackers(sq.square, moverColor).includes(fromSq)) {
        total += 1;
        if (sq.type !== 'p') valuable += 1;
        if (sq.type === 'k') attacksKing = true;
      }
    }
  }
  return { total, valuable, attacksKing };
}

function kingDistToCenter(sq) {
  if (!sq) return 6;
  const f = sq.charCodeAt(0) - 97;
  const r = parseInt(sq[1], 10) - 1;
  const cf = f <= 3 ? 3 : 4;
  const cr = r <= 3 ? 3 : 4;
  return Math.abs(f - cf) + Math.abs(r - cr);
}

export function buildRecentFenCounts(baseFen, uciMoves) {
  const counts = new Map();
  if (!Array.isArray(uciMoves) || uciMoves.length === 0) return counts;
  try {
    const c = new Chess(baseFen || undefined);
    const startKey = fenCorePrefix(c.fen());
    counts.set(startKey, 1);
    for (const uci of uciMoves) {
      const parsed = parseUciMove(uci);
      if (!parsed) break;
      const mv = c.move(parsed);
      if (!mv) break;
      const k = fenCorePrefix(c.fen());
      counts.set(k, (counts.get(k) || 0) + 1);
    }
  } catch {
    return counts;
  }
  return counts;
}

function getRecentFenSeenCount(recentFens, coreFen) {
  if (!recentFens || !coreFen) return 0;
  if (recentFens instanceof Map) return recentFens.get(coreFen) || 0;
  if (recentFens instanceof Set) return recentFens.has(coreFen) ? 1 : 0;
  if (Array.isArray(recentFens)) {
    let n = 0;
    for (const item of recentFens) {
      if (fenCorePrefix(item) === coreFen) n += 1;
    }
    return n;
  }
  return 0;
}

/**
 * Trickieless-Evaluator: belohnt giftige Taktik-Drohungen, Königsgabeln, Fallen-Dichte & Only-Move-Druck.
 */
export function evaluateTrickielessCandidate(fen, cand, best) {
  const empty = { rawScore: 0, netScore: 0, evalLossCp: 0, reasons: [] };
  if (!cand?.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const startTargets = countAttackedEnemyPieces(chessStart, myColor);
  const afterTargets = countAttackedEnemyPieces(chessAfter, myColor);
  const startQueens = countQueensOnBoard(chessStart);
  const tensionStart = countMutualTension(chessStart);
  const tensionAfter = countMutualTension(chessAfter);

  const immediateSac = Boolean(
    cand.isBrilliantCandidate || (cand.sacrifice?.isSacrifice && !cand.sacrifice?._suppressedByFilter)
  );
  const plannedSac = getPlannedSac(cand);
  const reasons = [];
  let rawScore = 0;

  if (cand.isBrilliantCandidate) {
    rawScore += 34;
    reasons.push('Giftiges !!-Opfer');
  } else if (cand.sacrifice?.isSacrifice && !cand.sacrifice?._suppressedByFilter) {
    rawScore += 24;
    reasons.push('Verstecktes Opfer');
  } else if (plannedSac) {
    rawScore += 22;
    reasons.push(`Falle plant ${plannedSac.san}!!`);
  }

  // v5.0: echte Fallen-Dichte / Only-Move-Druck aus kurzer Gegner-Probe
  if (cand.trapProbe && typeof cand.trapProbe === 'object') {
    const gap = Number(cand.trapProbe.onlyMoveGapCp) || 0;
    const losing = Number(cand.trapProbe.losingReplies) || 0;
    if (gap >= 140) {
      rawScore += 28;
      reasons.push('Gegner im Only-Move-Zwang!');
    }
    if (losing >= 2) {
      rawScore += 20;
      reasons.push('Hohe Fallen-Dichte');
    } else if (losing === 1) {
      rawScore += 10;
      reasons.push('Versteckte Falle');
    }
  } else {
    // Schneller statischer Antwort-Druck wenn keine Live-Trap-Probe vorliegt
    try {
      const oppLegalCount = chessAfter.moves().length;
      if (oppLegalCount > 0 && oppLegalCount <= 4) {
        rawScore += 14;
        reasons.push('Enge Gegner-Auswahl');
      }
    } catch { /* ignore */ }
    if (afterTargets.undefended > startTargets.undefended) {
      rawScore += 10;
      reasons.push('Ungedeckte Zielfigur');
    }
  }

  const fork = countForkTargetsFromSquare(chessAfter, moveObj.to, myColor);
  const newHeavyTargets = afterTargets.heavy - startTargets.heavy;
  const newTotalTargets = afterTargets.total - startTargets.total;

  if (fork.attacksKing && fork.valuable >= 2) {
    rawScore += 30;
    reasons.push('Königsgabel!');
  } else if ((fork.total >= 2 && fork.valuable >= 1) || newHeavyTargets >= 2) {
    rawScore += 24;
    reasons.push('Gabel / Doppelangriff');
  } else if (newHeavyTargets > 0) {
    rawScore += 16;
    reasons.push('Drohung auf Schwerfigur');
  }

  if (!moveObj.captured && (newTotalTargets >= 2 || tensionAfter - tensionStart >= 2)) {
    rawScore += 18;
    reasons.push('Versteckte Taktik-Drohung');
  }

  if (chessAfter.isCheck()) {
    rawScore += 12;
    reasons.push('Giftiges Schach');
  }

  const rankTo = parseInt(moveObj.to[1], 10);
  const inEnemyHalf = myColor === 'w' ? rankTo >= 5 : rankTo <= 4;
  if (moveObj.piece === 'n' && inEnemyHalf) {
    rawScore += 12;
    reasons.push('Giftiger Springer-Vorstoß');
  }

  const queenTrade = isQueenTradeMove(fen, pv);
  if (startQueens.both && queenTrade && !immediateSac && !plannedSac) {
    rawScore -= 26;
  } else if (
    moveObj.captured &&
    moveObj.captured !== 'p' &&
    !chessAfter.isCheck() &&
    rawScore < 16
  ) {
    rawScore -= 8;
  }

  const evalLossCp = getEvalLossCp(best, cand);
  const netScore = Math.round((rawScore - evalLossCp * 0.9) * 10) / 10;
  return { rawScore, netScore, evalLossCp, reasons };
}

/**
 * Drawless-Evaluator: hält die Bewertung aktiv nahe 0.00 (Equal), steuert Wiederholungen & tote Endspiele an.
 */
export function evaluateDrawlessCandidate(fen, cand, best, { recentFens = null } = {}) {
  const empty = { absCp: 9999, tieBonus: 0, netScore: -9999, evalLossCp: 0, reasons: [] };
  if (!cand?.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const startQueens = countQueensOnBoard(chessStart);
  const tensionStart = countMutualTension(chessStart);
  const tensionAfter = countMutualTension(chessAfter);
  const startOwnDanger = kingZonePressure(chessStart, findKingSquareOnBoard(chessStart, myColor), oppColor);
  const afterOwnDanger = kingZonePressure(chessAfter, findKingSquareOnBoard(chessAfter, myColor), oppColor);
  const ownDangerIncrease = Math.max(0, afterOwnDanger - startOwnDanger);

  const afterCore = fenCorePrefix(chessAfter.fen());
  const seenCount = getRecentFenSeenCount(recentFens, afterCore);
  const isImmediateDraw = Boolean(
    chessAfter.isDraw() ||
    chessAfter.isStalemate() ||
    chessAfter.isThreefoldRepetition() ||
    chessAfter.isInsufficientMaterial() ||
    seenCount >= 2
  );
  const cCp = isImmediateDraw ? 0 : (cand.scoreType === 'cp' ? (cand.cp ?? cand.score ?? 0) : 9999);
  const absCp = Math.abs(cCp);
  const reasons = [];
  let tieBonus = 0;

  if (isImmediateDraw) {
    tieBonus += 30;
    reasons.unshift('Sofortiges Remis / Wiederholung');
  } else if (seenCount === 1) {
    tieBonus += 18;
    reasons.push('Steuert Zugwiederholung an');
  }

  const nonPawnAfter = countNonPawnPieces(chessAfter);
  if (absCp <= 35 && (isOppositeColorBishopsEndgame(chessAfter) || nonPawnAfter <= 2)) {
    tieBonus += 14;
    reasons.push('Totes Remis-Endspiel');
  }

  if (startQueens.both && isQueenTradeMove(fen, pv)) {
    tieBonus += 12;
    reasons.push('Damentausch zur Ausgeglichenheit');
  }
  if (moveObj.captured && moveObj.captured !== 'p') {
    tieBonus += 8;
    reasons.push('Figurenabtausch');
  }
  if (cand.wdl && Number.isFinite(cand.wdl.draw) && cand.wdl.draw >= 500) {
    tieBonus += Math.min(10, Math.round((cand.wdl.draw - 400) / 60));
    reasons.push('Hohe Remis-Tendenz');
  }
  if (chessAfter.isCheck() && absCp <= 30) {
    tieBonus += 8;
    reasons.push('Ausgleichendes Schach');
  }
  if (tensionAfter < tensionStart) {
    tieBonus += 6;
    reasons.push('Spannung neutralisiert');
  }
  if (ownDangerIncrease === 0) {
    tieBonus += 4;
  }

  const evalLossCp = getEvalLossCp(best, cand);
  const bonusCap = isImmediateDraw ? 45 : (seenCount === 1 ? 36 : 28);
  const netScore = Math.round((-absCp * 2.0 + Math.min(bonusCap, tieBonus)) * 10) / 10;
  return { absCp, tieBonus, netScore, evalLossCp, reasons };
}

/**
 * Endgameless-Evaluator: forciert Damentausch, Freibauern, Vereinfachung & Königszentralisierung.
 */
export function evaluateEndgamelessCandidate(fen, cand, best) {
  const empty = { rawScore: 0, netScore: 0, evalLossCp: 0, reasons: [] };
  if (!cand?.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const startQueens = countQueensOnBoard(chessStart);
  const passedStart = countPassedPawns(chessStart, myColor);
  const passedAfter = countPassedPawns(chessAfter, myColor);
  const doubledStart = countDoubledPawns(chessStart, myColor);
  const doubledAfter = countDoubledPawns(chessAfter, myColor);
  const startOwnDanger = kingZonePressure(chessStart, findKingSquareOnBoard(chessStart, myColor), oppColor);
  const afterOwnDanger = kingZonePressure(chessAfter, findKingSquareOnBoard(chessAfter, myColor), oppColor);
  const ownDangerIncrease = Math.max(0, afterOwnDanger - startOwnDanger);
  const nonPawnPieces = countNonPawnPieces(chessStart);

  const reasons = [];
  let rawScore = 0;
  const candCp = cand.scoreType === 'cp' ? (cand.cp ?? cand.score ?? 0) : 0;
  const bestCp = best?.scoreType === 'cp' ? (best.cp ?? best.score ?? 0) : 0;

  if (startQueens.both && isQueenTradeMove(fen, pv) && candCp >= -20) {
    rawScore += 24;
    reasons.push('Damentausch ins Endspiel');
  }
  if (bestCp >= 50 && moveObj.captured && moveObj.captured !== 'p') {
    rawScore += 14;
    reasons.push('Vorteil vereinfacht');
  }
  if (passedAfter.total > passedStart.total) {
    rawScore += 20;
    reasons.push('Freibauer geschaffen');
  } else if (moveObj.piece === 'p' && passedAfter.advanced > passedStart.advanced) {
    rawScore += 14;
    reasons.push('Freibauer vorgestoßen');
  }
  if (nonPawnPieces <= 8 && moveObj.piece === 'k') {
    if (kingDistToCenter(moveObj.to) < kingDistToCenter(moveObj.from)) {
      rawScore += 16;
      reasons.push('König aktiv zentralisiert');
    }
  }
  if (ownDangerIncrease <= 0) {
    rawScore += 8;
  }
  if (doubledAfter > doubledStart) {
    rawScore -= 10;
  }

  const evalLossCp = getEvalLossCp(best, cand);
  const netScore = Math.round((rawScore - evalLossCp * 1.1) * 10) / 10;
  return { rawScore, netScore, evalLossCp, reasons };
}

/**
 * Gambitless-Evaluator: sucht aktive Bauern- & Figurenopfer, Bauernhebel & Tempo-Initiative.
 */
export function evaluateGambitlessCandidate(fen, cand, best) {
  const empty = { rawScore: 0, netScore: 0, evalLossCp: 0, reasons: [] };
  if (!cand?.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const startQueens = countQueensOnBoard(chessStart);
  const startAttack = kingZonePressure(chessStart, findKingSquareOnBoard(chessStart, oppColor), myColor);
  const afterAttack = kingZonePressure(chessAfter, findKingSquareOnBoard(chessAfter, oppColor), myColor);
  const attackGain = Math.max(0, afterAttack - startAttack);

  const immediateSac = Boolean(
    cand.isBrilliantCandidate || (cand.sacrifice?.isSacrifice && !cand.sacrifice?._suppressedByFilter)
  );
  const plannedSac = getPlannedSac(cand);
  const reasons = [];
  let rawScore = 0;

  if (cand.isBrilliantCandidate) {
    rawScore += 40;
    reasons.push('Romantisches Opfer !!');
  } else if (cand.sacrifice?.isSacrifice && !cand.sacrifice?._suppressedByFilter) {
    rawScore += 28;
    reasons.push('Aktives Gambit-Opfer');
  } else if (plannedSac) {
    rawScore += 22;
    reasons.push(`Plant ${plannedSac.san}!!`);
  }

  const fromRank = parseInt(moveObj.from[1], 10);
  const toRank = parseInt(moveObj.to[1], 10);
  const isLeverPawn = moveObj.piece === 'p' && (
    (myColor === 'w' && (toRank === 4 || toRank === 5)) ||
    (myColor === 'b' && (toRank === 5 || toRank === 4))
  );
  if (isLeverPawn) {
    rawScore += 14;
    reasons.push('Scharfer Bauernhebel');
  }

  const isBackRankDev = (moveObj.piece === 'n' || moveObj.piece === 'b') && (
    (myColor === 'w' && fromRank === 1) || (myColor === 'b' && fromRank === 8)
  );
  if (isBackRankDev) {
    rawScore += 14;
    reasons.push('Tempo-Entwicklung');
  }

  if (attackGain >= 0.8) {
    rawScore += Math.min(20, Math.round(attackGain * 10));
    reasons.push('Initiative am Königsflügel');
  }

  if (chessAfter.isCheck()) {
    rawScore += 10;
    reasons.push('Zwingendes Schach');
  }

  if (startQueens.both && isQueenTradeMove(fen, pv) && !immediateSac) {
    rawScore -= 24;
  }

  const evalLossCp = getEvalLossCp(best, cand);
  const netScore = Math.round((rawScore - evalLossCp * 0.8) * 10) / 10;
  return { rawScore, netScore, evalLossCp, reasons };
}

/**
 * Fortressless-Evaluator: maximale Königssicherheit, Rochade, Prophylaxe & solide Struktur.
 */
export function evaluateFortresslessCandidate(fen, cand, best, baselineOwnDanger = null) {
  const empty = { rawScore: 0, netScore: 0, evalLossCp: 0, ownDangerIncrease: 0, kingSafe: true, reasons: [] };
  if (!cand?.move) return empty;
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const startOwnDanger = kingZonePressure(chessStart, findKingSquareOnBoard(chessStart, myColor), oppColor);
  const afterOwnDanger = kingZonePressure(chessAfter, findKingSquareOnBoard(chessAfter, myColor), oppColor);
  const ownDangerIncrease = Math.max(0, afterOwnDanger - startOwnDanger);
  const oppTargetsStart = countAttackedEnemyPieces(chessStart, oppColor).total;
  const oppTargetsAfter = countAttackedEnemyPieces(chessAfter, oppColor).total;
  const tensionStart = countMutualTension(chessStart);
  const tensionAfter = countMutualTension(chessAfter);
  const doubledStart = countDoubledPawns(chessStart, myColor);
  const doubledAfter = countDoubledPawns(chessAfter, myColor);

  const reasons = [];
  let rawScore = 0;

  if (moveObj.flags && (moveObj.flags.includes('k') || moveObj.flags.includes('q'))) {
    rawScore += 24;
    reasons.push('Rochade in die Festung');
  }
  if (ownDangerIncrease <= 0) {
    rawScore += 16;
    reasons.push('König unantastbar');
    if (afterOwnDanger < startOwnDanger) {
      rawScore += 10;
      reasons.push('Königsgefahr entschärft');
    }
  }
  const kingSafe = ownDangerIncrease <= Math.max(0.5, (baselineOwnDanger ?? 0) + 0.4);
  if (!kingSafe) {
    rawScore -= 24;
  }
  if (oppTargetsAfter < oppTargetsStart) {
    rawScore += 16;
    reasons.push('Prophylaxe gegen Gegenspiel');
  }
  if (tensionAfter < tensionStart) {
    rawScore += 10;
    reasons.push('Stellung konsolidiert');
  }
  if (doubledAfter > doubledStart) {
    rawScore -= 14;
  }

  const evalLossCp = getEvalLossCp(best, cand);
  const netScore = Math.round((rawScore - evalLossCp * 1.3) * 10) / 10;
  return { rawScore, netScore, evalLossCp, ownDangerIncrease, kingSafe, reasons };
}

/**
 * Loseless-Evaluator (Anti-Chess / Worstfish): sucht aktiv den objektiv schlechtesten legalen Zug.
 */
export function evaluateLoselessCandidate(fen, cand, best) {
  const empty = { badness: -999999, evalLossCp: 0, reasons: [] };
  if (!cand?.move) return empty;
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const startOwnDanger = kingZonePressure(chessStart, findKingSquareOnBoard(chessStart, myColor), oppColor);
  const afterOwnDanger = kingZonePressure(chessAfter, findKingSquareOnBoard(chessAfter, myColor), oppColor);

  const reasons = [];
  let badness = 0;

  if (cand.scoreType === 'mate' && cand.mateIn !== null && cand.mateIn !== undefined) {
    if (cand.mateIn < 0) {
      badness = 200000 - Math.abs(cand.mateIn) * 100;
      reasons.push(`Lässt Matt in ${Math.abs(cand.mateIn)} zu!`);
    } else {
      badness = -200000 + cand.mateIn * 100;
      reasons.push('Zwangsmatt unvermeidbar');
    }
  } else {
    const cp = cand.cp ?? cand.score ?? 0;
    badness = -cp;
  }

  const evalLossCp = getEvalLossCp(best, cand);
  if (evalLossCp >= 300) {
    reasons.push('Massiver Patzer!');
  } else if (evalLossCp >= 100) {
    reasons.push('Verschenkt Vorteil');
  }

  if (
    ['q', 'r', 'b', 'n'].includes(moveObj.piece) &&
    typeof chessAfter.attackers === 'function' &&
    chessAfter.attackers(moveObj.to, oppColor).length > 0 &&
    chessAfter.attackers(moveObj.to, myColor).length === 0
  ) {
    badness += 12;
    reasons.push('Stellt Figur ungedeckt ein!');
  }
  if (afterOwnDanger > startOwnDanger) {
    badness += 6;
    reasons.push('Öffnet eigenen König');
  }
  if (!chessAfter.isCheckmate() && (chessAfter.isDraw() || chessAfter.isStalemate())) {
    badness -= 15;
  }

  return { badness, evalLossCp, reasons };
}

/**
 * Kingless-Evaluator (Bongcloud): schickt den eigenen König aktiv nach vorne ins Zentrum.
 */
export function evaluateKinglessCandidate(fen, cand, best) {
  const empty = { rawScore: 0, netScore: 0, evalLossCp: 0, isKingWalk: false, reasons: [] };
  if (!cand?.move) return empty;
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const isCastling = moveObj.san === 'O-O' || moveObj.san === 'O-O-O';
  const isKingWalk = moveObj.piece === 'k' && !isCastling;
  const fromRank = parseInt(moveObj.from[1], 10);
  const toRank = parseInt(moveObj.to[1], 10);
  const homeKingSq = myColor === 'w' ? 'e1' : 'e8';
  const ownKingSq = findKingSquareOnBoard(chessStart, myColor);
  const reasons = [];
  let rawScore = 0;

  if (isKingWalk) {
    rawScore += 65;
    reasons.push('Königsmarsch!');
    if (myColor === 'w' ? toRank > fromRank : toRank < fromRank) {
      rawScore += 35;
      reasons.push('König rückt mutig vor');
    }
    if (kingDistToCenter(moveObj.to) < kingDistToCenter(moveObj.from)) {
      rawScore += 20;
      reasons.push('König ins Zentrum');
    }
  } else if (isCastling) {
    rawScore -= 25;
  } else if (
    moveObj.piece === 'p' &&
    ownKingSq === homeKingSq &&
    (moveObj.from === (myColor === 'w' ? 'e2' : 'e7') || moveObj.from === (myColor === 'w' ? 'd2' : 'd7'))
  ) {
    rawScore += 30;
    reasons.push('Öffnet Weg für den König!');
  }

  const evalLossCp = getEvalLossCp(best, cand);
  const netScore = Math.round((rawScore - evalLossCp * 0.25) * 10) / 10;
  return { rawScore, netScore, evalLossCp, isKingWalk, reasons };
}

/**
 * Checkless-Evaluator: maximiert Schachgebote, Doppelschachs, Schach-Serien & forcierende Züge.
 */
export function evaluateChecklessCandidate(fen, cand, best) {
  const empty = { rawScore: 0, netScore: 0, evalLossCp: 0, isCheck: false, reasons: [] };
  if (!cand?.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const startAttack = kingZonePressure(chessStart, findKingSquareOnBoard(chessStart, oppColor), myColor);
  const afterAttack = kingZonePressure(chessAfter, findKingSquareOnBoard(chessAfter, oppColor), myColor);
  const isCheck = chessAfter.isCheck();
  const reasons = [];
  let rawScore = 0;

  if (chessAfter.isCheckmate()) {
    rawScore += 200;
    reasons.push('Schachmatt!');
  } else if (isCheck) {
    const enemyKingSq = findKingSquareOnBoard(chessAfter, oppColor);
    const checkers = typeof chessAfter.attackers === 'function' && enemyKingSq
      ? chessAfter.attackers(enemyKingSq, myColor).length
      : 1;
    if (checkers >= 2) {
      rawScore += 52;
      reasons.push('Doppelschach!');
    } else {
      rawScore += 36;
      reasons.push('Direktes Schachgebot');
    }
  }

  let pvCheckBonus = 0;
  try {
    const sim = new Chess(chessAfter.fen());
    for (let k = 0; k < Math.min(6, pv.length - 1); k++) {
      const p = parseUciMove(pv[k + 1]);
      if (!p) break;
      const m = sim.move(p);
      if (!m) break;
      if (k % 2 === 1 && sim.isCheck()) {
        pvCheckBonus += 14;
        if (pvCheckBonus >= 28) break;
      }
    }
  } catch { /* ignore */ }
  if (pvCheckBonus > 0) {
    rawScore += pvCheckBonus;
    reasons.push('Schach-Serie');
  }

  if (moveObj.captured) {
    rawScore += 14;
    reasons.push('Forcierender Schlag');
  }
  if (afterAttack > startAttack) {
    rawScore += 10;
    reasons.push('Königsjagd');
  }

  const evalLossCp = getEvalLossCp(best, cand);
  const netScore = Math.round((rawScore - evalLossCp * 0.45) * 10) / 10;
  return { rawScore, netScore, evalLossCp, isCheck, reasons };
}

/**
 * Pawnless-Evaluator: treibt Bauernstürme, Freibauern & Umwandlungen voran.
 */
export function evaluatePawnlessCandidate(fen, cand, best) {
  const empty = { rawScore: 0, netScore: 0, evalLossCp: 0, reasons: [] };
  if (!cand?.move) return empty;
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const fromRank = parseInt(moveObj.from[1], 10);
  const toRank = parseInt(moveObj.to[1], 10);
  const toFile = moveObj.to.charCodeAt(0) - 97;
  const enemyKingSq = findKingSquareOnBoard(chessAfter, oppColor);
  const startPassed = countPassedPawns(chessStart, myColor);
  const afterPassed = countPassedPawns(chessAfter, myColor);
  const reasons = [];
  let rawScore = 0;

  if (moveObj.promotion) {
    rawScore += 55;
    reasons.push('Bauernumwandlung!');
  }
  if (afterPassed.total > startPassed.total || afterPassed.advanced > startPassed.advanced) {
    rawScore += 26;
    reasons.push('Neuer Freibauer');
  }
  if (moveObj.piece === 'p') {
    rawScore += 16;
    reasons.push('Bauern-Vormarsch');
    if (myColor === 'w' ? toRank >= 6 : toRank <= 3) {
      rawScore += 34;
      reasons.push('Gefährlicher Vorstoß');
    }
    if (Math.abs(toRank - fromRank) === 2) {
      rawScore += 6;
      reasons.push('Raumgewinn');
    }
    if (
      enemyKingSq &&
      Math.abs((enemyKingSq.charCodeAt(0) - 97) - toFile) <= 2 &&
      (myColor === 'w' ? toRank >= 4 : toRank <= 5)
    ) {
      rawScore += 22;
      reasons.push('Bauernsturm am Königsflügel');
    }
    if (new Set(['d4', 'e4', 'd5', 'e5', 'c4', 'f4', 'c5', 'f5']).has(moveObj.to)) {
      rawScore += 8;
      reasons.push('Zentrumskontrolle');
    }
  }
  if (countDoubledPawns(chessAfter, myColor) > countDoubledPawns(chessStart, myColor)) {
    rawScore -= 8;
  }

  const evalLossCp = getEvalLossCp(best, cand);
  const netScore = Math.round((rawScore - evalLossCp * 0.7) * 10) / 10;
  return { rawScore, netScore, evalLossCp, reasons };
}

/**
 * Tradeless-Evaluator: hasst Abtausch und hält maximale Figurenzahl & Spannung auf dem Brett.
 */
export function evaluateTradelessCandidate(fen, cand, best) {
  const empty = { rawScore: 0, netScore: 0, evalLossCp: 0, reasons: [] };
  if (!cand?.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const startQueens = countQueensOnBoard(chessStart);
  const queenTrade = isQueenTradeMove(fen, pv);
  const nonPawnStart = countNonPawnPieces(chessStart);
  const nonPawnAfter = countNonPawnPieces(chessAfter);
  const tensionStart = countMutualTension(chessStart);
  const tensionAfter = countMutualTension(chessAfter);
  const reasons = [];
  let rawScore = 0;

  if (startQueens.both && queenTrade) {
    rawScore -= 48;
  } else if (moveObj.captured && moveObj.captured !== 'p') {
    if (pv.length >= 2 && pv[1].slice(2, 4) === moveObj.to) {
      rawScore -= 28;
    } else if (!cand.isBrilliantCandidate) {
      rawScore -= 12;
    }
  }
  if (nonPawnAfter === nonPawnStart) {
    rawScore += 14;
    reasons.push('Hält alle Figuren auf dem Brett');
  }
  if (
    !moveObj.captured &&
    moveObj.piece !== 'p' &&
    moveObj.piece !== 'k' &&
    typeof chessStart.attackers === 'function' &&
    chessStart.attackers(moveObj.from, oppColor).length > 0 &&
    (chessAfter.attackers(moveObj.to, oppColor).length === 0 || chessAfter.attackers(moveObj.to, myColor).length > 0)
  ) {
    rawScore += 22;
    reasons.push('Weicht Abtausch aus');
  }
  if (tensionAfter > tensionStart) {
    rawScore += 16;
    reasons.push('Maximale Brettspannung');
  }
  if (startQueens.both && !queenTrade) {
    rawScore += 8;
    reasons.push('Komplexes Mittelspiel');
  }

  const evalLossCp = getEvalLossCp(best, cand);
  const netScore = Math.round((rawScore - evalLossCp * 0.75) * 10) / 10;
  return { rawScore, netScore, evalLossCp, reasons };
}

/**
 * Custom-Modell-Evaluator: bewertet Kandidaten anhand benutzerdefinierter Gewichtungs-Slider (-50..100).
 */
export function evaluateCustomCandidate(fen, cand, best, profile = {}) {
  const empty = { rawScore: 0, netScore: 0, evalLossCp: 0, reasons: [] };
  if (!cand?.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const clampW = (val, min = -50, max = 100) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : 0;
  };
  const w = profile?.weights && typeof profile.weights === 'object' ? profile.weights : {};
  const wSac = clampW(w.sacrifice) / 50;
  const wCheck = clampW(w.check) / 50;
  const wKingWalk = clampW(w.kingWalk) / 50;
  const wPawn = clampW(w.pawnStorm) / 50;
  const wNoTrade = clampW(w.avoidTrade) / 50;
  const wSafety = clampW(w.kingSafety) / 50;
  const wEqual = clampW(w.equalBias, 0, 100);

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const isCastling = moveObj.san === 'O-O' || moveObj.san === 'O-O-O';
  const fromRank = parseInt(moveObj.from[1], 10);
  const toRank = parseInt(moveObj.to[1], 10);
  const plannedSac = getPlannedSac(cand);
  const reasons = [];
  let rawScore = 0;

  if (wSac !== 0) {
    let s = 0;
    if (cand.isBrilliantCandidate) s += 40;
    else if (cand.sacrifice?.isSacrifice && !cand.sacrifice?._suppressedByFilter) s += 28;
    else if (plannedSac) s += 20;
    if (s !== 0) {
      rawScore += s * wSac;
      if (wSac > 0) reasons.push(cand.isBrilliantCandidate ? 'Opfer !!' : 'Opfer-Idee');
    }
  }

  if (wCheck !== 0) {
    let s = 0;
    if (chessAfter.isCheckmate()) s += 100;
    else if (chessAfter.isCheck()) s += 35;
    if (moveObj.captured) s += 12;
    if (s !== 0) {
      rawScore += s * wCheck;
      if (wCheck > 0 && chessAfter.isCheck()) reasons.push('Schach-Druck');
    }
  }

  if (wKingWalk !== 0) {
    let s = 0;
    if (moveObj.piece === 'k' && !isCastling) {
      s += 45;
      if (myColor === 'w' ? toRank > fromRank : toRank < fromRank) s += 20;
    } else if (isCastling) {
      s -= 15;
    }
    if (s !== 0) {
      rawScore += s * wKingWalk;
      if (wKingWalk > 0 && moveObj.piece === 'k' && !isCastling) reasons.push('Königsmarsch');
    }
  }

  if (wPawn !== 0) {
    let s = 0;
    if (moveObj.promotion) s += 40;
    if (moveObj.piece === 'p') {
      s += 20;
      if (myColor === 'w' ? toRank >= 5 : toRank <= 4) s += 18;
    }
    const startPassed = countPassedPawns(chessStart, myColor);
    const afterPassed = countPassedPawns(chessAfter, myColor);
    if (afterPassed.total > startPassed.total || afterPassed.advanced > startPassed.advanced) s += 24;
    if (s !== 0) {
      rawScore += s * wPawn;
      if (wPawn > 0 && (moveObj.piece === 'p' || moveObj.promotion)) reasons.push('Bauernsturm');
    }
  }

  if (wNoTrade !== 0) {
    let s = 0;
    const startQueens = countQueensOnBoard(chessStart);
    const queenTrade = isQueenTradeMove(fen, pv);
    if (startQueens.both && queenTrade) s -= 35;
    else if (moveObj.captured && moveObj.captured !== 'p') s -= 15;
    if (countNonPawnPieces(chessAfter) === countNonPawnPieces(chessStart)) s += 18;
    if (countMutualTension(chessAfter) > countMutualTension(chessStart)) s += 14;
    if (s !== 0) {
      rawScore += s * wNoTrade;
      if (wNoTrade > 0 && s > 0) reasons.push('Spannung erhalten');
    }
  }

  if (wSafety !== 0) {
    const startOwnDanger = kingZonePressure(chessStart, findKingSquareOnBoard(chessStart, myColor), oppColor);
    const afterOwnDanger = kingZonePressure(chessAfter, findKingSquareOnBoard(chessAfter, myColor), oppColor);
    const ownDangerIncrease = Math.max(0, afterOwnDanger - startOwnDanger);
    let s = 0;
    if (isCastling) s += 24;
    if (ownDangerIncrease <= 0) s += 18;
    else s -= 20;
    rawScore += s * wSafety;
    if (wSafety > 0 && s > 0) reasons.push('Königssicherheit');
  }

  if (wEqual > 0 && cand.scoreType === 'cp') {
    const cp = cand.cp ?? cand.score ?? 0;
    rawScore -= Math.abs(cp) * (wEqual / 100) * 0.4;
    if (Math.abs(cp) <= 25) reasons.push('Balance nahe 0.00');
  }

  const evalLossCp = getEvalLossCp(best, cand);
  const netScore = Math.round((rawScore - evalLossCp * 0.6) * 10) / 10;
  return { rawScore: Math.round(rawScore * 10) / 10, netScore, evalLossCp, reasons: reasons.slice(0, 3) };
}

function findPieceSquares(chess, color, type) {
  const squares = [];
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq && sq.color === color && sq.type === type) {
        squares.push(sq.square);
      }
    }
  }
  return squares;
}

function detectPinOrXrayOnKingOrQueen(chess, fromSq, moverColor) {
  const piece = chess.get(fromSq);
  if (!piece || piece.color !== moverColor || !['b', 'r', 'q'].includes(piece.type)) {
    return { pinned: false, target: null };
  }
  const oppColor = moverColor === 'w' ? 'b' : 'w';
  const dirs = [];
  if (piece.type === 'b' || piece.type === 'q') {
    dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
  }
  if (piece.type === 'r' || piece.type === 'q') {
    dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
  }
  const startFile = fromSq.charCodeAt(0) - 97;
  const startRank = parseInt(fromSq[1], 10) - 1;
  for (const [df, dr] of dirs) {
    let f = startFile + df;
    let r = startRank + dr;
    let firstEnemy = null;
    while (f >= 0 && f < 8 && r >= 0 && r < 8) {
      const sqName = `${String.fromCharCode(97 + f)}${r + 1}`;
      const occ = chess.get(sqName);
      if (occ) {
        if (!firstEnemy) {
          if (occ.color === oppColor && ['n', 'b', 'r', 'q'].includes(occ.type)) {
            firstEnemy = occ;
          } else {
            break;
          }
        } else {
          if (occ.color === oppColor && (occ.type === 'k' || occ.type === 'q')) {
            return { pinned: true, target: occ.type };
          }
          break;
        }
      }
      f += df;
      r += dr;
    }
  }
  return { pinned: false, target: null };
}

/**
 * Dirtyless-Evaluator: dreckiges Straßen-Schach (Giftköder, Scheinopfer, Fesselungen, Abzugs-/Doppelschach, Damen-Belästigung & Chaos).
 */
export function evaluateDirtylessCandidate(fen, cand, best) {
  const empty = { rawScore: 0, netScore: 0, evalLossCp: 0, reasons: [] };
  if (!cand?.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const evalLossCp = getEvalLossCp(best, cand);
  const startTargets = countAttackedEnemyPieces(chessStart, myColor);
  const afterTargets = countAttackedEnemyPieces(chessAfter, myColor);
  const startQueens = countQueensOnBoard(chessStart);
  const tensionStart = countMutualTension(chessStart);
  const tensionAfter = countMutualTension(chessAfter);
  const startOppKingDanger = kingZonePressure(chessStart, findKingSquareOnBoard(chessStart, oppColor), myColor);
  const afterOppKingDanger = kingZonePressure(chessAfter, findKingSquareOnBoard(chessAfter, oppColor), myColor);

  const immediateSac = Boolean(
    cand.isBrilliantCandidate || (cand.sacrifice?.isSacrifice && !cand.sacrifice?._suppressedByFilter)
  );
  const plannedSac = getPlannedSac(cand);
  const reasons = [];
  let rawScore = 0;

  // 1. Live trapProbe oder statischer Antwortdruck
  if (cand.trapProbe && typeof cand.trapProbe === 'object') {
    const gap = Number(cand.trapProbe.onlyMoveGapCp) || 0;
    const losing = Number(cand.trapProbe.losingReplies) || 0;
    if (gap >= 120) {
      rawScore += 34;
      reasons.push('Ekliger Only-Move-Zwang!');
    }
    if (losing >= 2) {
      rawScore += 26;
      reasons.push('Minenfeld / Giftfalle');
    } else if (losing === 1) {
      rawScore += 14;
      reasons.push('Giftköder');
    }
  } else {
    try {
      const oppLegalCount = chessAfter.moves().length;
      if (oppLegalCount > 0 && oppLegalCount <= 4) {
        rawScore += 14;
        reasons.push('Enge Gegner-Auswahl');
      }
    } catch { /* ignore */ }
    if (afterTargets.undefended > startTargets.undefended) {
      rawScore += 12;
      reasons.push('Ungedeckte Zielfigur');
    }
  }

  // 2. Vergifteter Köder (Poisoned Bait)
  if (evalLossCp <= 55 && (cand.scoreType !== 'cp' || (cand.cp ?? cand.score ?? 0) >= -90) && typeof chessAfter.attackers === 'function') {
    const movedAttacked = chessAfter.attackers(moveObj.to, oppColor).length > 0;
    const isTrivialPawnSwap = moveObj.piece === 'p' && moveObj.captured === 'p';
    let ownBait = false;
    for (const row of chessAfter.board()) {
      for (const sq of row) {
        if (!sq || sq.color !== myColor || !['n', 'b', 'r', 'q'].includes(sq.type)) continue;
        if (chessAfter.attackers(sq.square, oppColor).length > 0 && chessAfter.attackers(sq.square, myColor).length === 0) {
          ownBait = true;
          break;
        }
      }
      if (ownBait) break;
    }
    if ((movedAttacked && !isTrivialPawnSwap) || ownBait) {
      rawScore += 24;
      reasons.push('Vergifteter Köder!');
    }
  }

  // 3. Scheinopfer & Fallen-Opfer
  if (cand.isBrilliantCandidate) {
    rawScore += 32;
    reasons.push('Dreckiges !!-Scheinopfer');
  } else if (cand.sacrifice?.isSacrifice && !cand.sacrifice?._suppressedByFilter) {
    rawScore += 26;
    reasons.push('Giftiges Scheinopfer');
  } else if (plannedSac) {
    rawScore += 22;
    reasons.push('Hinterhältige Falle');
  }

  // 4. Brutale Schachs (Doppelschach / Abzugsschach / Gift-Schach)
  if (chessAfter.isCheck()) {
    const oppKingSq = findKingSquareOnBoard(chessAfter, oppColor);
    const kingAttackers = (oppKingSq && typeof chessAfter.attackers === 'function')
      ? chessAfter.attackers(oppKingSq, myColor)
      : [];
    if (kingAttackers.length >= 2) {
      rawScore += 32;
      reasons.push('Brutales Doppelschach!');
    } else if (kingAttackers.length === 1 && !kingAttackers.includes(moveObj.to)) {
      rawScore += 28;
      reasons.push('Gemeines Abzugsschach!');
    } else {
      rawScore += 10;
      reasons.push('Giftiges Schach');
    }
  }

  // 5. Gabeln & Fesselung/Spieß
  const fork = countForkTargetsFromSquare(chessAfter, moveObj.to, myColor);
  const newHeavyTargets = afterTargets.heavy - startTargets.heavy;
  if (fork.attacksKing && fork.valuable >= 2) {
    rawScore += 30;
    reasons.push('Gemeine Königsgabel!');
  } else if ((fork.total >= 2 && fork.valuable >= 1) || newHeavyTargets >= 2) {
    rawScore += 22;
    reasons.push('Doppelangriff / Gabel');
  }
  if (detectPinOrXrayOnKingOrQueen(chessAfter, moveObj.to, myColor).pinned) {
    rawScore += 22;
    reasons.push('Fiese Fesselung / Spieß');
  }

  // 6. Damen-Belästigung
  if (moveObj.piece !== 'q' && moveObj.piece !== 'k' && typeof chessAfter.attackers === 'function') {
    const oppQueens = findPieceSquares(chessAfter, oppColor, 'q');
    if (oppQueens.some((qSq) => chessAfter.attackers(qSq, myColor).includes(moveObj.to))) {
      rawScore += 18;
      reasons.push('Damen-Belästigung');
    }
  }

  // 7. Unorthodoxe Giftzüge
  const toFile = moveObj.to[0];
  const toRank = parseInt(moveObj.to[1], 10);
  if (moveObj.promotion === 'n') {
    rawScore += 28;
    reasons.push('Freche Springer-Unterverwandlung!');
  }
  if (moveObj.piece === 'n' && (myColor === 'w' ? toRank >= 6 : toRank <= 3)) {
    rawScore += 16;
    reasons.push('Ekliger Springer-Stachel');
  }
  if (moveObj.piece === 'p' && ['a', 'b', 'g', 'h'].includes(toFile) && (myColor === 'w' ? toRank >= 4 : toRank <= 5)) {
    rawScore += 14;
    reasons.push('Dreckiger Flanken-Vorstoß');
  }

  // 8. Chaos, Königs-Druck & Abtausch-Hass (Swindle-Instinkt)
  const tensionGain = tensionAfter - tensionStart;
  if (tensionGain >= 2) {
    rawScore += 16;
    reasons.push('Maximales Chaos');
  } else if (tensionGain >= 1) {
    rawScore += 10;
    reasons.push('Spannung verschärft');
  }
  if (afterOppKingDanger > startOppKingDanger) {
    rawScore += 12;
    reasons.push('Dreckiger Königs-Druck');
  }
  const queenTrade = isQueenTradeMove(fen, pv);
  if (startQueens.both && queenTrade && !immediateSac && !plannedSac) {
    rawScore -= 28;
  } else if (
    moveObj.captured &&
    moveObj.captured !== 'p' &&
    !chessAfter.isCheck() &&
    rawScore < 18
  ) {
    rawScore -= 10;
  }

  const netScore = Math.round((rawScore - evalLossCp * 0.65) * 10) / 10;
  return { rawScore: Math.round(rawScore * 10) / 10, netScore, evalLossCp, reasons };
}

// ---------- v8.0: 5 Neue Spezial-Modelle ----------

const CORE_CENTER = new Set(['d4', 'e4', 'd5', 'e5']);
const EXT_CENTER = new Set(['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6']);

function countPiecesOfType(chess, color, type) {
  let n = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq && sq.color === color && sq.type === type) n += 1;
    }
  }
  return n;
}

function isOutpostSquare(chess, sq, color) {
  const file = sq.charCodeAt(0) - 97;
  const rank = parseInt(sq[1], 10);
  const deepEnough = color === 'w' ? rank >= 4 && rank <= 6 : rank <= 5 && rank >= 3;
  if (!deepEnough) return false;
  const oppColor = color === 'w' ? 'b' : 'w';
  for (const row of chess.board()) {
    for (const p of row) {
      if (!p || p.type !== 'p' || p.color !== oppColor) continue;
      const pf = p.square.charCodeAt(0) - 97;
      const pr = parseInt(p.square[1], 10);
      if (Math.abs(pf - file) !== 1) continue;
      if (color === 'w' ? pr > rank : pr < rank) return false;
    }
  }
  return true;
}

function countCenterControl(chess, color) {
  if (typeof chess.attackers !== 'function') return 0;
  let score = 0;
  for (const sq of CORE_CENTER) {
    const attackers = chess.attackers(sq, color).length;
    const occ = chess.get(sq);
    score += attackers * 2;
    if (occ && occ.color === color) score += occ.type === 'p' ? 4 : 2;
  }
  for (const sq of EXT_CENTER) {
    score += chess.attackers(sq, color).length * 0.5;
  }
  return score;
}

function countMinorDeveloped(chess, color) {
  const homeRank = color === 'w' ? '1' : '8';
  let dev = 0;
  for (const f of ['b', 'c', 'f', 'g']) {
    const p = chess.get(`${f}${homeRank}`);
    if (!p || p.color !== color || (p.type !== 'n' && p.type !== 'b')) dev += 1;
  }
  return dev;
}

function hasPawnOnNeighborFiles(chess, sq, color) {
  const f = sq.charCodeAt(0) - 97;
  const r = parseInt(sq[1], 10);
  const supportRank = color === 'w' ? r - 1 : r + 1;
  if (supportRank < 1 || supportRank > 8) return false;
  for (const df of [-1, 1]) {
    const nf = f + df;
    if (nf < 0 || nf > 7) continue;
    const p = chess.get(`${String.fromCharCode(97 + nf)}${supportRank}`);
    if (p && p.color === color && p.type === 'p') return true;
  }
  return false;
}

/**
 * Knightless (v8.0): Springer-Künstler — liebt Vorposten, Springer-Akrobatik, Gabeln & das Springerpaar.
 */
export function evaluateKnightlessCandidate(fen, cand, best) {
  const evalLossCp = getEvalLossCp(best, cand);
  const pv = Array.isArray(cand?.pv) && cand.pv.length > 0 ? cand.pv : (cand?.move ? [cand.move] : []);
  const spec = parseUciMove(pv[0]);
  if (!spec) return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };

  let chessBefore;
  let chessAfter;
  let moveObj;
  try {
    chessBefore = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(spec);
  } catch {
    return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };
  }
  if (!moveObj) return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };

  const myColor = moveObj.color;
  const oppColor = myColor === 'w' ? 'b' : 'w';
  let rawScore = 0;
  const reasons = [];

  const knightsBefore = countPiecesOfType(chessBefore, myColor, 'n');
  const knightsAfter = countPiecesOfType(chessAfter, myColor, 'n');
  if (moveObj.piece === 'n') {
    rawScore += 22;
    reasons.push('Springer-Kunst');
    if (isOutpostSquare(chessAfter, moveObj.to, myColor)) {
      rawScore += 24;
      reasons.push('Springer-Vorposten!');
    } else if (CORE_CENTER.has(moveObj.to)) {
      rawScore += 14;
      reasons.push('Springer ins Zentrum');
    }
    const targets = countAttackedEnemyPieces(chessAfter, myColor);
    if (targets.total >= 2 || (chessAfter.isCheck() && targets.total >= 1)) {
      rawScore += 20;
      reasons.push('Springer-Gabeldruck');
    }
  }
  if (moveObj.captured === 'b' && moveObj.piece !== 'b') {
    rawScore += 16;
    reasons.push('Läufer gegen Springer');
  }
  if (moveObj.promotion === 'n') {
    rawScore += 32;
    reasons.push('Springer-Umwandlung!');
  }
  if (knightsBefore >= 2 && knightsAfter < knightsBefore && moveObj.captured !== 'b') {
    rawScore -= 20;
  }
  if (moveObj.piece === 'p' && hasPawnOnNeighborFiles(chessAfter, moveObj.to, myColor)) {
    rawScore += 6;
    reasons.push('Geschlossene Struktur');
  }
  const oppKnightsAfter = countPiecesOfType(chessAfter, oppColor, 'n');
  if (knightsAfter > oppKnightsAfter) rawScore += 6;

  const netScore = Math.round((rawScore - evalLossCp * 0.7) * 10) / 10;
  return { rawScore: Math.round(rawScore * 10) / 10, netScore, evalLossCp, reasons };
}

/**
 * Bishopless (v8.0): Läuferpaar-Meister — bewahrt das Läuferpaar, öffnet Diagonalen & liebt Fianchetto.
 */
export function evaluateBishoplessCandidate(fen, cand, best) {
  const evalLossCp = getEvalLossCp(best, cand);
  const pv = Array.isArray(cand?.pv) && cand.pv.length > 0 ? cand.pv : (cand?.move ? [cand.move] : []);
  const spec = parseUciMove(pv[0]);
  if (!spec) return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };

  let chessBefore;
  let chessAfter;
  let moveObj;
  try {
    chessBefore = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(spec);
  } catch {
    return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };
  }
  if (!moveObj) return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };

  const myColor = moveObj.color;
  let rawScore = 0;
  const reasons = [];

  const bishopsBefore = countPiecesOfType(chessBefore, myColor, 'b');
  const bishopsAfter = countPiecesOfType(chessAfter, myColor, 'b');
  const oppBishopsBefore = countPiecesOfType(chessBefore, myColor === 'w' ? 'b' : 'w', 'b');
  const oppBishopsAfter = countPiecesOfType(chessAfter, myColor === 'w' ? 'b' : 'w', 'b');

  if (moveObj.piece === 'b') {
    rawScore += 18;
    reasons.push('Läufer-Aktivität');
    if (['b2', 'g2', 'b7', 'g7'].includes(moveObj.to)) {
      rawScore += 18;
      reasons.push('Fianchetto-Diagonale');
    } else if (CORE_CENTER.has(moveObj.to) || EXT_CENTER.has(moveObj.to)) {
      rawScore += 10;
      reasons.push('Lange Diagonale');
    }
  }
  if (moveObj.captured === 'n' && bishopsAfter >= 2) {
    rawScore += 14;
    reasons.push('Läuferpaar gesichert');
  }
  if (oppBishopsBefore >= 2 && oppBishopsAfter < 2) {
    rawScore += 18;
    reasons.push('Gegner-Läuferpaar zerstört');
  }
  if (bishopsBefore >= 2 && bishopsAfter < 2) {
    rawScore -= 24;
  }
  if (moveObj.piece === 'p' && moveObj.captured) {
    rawScore += 12;
    reasons.push('Linien & Diagonalen öffnen');
  }
  if (moveObj.promotion === 'b') {
    rawScore += 20;
    reasons.push('Läufer-Unterverwandlung');
  }
  if (bishopsAfter >= 2) {
    rawScore += 8;
  }

  const netScore = Math.round((rawScore - evalLossCp * 0.75) * 10) / 10;
  return { rawScore: Math.round(rawScore * 10) / 10, netScore, evalLossCp, reasons };
}

/**
 * Speedless (v8.0): Blitz-Mattjäger — maximiert Tempo, Entwicklung, schnelle Rochade & Matt-Geschwindigkeit.
 */
export function evaluateSpeedlessCandidate(fen, cand, best) {
  const evalLossCp = getEvalLossCp(best, cand);
  const pv = Array.isArray(cand?.pv) && cand.pv.length > 0 ? cand.pv : (cand?.move ? [cand.move] : []);
  const spec = parseUciMove(pv[0]);
  if (!spec) return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };

  let chessBefore;
  let chessAfter;
  let moveObj;
  try {
    chessBefore = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(spec);
  } catch {
    return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };
  }
  if (!moveObj) return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };

  const myColor = moveObj.color;
  let rawScore = 0;
  const reasons = [];

  if (cand?.scoreType === 'mate' && cand.mateIn > 0) {
    rawScore += Math.max(20, 120 - cand.mateIn * 12);
    reasons.push(`Schnellmatt M${cand.mateIn}!`);
  }
  if (chessAfter.isCheck()) {
    rawScore += 22;
    reasons.push('Forcierendes Schach');
  }
  if (moveObj.flags && (moveObj.flags.includes('k') || moveObj.flags.includes('q'))) {
    rawScore += 24;
    reasons.push('Blitz-Rochade!');
  }
  const devGain = countMinorDeveloped(chessAfter, myColor) - countMinorDeveloped(chessBefore, myColor);
  if (devGain > 0) {
    rawScore += 20 * devGain;
    reasons.push('Entwicklungs-Tempo');
  }
  if (moveObj.captured) {
    rawScore += 12;
    reasons.push('Tempo-Schlag');
  }
  if (moveObj.piece === 'r' && ['d', 'e', 'f'].includes(moveObj.to[0])) {
    rawScore += 10;
    reasons.push('Turm auf offener Linie');
  }
  // Kurze, präzise Schlagkraft & Königsdruck
  const oppKingSq = findKingSquareOnBoard(chessAfter, myColor === 'w' ? 'b' : 'w');
  if (oppKingSq && kingZonePressure(chessAfter, myColor, oppKingSq) > kingZonePressure(chessBefore, myColor, oppKingSq)) {
    rawScore += 14;
    reasons.push('Sofortiger Königssturm');
  }

  const netScore = Math.round((rawScore - evalLossCp * 0.75) * 10) / 10;
  return { rawScore: Math.round(rawScore * 10) / 10, netScore, evalLossCp, reasons };
}

/**
 * Centerless (v8.0): Zentrums-Diktator — beherrscht d4/e4/d5/e5, Bauernketten & zentrale Harmonie.
 */
export function evaluateCenterlessCandidate(fen, cand, best) {
  const evalLossCp = getEvalLossCp(best, cand);
  const pv = Array.isArray(cand?.pv) && cand.pv.length > 0 ? cand.pv : (cand?.move ? [cand.move] : []);
  const spec = parseUciMove(pv[0]);
  if (!spec) return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };

  let chessBefore;
  let chessAfter;
  let moveObj;
  try {
    chessBefore = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(spec);
  } catch {
    return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };
  }
  if (!moveObj) return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };

  const myColor = moveObj.color;
  let rawScore = 0;
  const reasons = [];

  const ctrlGain = countCenterControl(chessAfter, myColor) - countCenterControl(chessBefore, myColor);
  if (ctrlGain > 0) {
    rawScore += Math.min(36, ctrlGain * 6);
    reasons.push('Zentrums-Kontrolle');
  }
  if (CORE_CENTER.has(moveObj.to)) {
    rawScore += moveObj.piece === 'p' ? 24 : 18;
    reasons.push(moveObj.piece === 'p' ? 'Zentrumsbauer!' : 'Zentrale Besetzung');
  } else if (EXT_CENTER.has(moveObj.to)) {
    rawScore += 8;
    reasons.push('Erweitertes Zentrum');
  }
  if (moveObj.piece === 'p' && hasPawnOnNeighborFiles(chessAfter, moveObj.to, myColor)) {
    rawScore += 14;
    reasons.push('Stabile Bauernkette');
  }
  if (moveObj.piece === 'r' && ['d', 'e'].includes(moveObj.to[0])) {
    rawScore += 12;
    reasons.push('Zentraler Turm');
  }
  const doubledGain = countDoubledPawns(chessAfter, myColor) - countDoubledPawns(chessBefore, myColor);
  if (doubledGain > 0) rawScore -= 12 * doubledGain;

  const netScore = Math.round((rawScore - evalLossCp * 0.8) * 10) / 10;
  return { rawScore: Math.round(rawScore * 10) / 10, netScore, evalLossCp, reasons };
}

/**
 * Queenless (v8.0): Damen-Jäger — aktiviert die Dame früh, jagt die gegnerische Dame & dominiert im Zentrum.
 */
export function evaluateQueenlessCandidate(fen, cand, best) {
  const evalLossCp = getEvalLossCp(best, cand);
  const pv = Array.isArray(cand?.pv) && cand.pv.length > 0 ? cand.pv : (cand?.move ? [cand.move] : []);
  const spec = parseUciMove(pv[0]);
  if (!spec) return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };

  let chessBefore;
  let chessAfter;
  let moveObj;
  try {
    chessBefore = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(spec);
  } catch {
    return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };
  }
  if (!moveObj) return { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };

  const myColor = moveObj.color;
  const oppColor = myColor === 'w' ? 'b' : 'w';
  let rawScore = 0;
  const reasons = [];

  if (moveObj.piece === 'q') {
    rawScore += 28;
    reasons.push('Damen-Action!');
    if (CORE_CENTER.has(moveObj.to) || EXT_CENTER.has(moveObj.to)) {
      rawScore += 14;
      reasons.push('Zentrale Dame');
    }
    if (chessAfter.isCheck()) {
      rawScore += 18;
      reasons.push('Damen-Schach!');
    }
    if (moveObj.captured) {
      rawScore += 14;
      reasons.push('Damen-Beute');
    }
  }
  const oppQueens = findPieceSquares(chessAfter, oppColor, 'q');
  if (oppQueens.length > 0 && typeof chessAfter.attackers === 'function') {
    if (oppQueens.some((qSq) => chessAfter.attackers(qSq, myColor).includes(moveObj.to))) {
      rawScore += 24;
      reasons.push('Damen-Jagd!');
    }
  }
  if (isQueenTradeMove(fen, pv)) {
    rawScore -= 30;
  }
  if (moveObj.promotion === 'q') {
    rawScore += 20;
    reasons.push('Neue Dame!');
  }

  const netScore = Math.round((rawScore - evalLossCp * 0.6) * 10) / 10;
  return { rawScore: Math.round(rawScore * 10) / 10, netScore, evalLossCp, reasons };
}

/**
 * Nemesis-Evaluator (#26): nutzt das persönliche Schwachstellen-Profil (0..100 Gewichte),
 * um gezielt die verwundbarsten Taktik-, Eröffnungs- und Phasen-Bereiche des Spielers zu attackieren.
 */
export function evaluateNemesisCandidate(fen, cand, best, weaknessProfile = null) {
  const prof = normalizeWeaknessProfile(weaknessProfile);
  const w = prof.weights;
  const empty = {
    rawScore: 0,
    netScore: 0,
    evalLossCp: getEvalLossCp(best, cand),
    reasons: [],
    targetedDimension: prof.topWeakness?.key || 'kingAttack'
  };
  if (!cand?.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const evalLossCp = getEvalLossCp(best, cand);
  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const oppKingSq = findKingSquareOnBoard(chessAfter, oppColor);
  const oppKingStart = findKingSquareOnBoard(chessStart, oppColor);
  const isCheckmate = chessAfter.isCheckmate();
  const isCheck = chessAfter.isCheck();
  const plannedSac = getPlannedSac(cand);

  // Gewichte 0..100 → Faktor 0..2.0
  const fKing = (w.kingAttack ?? 65) / 50;
  const fFork = (w.forks ?? 60) / 50;
  const fPin = (w.pins ?? 55) / 50;
  const fEnd = (w.endgame ?? 50) / 50;
  const fQueen = (w.queenPress ?? 55) / 50;
  const fChaos = (w.chaos ?? 60) / 50;

  let rawScore = 0;
  const dimHits = [];
  const addHit = (dim, pts, reason) => {
    if (pts <= 0) return;
    rawScore += pts;
    dimHits.push({ dim, pts, reason });
  };

  // 1. Königsangriff / Königssicherheit
  let kingScore = 0;
  const startOppDanger = kingZonePressure(chessStart, oppKingStart, myColor);
  const afterOppDanger = kingZonePressure(chessAfter, oppKingSq, myColor);
  if (isCheckmate) kingScore += 80;
  else if (isCheck) kingScore += 18;
  if (afterOppDanger > startOppDanger) {
    kingScore += Math.min(28, (afterOppDanger - startOppDanger) * 14);
  }
  if (cand.isBrilliantCandidate) kingScore += 24;
  else if (cand.sacrifice?.isSacrifice && !cand.sacrifice?._suppressedByFilter) kingScore += 16;
  else if (plannedSac) kingScore += 12;
  if (kingScore > 0) addHit('kingAttack', kingScore * fKing, 'Schwäche: Königssicherheit');

  // 2. Gabeln & Springer-Taktik
  let forkScore = 0;
  if (moveObj.piece === 'n') {
    forkScore += 10;
    const toRank = parseInt(moveObj.to[1], 10);
    if (CORE_CENTER.has(moveObj.to) || EXT_CENTER.has(moveObj.to)) forkScore += 8;
    if (myColor === 'w' ? toRank >= 5 : toRank <= 4) forkScore += 8;
    if (typeof chessAfter.attackers === 'function') {
      let attackedValuable = 0;
      for (const row of chessAfter.board()) {
        for (const sq of row) {
          if (!sq || sq.color !== oppColor) continue;
          if (!['k', 'q', 'r', 'b', 'n'].includes(sq.type)) continue;
          if (chessAfter.attackers(sq.square, myColor).includes(moveObj.to)) {
            attackedValuable += sq.type === 'k' || sq.type === 'q' ? 1.5 : 1;
          }
        }
      }
      if (attackedValuable >= 2) forkScore += 24;
      else if (attackedValuable >= 1) forkScore += 8;
    }
  }
  if (forkScore > 0) addHit('forks', forkScore * fFork, 'Schwäche: Gabeln & Springer');

  // 3. Fesselungen & Spieße
  let pinScore = 0;
  if (['b', 'r', 'q'].includes(moveObj.piece)) {
    const pinInfo = detectPinOrXrayOnKingOrQueen(chessAfter, moveObj.to, myColor);
    if (pinInfo?.isPin) pinScore += 28;
    else if (pinInfo?.isXray) pinScore += 18;
    if (isCheck && ['b', 'r'].includes(moveObj.piece)) pinScore += 8;
  }
  if (pinScore > 0) addHit('pins', pinScore * fPin, 'Schwäche: Fesselungen');

  // 4. Endspiel-Zermürbung
  let endScore = 0;
  const startQueens = countQueensOnBoard(chessStart);
  const queenTrade = isQueenTradeMove(fen, pv);
  if (startQueens.both && queenTrade) endScore += 28;
  const startPassed = countPassedPawns(chessStart, myColor);
  const afterPassed = countPassedPawns(chessAfter, myColor);
  if (afterPassed.total > startPassed.total) endScore += 18;
  else if (afterPassed.advanced > startPassed.advanced) endScore += 12;
  if (moveObj.captured && moveObj.captured !== 'p' && best.scoreType === 'cp' && (best.cp ?? best.score ?? 0) >= 20) {
    endScore += 10;
  }
  if (endScore > 0) addHit('endgame', endScore * fEnd, 'Schwäche: Endspiel-Zermürbung');

  // 5. Damen-Druck
  let queenScore = 0;
  if (moveObj.piece === 'q') {
    queenScore += 12;
    const toRank = parseInt(moveObj.to[1], 10);
    if (myColor === 'w' ? toRank >= 5 : toRank <= 4) queenScore += 10;
    if (isCheck) queenScore += 16;
    if (moveObj.captured) queenScore += 10;
    if (afterOppDanger > startOppDanger) queenScore += 10;
  }
  if (queenScore > 0) addHit('queenPress', queenScore * fQueen, 'Schwäche: Damen-Druck');

  // 6. Taktik-Chaos & maximale Spannung
  let chaosScore = 0;
  const tensionStart = countMutualTension(chessStart);
  const tensionAfter = countMutualTension(chessAfter);
  if (tensionAfter > tensionStart) chaosScore += Math.min(24, (tensionAfter - tensionStart) * 12);
  if (startQueens.both && !queenTrade) chaosScore += 6;
  if (cand.sacrifice?.isSacrifice) chaosScore += 10;
  if (chaosScore > 0) addHit('chaos', chaosScore * fChaos, 'Schwäche: Taktik-Chaos');

  dimHits.sort((a, b) => b.pts - a.pts);
  const reasons = [];
  for (const h of dimHits) {
    if (!reasons.includes(h.reason)) reasons.push(h.reason);
    if (reasons.length >= 3) break;
  }
  const targetedDimension = dimHits[0]?.dim || prof.topWeakness?.key || 'kingAttack';
  const netScore = Math.round((rawScore - evalLossCp * 0.65) * 10) / 10;

  return {
    rawScore: Math.round(rawScore * 10) / 10,
    netScore,
    evalLossCp,
    reasons,
    targetedDimension
  };
}

/**
 * Evaluator für Engine-Legenden & Versionen (Stockfish 15–19, Leela/Lc0, AlphaZero, Maia, Torch, Dragon, Obsidian, Berserk).
 * Dient als stilgetreues Profil, solange die jeweilige lokale UCI-Binary nicht installiert ist.
 */
export function evaluateEngineLegendCandidate(fen, cand, best, style = 'sf19') {
  const evalLossCp = getEvalLossCp(best, cand);
  const empty = { rawScore: 0, netScore: -evalLossCp, evalLossCp, reasons: [] };
  if (!cand?.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const spec = parseUciMove(cand.move);
  if (!spec) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(spec);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const oppKingStart = findKingSquareOnBoard(chessStart, oppColor);
  const oppKingAfter = findKingSquareOnBoard(chessAfter, oppColor);
  const myKingStart = findKingSquareOnBoard(chessStart, myColor);
  const myKingAfter = findKingSquareOnBoard(chessAfter, myColor);
  const oppDangerStart = kingZonePressure(chessStart, oppKingStart, myColor);
  const oppDangerAfter = kingZonePressure(chessAfter, oppKingAfter, myColor);
  const myDangerStart = kingZonePressure(chessStart, myKingStart, oppColor);
  const myDangerAfter = kingZonePressure(chessAfter, myKingAfter, oppColor);
  const tensionStart = countMutualTension(chessStart);
  const tensionAfter = countMutualTension(chessAfter);
  const passedStart = countPassedPawns(chessStart, myColor);
  const passedAfter = countPassedPawns(chessAfter, myColor);
  const isCastling = moveObj.san === 'O-O' || moveObj.san === 'O-O-O';
  const isCheck = chessAfter.isCheck();
  const isMate = chessAfter.isCheckmate();
  const isCenter = CORE_CENTER.has(moveObj.to);
  const isExtCenter = EXT_CENTER.has(moveObj.to);
  const file = moveObj.to[0];
  const fromRank = parseInt(moveObj.from[1], 10);
  const toRank = parseInt(moveObj.to[1], 10);
  const forward = myColor === 'w' ? toRank > fromRank : toRank < fromRank;
  const inOppHalf = myColor === 'w' ? toRank >= 5 : toRank <= 4;
  const queenTrade = isQueenTradeMove(fen, pv);
  const hasSac = Boolean(cand.isBrilliantCandidate || (cand.sacrifice?.isSacrifice && !cand.sacrifice?._suppressedByFilter));
  const pinInfo = ['b', 'r', 'q'].includes(moveObj.piece) ? detectPinOrXrayOnKingOrQueen(chessAfter, moveObj.to, myColor) : null;
  const isFlankPawn = moveObj.piece === 'p' && (file === 'a' || file === 'h' || file === 'g' || file === 'b');

  let rawScore = 0;
  let lossWeight = 1.0;
  const reasons = [];

  if (style === 'sf19') {
    if (cand === best) rawScore += 20;
    if (passedAfter.total > passedStart.total || isCenter) rawScore += 4;
    if (myDangerAfter <= myDangerStart) rawScore += 3;
    lossWeight = 2.0;
    reasons.push('SFNNv16 Präzision');
  } else if (style === 'sf18') {
    if (myDangerAfter <= myDangerStart) rawScore += 8;
    if (tensionAfter >= tensionStart) rawScore += 7;
    if (passedAfter.total > passedStart.total || passedAfter.advanced > passedStart.advanced) rawScore += 8;
    if (isCenter) rawScore += 6;
    lossWeight = 1.4;
    reasons.push('SF 18 Correction-Stil');
  } else if (style === 'sf17') {
    if (isCheck || isMate) rawScore += 14;
    if (isCenter) rawScore += 8;
    if (myDangerAfter <= myDangerStart) rawScore += 6;
    if (oppDangerAfter > oppDangerStart) rawScore += 10;
    lossWeight = 1.2;
    reasons.push('SF 17 Dual-NNUE');
  } else if (style === 'sf16') {
    if (inOppHalf && forward) rawScore += 9;
    if (moveObj.captured) rawScore += 8;
    if (tensionAfter > tensionStart) rawScore += 10;
    if (isCenter || isExtCenter) rawScore += 6;
    lossWeight = 1.0;
    reasons.push('SF 16 Initiative');
  } else if (style === 'sf15') {
    if (oppDangerAfter > oppDangerStart) rawScore += 14;
    if (isCheck) rawScore += 12;
    if (moveObj.piece === 'p' && moveObj.captured) rawScore += 8;
    if (pinInfo?.pinned) rawScore += 10;
    lossWeight = 0.85;
    reasons.push('SF 15 Hybrid-Angriff');
  } else if (style === 'leela') {
    if (inOppHalf && forward && moveObj.piece !== 'k') rawScore += 12;
    if (myDangerAfter < myDangerStart || isCastling) rawScore += 12;
    if (moveObj.piece === 'b' && !moveObj.captured) rawScore += 8;
    if (hasSac) { rawScore += 18; reasons.push('Positionsopfer'); }
    if (!queenTrade && findPieceSquares(chessStart, myColor, 'q').length > 0) rawScore += 6;
    if (passedAfter.total > passedStart.total) rawScore += 10;
    if (isCenter || isExtCenter) rawScore += 6;
    lossWeight = 0.7;
    reasons.unshift('Leela Raum & Aktivität');
  } else if (style === 'alphazero') {
    if (isFlankPawn && forward) { rawScore += 22; reasons.push('AlphaZero Flügelsturm'); }
    if (hasSac) { rawScore += 24; reasons.push('Dynamisches Opfer'); }
    if (inOppHalf && forward && moveObj.piece !== 'k') rawScore += 14;
    if (oppDangerAfter > oppDangerStart) rawScore += 14;
    if (tensionAfter > tensionStart) rawScore += 10;
    if (isCheck) rawScore += 8;
    lossWeight = 0.65;
    if (!reasons.length) reasons.push('Dynamische Dominanz');
  } else if (style === 'maia') {
    if (isCastling) { rawScore += 26; reasons.push('Natürliche Rochade'); }
    if (['n', 'b'].includes(moveObj.piece) && (myColor === 'w' ? fromRank === 1 : fromRank === 8)) {
      rawScore += 20;
      reasons.push('Natürliche Entwicklung');
    }
    if (moveObj.captured) rawScore += 16;
    if (isCheck) rawScore += 14;
    if (isCenter) rawScore += 14;
    if (!forward && moveObj.piece !== 'k' && !moveObj.captured && !isCastling) rawScore -= 12;
    lossWeight = 0.55;
    if (!reasons.length) reasons.push('Maia Menschen-Zug');
  } else if (style === 'torch') {
    if (isMate) rawScore += 60;
    else if (isCheck) rawScore += 16;
    if (oppDangerAfter > oppDangerStart) rawScore += 18;
    if (hasSac) rawScore += 16;
    if (tensionAfter > tensionStart) rawScore += 12;
    if (inOppHalf && forward) rawScore += 8;
    lossWeight = 0.85;
    reasons.push('Torch Angriffs-Taktik');
  } else if (style === 'dragon') {
    if (myDangerAfter <= myDangerStart) rawScore += 12;
    if (isCastling) rawScore += 10;
    if (passedAfter.total > passedStart.total || passedAfter.advanced > passedStart.advanced) rawScore += 16;
    if (queenTrade && (best.scoreType === 'cp' && (best.cp ?? best.score ?? 0) >= 20)) rawScore += 12;
    if (isCenter) rawScore += 10;
    lossWeight = 0.8;
    reasons.push('Dragon Positionsdruck');
  } else if (style === 'obsidian') {
    if (moveObj.piece === 'b' || moveObj.piece === 'n') rawScore += 9;
    if (oppDangerAfter > oppDangerStart) rawScore += 12;
    if (pinInfo?.pinned) rawScore += 12;
    if (inOppHalf && forward) rawScore += 8;
    if (isCenter || isExtCenter) rawScore += 8;
    lossWeight = 0.85;
    reasons.push('Obsidian Lc0-NNUE');
  } else if (style === 'berserk') {
    if (isCheck) rawScore += 14;
    if (oppDangerAfter > oppDangerStart) rawScore += 16;
    if (moveObj.piece === 'r' || moveObj.piece === 'q') rawScore += 8;
    if (forward && inOppHalf) rawScore += 10;
    if (moveObj.captured) rawScore += 10;
    lossWeight = 0.75;
    reasons.push('Berserk Tempo-Angriff');
  }

  const netScore = Math.round((rawScore - evalLossCp * lossWeight) * 10) / 10;
  return { rawScore: Math.round(rawScore * 10) / 10, netScore, evalLossCp, reasons: reasons.slice(0, 3) };
}

