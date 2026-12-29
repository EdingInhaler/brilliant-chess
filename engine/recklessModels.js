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
