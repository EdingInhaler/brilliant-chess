import { Chess } from 'chess.js';
import {
  PIECE_VALUES,
  compareCandidates,
  cpToWinProb,
  findKingSquareOnBoard,
  manhattanDist,
  parseUciMove,
  pvToSan
} from './utils.js';
import { detectTacticMotif, evaluateSacrifice } from './sacrifice.js';

const ZONE_WEIGHTS = { q: 2.2, r: 1.5, b: 1.3, n: 1.3, p: 0.7, k: 0 };

export function kingZonePressure(chess, enemyKingSq, attackerColor) {
  if (!enemyKingSq) return 0;
  const kf = enemyKingSq.charCodeAt(0);
  const kr = parseInt(enemyKingSq[1], 10);
  let total = 0;
  for (let df = -1; df <= 1; df++) {
    for (let dr = -1; dr <= 1; dr++) {
      const f = kf + df;
      const r = kr + dr;
      if (f < 97 || f > 104 || r < 1 || r > 8) continue;
      const sq = `${String.fromCharCode(f)}${r}`;
      const attackers = typeof chess.attackers === 'function'
        ? chess.attackers(sq, attackerColor)
        : [];
      for (const attSq of attackers) {
        const piece = chess.get(attSq);
        if (piece) total += ZONE_WEIGHTS[piece.type] || 0;
      }
    }
  }
  return total;
}

export function isQueenTradeMove(fen, pvMoves) {
  if (!Array.isArray(pvMoves) || pvMoves.length === 0) return false;
  const parsedFirst = parseUciMove(pvMoves[0]);
  if (!parsedFirst) return false;
  let chess;
  try {
    chess = new Chess(fen);
    const m1 = chess.move(parsedFirst);
    if (!m1) return false;
    if (m1.piece === 'q' && m1.captured === 'q') return true;
    if (pvMoves.length >= 2) {
      const parsedSecond = parseUciMove(pvMoves[1]);
      if (parsedSecond) {
        const m2 = chess.move(parsedSecond);
        if (m2) {
          if (m1.piece === 'q' && m2.to === m1.to && m2.captured === 'q') return true;
          if (m1.captured === 'q' && m2.captured === 'q') return true;
        }
      }
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Sucht in den nächsten 1–10 eigenen Zügen der PV nach einem echten kommenden Opfer.
 */
export function findPlannedSacrificeInPv(fen, pvMoves, options = {}) {
  if (!Array.isArray(pvMoves) || pvMoves.length < 3) return null;
  const horizonMoves = Math.max(1, Math.min(15, Number(options.maxMoves) || 3));
  let chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }

  const maxReplay = Math.min(pvMoves.length, horizonMoves * 2);
  const replayedSan = [];
  for (let i = 0; i < maxReplay; i++) {
    const parsed = parseUciMove(pvMoves[i]);
    if (!parsed) break;
    let moved;
    try {
      moved = chess.move(parsed);
    } catch {
      break;
    }
    if (!moved) break;
    replayedSan.push(moved.san);

    const k = i + 1;
    if (k >= 2 && k % 2 === 0 && k < pvMoves.length) {
      const tail = pvMoves.slice(k);
      const sac = evaluateSacrifice(chess.fen(), tail);
      if (sac.isSacrifice) {
        let nextSan = tail[0];
        try {
          const tmp = new Chess(chess.fen());
          const pNext = parseUciMove(tail[0]);
          const mNext = pNext ? tmp.move(pNext) : null;
          if (mNext) nextSan = mNext.san;
        } catch {
          // keep UCI fallback
        }
        return {
          inMoves: k / 2,
          plyOffset: k,
          move: tail[0],
          san: nextSan,
          motif: detectTacticMotif(chess.fen(), tail, sac),
          reason: sac.reason,
          netMaterialRisk: sac.netMaterialRisk,
          lineUci: pvMoves.slice(0, k + 1),
          lineSan: [...replayedSan, nextSan]
        };
      }
    }
    if (chess.isGameOver()) break;
  }
  return null;
}

/**
 * Bewertet einen Kandidatenzug über bis zu 10 Vollzüge (20 Halbzüge) für den Null-Verlust-Planer.
 */
export function evaluateLongHorizonPlan(fen, cand, bestCand, options = {}) {
  const maxMoves = Math.max(1, Math.min(12, Number(options.maxMoves) || 10));
  const maxLossCp = Number.isFinite(options.maxLossCp) ? Math.max(0, Number(options.maxLossCp)) : 10;
  const baselineOwnDanger = Number.isFinite(options.baselineOwnDanger) ? options.baselineOwnDanger : null;
  const pv = Array.isArray(cand?.pv) && cand.pv.length > 0 ? cand.pv : (cand?.move ? [cand.move] : []);

  const fallback = {
    horizonMoves: 1,
    horizonPlies: 0,
    evalLossCp: 0,
    winDropPct: 0,
    zeroLossGuaranteed: true,
    kingSafe: true,
    ownDangerIncrease: 0,
    queensKept: false,
    attackGain: 0,
    plannedSacrifice: null,
    phase: 'strategic_buildup',
    roadmapUci: pv.slice(0, 1),
    roadmapSan: cand?.pvSan?.length ? cand.pvSan.slice(0, 1) : (cand?.san ? [cand.san] : []),
    goals: [],
    rawScore: 0,
    netScore: 0
  };
  if (pv.length === 0) return fallback;

  let chessStart;
  let chess;
  try {
    chessStart = new Chess(fen);
    chess = new Chess(fen);
  } catch {
    return fallback;
  }

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const startEnemyKingSq = findKingSquareOnBoard(chessStart, oppColor);
  const startMyKingSq = findKingSquareOnBoard(chessStart, myColor);
  const startAttack = kingZonePressure(chessStart, startEnemyKingSq, myColor);
  const startOwnDanger = kingZonePressure(chessStart, startMyKingSq, oppColor);

  let startMyQueen = false;
  let startOppQueen = false;
  for (const row of chessStart.board()) {
    for (const sq of row) {
      if (!sq || sq.type !== 'q') continue;
      if (sq.color === myColor) startMyQueen = true;
      else startOppQueen = true;
    }
  }

  const plannedSacrifice = cand?.lookaheadSacrifice || findPlannedSacrificeInPv(fen, pv, { maxMoves });
  const maxPlies = Math.min(pv.length, maxMoves * 2);
  const replayedSan = [];
  let replayedPlies = 0;
  let peakAttack = startAttack;
  let endAttack = startAttack;
  let peakOwnDanger = startOwnDanger;
  let ownChecks = 0;
  let oppositeCastled = false;
  let horizonSnap = null;

  for (let i = 0; i < maxPlies; i++) {
    const parsed = parseUciMove(pv[i]);
    if (!parsed) break;
    let moved;
    try {
      moved = chess.move(parsed);
    } catch {
      break;
    }
    if (!moved) break;
    replayedSan.push(moved.san);
    replayedPlies = i + 1;

    if (i % 2 === 0 && chess.isCheck()) {
      ownChecks += 1;
    }

    const curOppKingSq = findKingSquareOnBoard(chess, oppColor);
    const curMyKingSq = findKingSquareOnBoard(chess, myColor);

    if (
      i % 2 === 0 &&
      moved.flags &&
      (moved.flags.includes('k') || moved.flags.includes('q')) &&
      curMyKingSq &&
      curOppKingSq
    ) {
      const myF = curMyKingSq.charCodeAt(0) - 97;
      const oppF = curOppKingSq.charCodeAt(0) - 97;
      if ((myF >= 5 && oppF <= 2) || (myF <= 2 && oppF >= 5)) {
        oppositeCastled = true;
      }
    }

    const isCheckpoint = (i + 1) % 2 === 0 || i === maxPlies - 1;
    if (isCheckpoint) {
      const att = kingZonePressure(chess, curOppKingSq, myColor);
      const ownD = kingZonePressure(chess, curMyKingSq, oppColor);
      if (att > peakAttack) peakAttack = att;
      endAttack = att;
      if (ownD > peakOwnDanger) peakOwnDanger = ownD;
      if (curMyKingSq && curOppKingSq) {
        const myF = curMyKingSq.charCodeAt(0) - 97;
        const oppF = curOppKingSq.charCodeAt(0) - 97;
        if ((myF >= 5 && oppF <= 2) || (myF <= 2 && oppF >= 5)) {
          oppositeCastled = true;
        }
      }
    }

    if (plannedSacrifice && replayedPlies === plannedSacrifice.plyOffset) {
      horizonSnap = { board: chess.board(), oppKingSq: curOppKingSq };
    }
    if (chess.isGameOver()) break;
  }

  const finalOppKingSq = horizonSnap ? horizonSnap.oppKingSq : findKingSquareOnBoard(chess, oppColor);
  const finalBoard = horizonSnap ? horizonSnap.board : chess.board();
  const queenTrade = isQueenTradeMove(fen, pv);

  let myQueenAlive = false;
  let oppQueenAlive = false;
  let piecesLeft = 0;
  let deepInvasion = false;
  const oppFileIdx = finalOppKingSq ? finalOppKingSq.charCodeAt(0) - 97 : -1;
  const fileHasMyPawn = new Array(8).fill(false);
  const fileHasMyMajor = new Array(8).fill(false);

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = finalBoard[r][f];
      if (!sq) continue;
      if (sq.type === 'q') {
        if (sq.color === myColor) myQueenAlive = true;
        else oppQueenAlive = true;
      }
      if (sq.type !== 'p' && sq.type !== 'k') {
        piecesLeft += 1;
      }
      if (sq.color === myColor) {
        if (sq.type === 'p') {
          fileHasMyPawn[f] = true;
        } else if (sq.type === 'r' || sq.type === 'q') {
          fileHasMyMajor[f] = true;
        }
        if (
          !deepInvasion &&
          sq.type !== 'p' &&
          sq.type !== 'k' &&
          finalOppKingSq
        ) {
          const rankNum = parseInt(sq.square[1], 10);
          const inEnemyHalf = myColor === 'w' ? rankNum >= 5 : rankNum <= 4;
          if (inEnemyHalf && manhattanDist(sq.square, finalOppKingSq) <= 3) {
            deepInvasion = true;
          }
        }
      }
    }
  }

  let openKingFile = false;
  if (oppFileIdx >= 0) {
    for (let f = Math.max(0, oppFileIdx - 1); f <= Math.min(7, oppFileIdx + 1); f++) {
      if (!fileHasMyPawn[f] && fileHasMyMajor[f]) {
        openKingFile = true;
        break;
      }
    }
  }

  const queensKept = (startMyQueen && startOppQueen)
    ? (myQueenAlive && oppQueenAlive)
    : (startMyQueen ? myQueenAlive : false);

  const goals = [];
  let rawScore = 0;

  if (plannedSacrifice) {
    rawScore += Math.max(55, 190 - plannedSacrifice.inMoves * 13) +
      (plannedSacrifice.verifiedByLookahead ? 18 : 0);
    const zLabel = plannedSacrifice.inMoves === 1 ? 'Zug' : 'Zügen';
    goals.push(`Opfer ${plannedSacrifice.san}!! in ${plannedSacrifice.inMoves} ${zLabel}`);
  }

  if (startMyQueen && startOppQueen && !queenTrade && queensKept && replayedPlies >= 4) {
    rawScore += 26;
    goals.push('Damen bleiben für Angriffe');
  } else if (queenTrade && !plannedSacrifice) {
    rawScore -= 42;
  }

  if (!plannedSacrifice) {
    if (piecesLeft >= 10) {
      rawScore += 14;
      goals.push('Hohe Figurenspannung');
    } else if (piecesLeft < 6) {
      rawScore -= 24;
    }
  }

  const attackGain = Math.max(peakAttack - startAttack, (endAttack - startAttack) * 1.15);
  if (attackGain >= 1.5) {
    rawScore += Math.min(48, Math.round(attackGain * 11));
    goals.push(`Königsangriff +${attackGain.toFixed(1)}`);
  }

  if (oppositeCastled) {
    rawScore += 24;
    goals.push('Entgegengesetzte Flügel');
  }
  if (openKingFile) {
    rawScore += 16;
    goals.push('Offene Linie zum König');
  }
  if (deepInvasion) {
    rawScore += 14;
    goals.push('Figuren in Königszone');
  }
  if (ownChecks > 0) {
    rawScore += Math.min(12, ownChecks * 4);
    goals.push('Taktischer Druck');
  }

  const ownDangerIncrease = Math.max(0, peakOwnDanger - startOwnDanger);
  const kingSafe = baselineOwnDanger === null
    ? true
    : ownDangerIncrease <= baselineOwnDanger + 2.2;
  if (!kingSafe) {
    rawScore -= 35;
  }

  const evalLossCp = bestCand?.scoreType === 'cp' && cand?.scoreType === 'cp'
    ? Math.max(0, (bestCand.cp ?? bestCand.score ?? 0) - (cand.cp ?? cand.score ?? 0))
    : 0;
  const winDropPct = Math.max(0, candidateMoverWinProb(bestCand) - candidateMoverWinProb(cand));
  const netScore = Math.round((rawScore - evalLossCp * 1.6 - winDropPct * 12) * 10) / 10;
  const roadmapEnd = plannedSacrifice ? Math.min(pv.length, plannedSacrifice.plyOffset + 1) : replayedPlies;
  const sanSource = cand?.pvSan && cand.pvSan.length >= replayedPlies ? cand.pvSan : replayedSan;
  const useLookaheadRoadmap = Boolean(
    plannedSacrifice?.verifiedByLookahead &&
    Array.isArray(plannedSacrifice.lineUci) &&
    plannedSacrifice.lineUci.length > pv.length
  );
  const roadmapUci = useLookaheadRoadmap
    ? plannedSacrifice.lineUci.slice(0, plannedSacrifice.plyOffset + 1)
    : pv.slice(0, roadmapEnd);
  const roadmapSan = useLookaheadRoadmap && Array.isArray(plannedSacrifice.lineSan)
    ? plannedSacrifice.lineSan.slice(0, plannedSacrifice.plyOffset + 1)
    : sanSource.slice(0, roadmapEnd);
  const effectivePlies = useLookaheadRoadmap ? Math.max(replayedPlies, roadmapUci.length) : replayedPlies;

  return {
    horizonMoves: Math.max(1, Math.ceil(effectivePlies / 2)),
    horizonPlies: effectivePlies,
    evalLossCp,
    winDropPct: Math.round(winDropPct * 10) / 10,
    zeroLossGuaranteed: evalLossCp <= maxLossCp && winDropPct <= 1.0,
    kingSafe,
    ownDangerIncrease: Math.round(ownDangerIncrease * 10) / 10,
    queensKept: Boolean(queensKept && !queenTrade),
    attackGain: Math.round(attackGain * 10) / 10,
    plannedSacrifice,
    phase: plannedSacrifice ? 'sacrifice_planned' : 'strategic_buildup',
    roadmapUci,
    roadmapSan,
    goals: goals.slice(0, 4),
    rawScore,
    netScore
  };
}

export function formsBatteryTowardKing(chessAfter, moveObj, myColor, enemyKingSq) {
  if (!enemyKingSq || !['q', 'b', 'r'].includes(moveObj.piece)) return false;
  const kf = enemyKingSq.charCodeAt(0) - 97;
  const kr = parseInt(enemyKingSq[1], 10) - 1;
  const mx = moveObj.to.charCodeAt(0) - 97;
  const my = parseInt(moveObj.to[1], 10) - 1;

  for (const row of chessAfter.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== myColor || sq.square === moveObj.to) continue;
      if (!['q', 'b', 'r'].includes(sq.type)) continue;

      const ox = sq.square.charCodeAt(0) - 97;
      const oy = parseInt(sq.square[1], 10) - 1;
      const dx = mx - ox;
      const dy = my - oy;
      if (dx === 0 && dy === 0) continue;

      const isOrtho = dx === 0 || dy === 0;
      const isDiag = Math.abs(dx) === Math.abs(dy);
      if (!isOrtho && !isDiag) continue;
      if (isOrtho && (moveObj.piece === 'b' || sq.type === 'b')) continue;
      if (isDiag && (moveObj.piece === 'r' || sq.type === 'r')) continue;

      const stepX = Math.sign(dx);
      const stepY = Math.sign(dy);
      let cx = ox + stepX;
      let cy = oy + stepY;
      let clearBetween = true;
      while (cx !== mx || cy !== my) {
        if (chessAfter.get(`${String.fromCharCode(97 + cx)}${cy + 1}`)) {
          clearBetween = false;
          break;
        }
        cx += stepX;
        cy += stepY;
      }
      if (!clearBetween) continue;

      // Prüfe in beide Richtungen entlang der Batterie-Linie, ob die 3×3-Königszone getroffen wird
      for (const dir of [1, -1]) {
        const sx = stepX * dir;
        const sy = stepY * dir;
        const startX = dir === 1 ? mx : ox;
        const startY = dir === 1 ? my : oy;
        let rx = startX + sx;
        let ry = startY + sy;
        while (rx >= 0 && rx <= 7 && ry >= 0 && ry <= 7) {
          if (Math.abs(rx - kf) <= 1 && Math.abs(ry - kr) <= 1) {
            return true;
          }
          rx += sx;
          ry += sy;
        }
      }
    }
  }
  return false;
}

/**
 * Bewertet, wie stark ein Kandidatenzug die Stellung für zukünftige echte Brilliants vorbereitet.
 */
export function evaluateBrilliantSetup(fen, cand, bestCand) {
  const empty = { plannedSacrifice: null, rawScore: 0, netScore: 0, reasons: [], isQueenTrade: false };
  if (!cand || !cand.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessBefore;
  let chessAfter;
  let moveObj;
  try {
    chessBefore = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessBefore.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const enemyKingSq = findKingSquareOnBoard(chessBefore, oppColor);
  const reasons = [];
  let rawScore = 0;

  const plannedSacrifice = cand.lookaheadSacrifice || findPlannedSacrificeInPv(fen, pv, { maxMoves: 6 });
  if (plannedSacrifice) {
    const bonus = plannedSacrifice.inMoves === 1
      ? 130 + (plannedSacrifice.verifiedByLookahead ? 20 : 0)
      : plannedSacrifice.inMoves === 2
        ? 85
        : plannedSacrifice.inMoves === 3
          ? 58
          : plannedSacrifice.inMoves === 4
            ? 42
            : 30;
    rawScore += bonus;
    const zLabel = plannedSacrifice.inMoves === 1 ? 'Zug' : 'Zügen';
    reasons.push(`Bereitet Opfer ${plannedSacrifice.san}!! in ${plannedSacrifice.inMoves} ${zLabel} vor`);
  }

  let oppReply = null;
  if (pv.length >= 2) {
    const parsedReply = parseUciMove(pv[1]);
    if (parsedReply) {
      try {
        const replyClone = new Chess(chessAfter.fen());
        oppReply = replyClone.move(parsedReply);
      } catch {
        oppReply = null;
      }
    }
  }

  const queenTrade = isQueenTradeMove(fen, pv);
  if (queenTrade) {
    rawScore -= 45;
  } else if (
    moveObj.captured &&
    ['n', 'b', 'r'].includes(moveObj.captured) &&
    PIECE_VALUES[moveObj.captured] === PIECE_VALUES[moveObj.piece] &&
    oppReply?.to === moveObj.to &&
    !chessAfter.isCheck()
  ) {
    rawScore -= 14;
  }

  const pressureBefore = kingZonePressure(chessBefore, enemyKingSq, myColor);
  const pressureAfter = kingZonePressure(chessAfter, enemyKingSq, myColor);
  const pressureDelta = pressureAfter - pressureBefore;
  if (pressureDelta > 0) {
    rawScore += Math.min(36, Math.round(pressureDelta * 10));
    reasons.push('Erhöht Königsangriff');
  }

  const rankTo = parseInt(moveObj.to[1], 10);
  const inEnemyTerritory = myColor === 'w' ? rankTo >= 5 : rankTo <= 4;
  const hasAttackersFn = typeof chessAfter.attackers === 'function';

  if (['q', 'r', 'b', 'n'].includes(moveObj.piece) && enemyKingSq) {
    const dBefore = manhattanDist(moveObj.from, enemyKingSq);
    const dAfter = manhattanDist(moveObj.to, enemyKingSq);
    if (dAfter < dBefore && inEnemyTerritory) {
      rawScore += dAfter <= 3 ? 14 : 10;
      reasons.push('Figuren in Angriffsstellung');
    }
  }

  // Angriffsbatterie (z. B. Dame + Läufer / Turm + Dame) auf den gegnerischen König
  if (formsBatteryTowardKing(chessAfter, moveObj, myColor, enemyKingSq)) {
    rawScore += 14;
    reasons.push('Angriffsbatterie auf König');
  }

  // Springer-Vorposten am gegnerischen König
  if (
    moveObj.piece === 'n' &&
    enemyKingSq &&
    inEnemyTerritory &&
    manhattanDist(moveObj.to, enemyKingSq) <= 3 &&
    (!hasAttackersFn ||
      chessAfter.attackers(moveObj.to, oppColor).length === 0 ||
      chessAfter.attackers(moveObj.to, myColor).length > 0)
  ) {
    rawScore += 10;
    reasons.push('Springer-Vorposten am König');
  }

  // Turm-Angriffslinie / Turmschwenk
  if (moveObj.piece === 'r' && enemyKingSq) {
    const fileIdx = moveObj.to.charCodeAt(0) - 97;
    const enemyFileIdx = enemyKingSq.charCodeAt(0) - 97;
    const fileDist = Math.abs(fileIdx - enemyFileIdx);
    let hasOwnPawnOnFile = false;
    for (const row of chessAfter.board()) {
      const sq = row[fileIdx];
      if (sq && sq.color === myColor && sq.type === 'p') {
        hasOwnPawnOnFile = true;
        break;
      }
    }
    const isRookLift = rankTo === 3 || rankTo === 6;
    if ((fileDist <= 1 && !hasOwnPawnOnFile) || isRookLift) {
      rawScore += 12;
      reasons.push('Turm-Angriffslinie');
    }
  }

  if (moveObj.flags && (moveObj.flags.includes('k') || moveObj.flags.includes('q')) && enemyKingSq) {
    const myFile = moveObj.to.charCodeAt(0) - 97;
    const oppFile = enemyKingSq.charCodeAt(0) - 97;
    const oppositeWing = (myFile >= 5 && oppFile <= 3) || (myFile <= 3 && oppFile >= 5);
    if (oppositeWing) {
      rawScore += 20;
      reasons.push('Entgegengesetzte Rochade (Angriff)');
    } else {
      rawScore += 8;
    }
  }

  const fullMoveNumber = parseInt(String(fen).trim().split(/\s+/)[5], 10) || 1;
  const myKingSq = findKingSquareOnBoard(chessBefore, myColor);
  if (moveObj.piece === 'p' && enemyKingSq && myKingSq && fullMoveNumber > 8) {
    const enemyFileIdx = enemyKingSq.charCodeAt(0) - 97;
    const myFileIdx = myKingSq.charCodeAt(0) - 97;
    const enemyOnWing = enemyFileIdx <= 2 || enemyFileIdx >= 5;
    const sameWing = (enemyFileIdx <= 2 && myFileIdx <= 2) || (enemyFileIdx >= 5 && myFileIdx >= 5);
    const fileDist = Math.abs(moveObj.to.charCodeAt(0) - enemyKingSq.charCodeAt(0));
    const advancedRank = myColor === 'w' ? (rankTo >= 4 && rankTo <= 6) : (rankTo <= 5 && rankTo >= 3);
    if (enemyOnWing && !sameWing && fileDist <= 1 && advancedRank) {
      rawScore += 12;
      reasons.push('Öffnet Linien gegen den König');
    }
  }

  if (chessAfter.isCheck()) {
    rawScore += 10;
    reasons.push('Scharfes Schachgebot');
  }

  if (moveObj.piece !== 'k' && !moveObj.captured && hasAttackersFn) {
    let createsTension = false;
    for (const row of chessAfter.board()) {
      for (const sq of row) {
        if (!sq || sq.color !== oppColor) continue;
        if ((PIECE_VALUES[sq.type] || 0) < 3) continue;
        if (chessAfter.attackers(sq.square, myColor).includes(moveObj.to)) {
          createsTension = true;
          break;
        }
      }
      if (createsTension) break;
    }
    if (createsTension) {
      rawScore += 8;
      reasons.push('Erzeugt taktische Spannung');
    }
  }

  const evalLoss = bestCand && bestCand.scoreType === 'cp' && cand.scoreType === 'cp'
    ? Math.max(0, (bestCand.cp ?? bestCand.score ?? 0) - (cand.cp ?? cand.score ?? 0))
    : 0;
  const netScore = Math.round((rawScore - evalLoss * 0.45) * 10) / 10;

  return {
    plannedSacrifice,
    rawScore,
    netScore,
    reasons,
    isQueenTrade: queenTrade
  };
}

export function candidateMoverWinProb(cand) {
  if (cand?.wdl && Number.isFinite(cand.wdl.win) && Number.isFinite(cand.wdl.draw)) {
    return Math.max(0, Math.min(100, (cand.wdl.win + 0.5 * cand.wdl.draw) / 10));
  }
  const cp = cand?.cp ?? cand?.score ?? 0;
  return cpToWinProb(cp, cand?.mateIn ?? null);
}

/**
 * Wählt aus sortierten/unsortierten MultiPV-Kandidaten den besten, einen echten brillanten Zug
 * oder (bei aktiver Brillant-Jagd) einen Brillant-Aufbauzug in Richtung zukünftiger Opfer.
 * Verhindert, dass ein schnelleres Matt zugunsten eines langsameren Opfer-Matts verschenkt wird.
 */
export function selectBrilliantOrBest(fen, rawCandidates, options = {}) {
  const {
    brilliantHunt = true,
    brilliantToleranceCp = 35,
    minEvalCp = -60,
    maxBestEvalCp = 450,
    maxMateDelay = 0,
    isProgress = false,
    skipSetup = false,
    architectMode = false,
    architectMaxLossCp = 10
  } = options;

  const clampedArchLoss = Math.max(0, Math.min(30, Number(architectMaxLossCp) || 0));
  const effectiveTolerance = architectMode
    ? Math.min(brilliantToleranceCp, Math.max(clampedArchLoss, 15))
    : (brilliantHunt ? brilliantToleranceCp : Math.min(brilliantToleranceCp, 25));
  const effectiveMinEval = brilliantHunt || architectMode ? minEvalCp : Math.max(minEvalCp, -40);
  const effectiveMaxBest = brilliantHunt || architectMode ? maxBestEvalCp : Math.min(maxBestEvalCp, 400);

  if (!Array.isArray(rawCandidates) || rawCandidates.length === 0) return null;

  const turnSign = new Chess(fen).turn() === 'w' ? 1 : -1;

  const deduped = new Map();
  for (const cand of rawCandidates) {
    if (!cand || !cand.move) continue;
    const prev = deduped.get(cand.move);
    if (!prev || cand.score > prev.score) {
      deduped.set(cand.move, cand);
    }
  }

  const sortedRaw = [...deduped.values()].sort(compareCandidates);
  if (sortedRaw.length === 0) return null;

  const bestRaw = sortedRaw[0];
  const secondRaw = sortedRaw[1] || null;
  const bestWinProb = candidateMoverWinProb(bestRaw);

  let alreadyCrushingQuietly = false;
  if (bestRaw.scoreType === 'cp' && (bestRaw.cp ?? bestRaw.score ?? 0) > effectiveMaxBest) {
    let bestNonSacCp = null;
    for (const rc of sortedRaw) {
      const rcPv = Array.isArray(rc.pv) && rc.pv.length > 0 ? rc.pv : [rc.move];
      const rcMate = rc.scoreType === 'mate' && rc.mateIn > 0;
      const rcSac = evaluateSacrifice(fen, rcPv, { isForcedMate: rcMate });
      if (!rcSac.isSacrifice) {
        const val = rc.scoreType === 'mate' && rc.mateIn > 0
          ? effectiveMaxBest + 1000
          : (rc.cp ?? rc.score ?? 0);
        if (bestNonSacCp === null || val > bestNonSacCp) bestNonSacCp = val;
      }
    }
    alreadyCrushingQuietly = sortedRaw.length === 1 || (bestNonSacCp !== null && bestNonSacCp > effectiveMaxBest);
  }

  const candidates = sortedRaw.map((c) => {
    const pv = Array.isArray(c.pv) && c.pv.length > 0 ? c.pv : [c.move];
    const pvSan = pvToSan(fen, pv);
    const san = pvSan[0] || c.move;
    const parsedMove = parseUciMove(c.move);
    const scoreType = c.scoreType || (c.mateIn !== null && c.mateIn !== undefined ? 'mate' : 'cp');
    const cp = scoreType === 'cp' ? (c.cp ?? c.score ?? 0) : null;
    const mateIn = scoreType === 'mate' ? c.mateIn : null;

    const scoreWhite = cp !== null ? cp * turnSign : null;
    const mateWhite = mateIn !== null ? mateIn * turnSign : null;
    const wdlWhite = c.wdl
      ? (turnSign === 1
          ? { win: c.wdl.win, draw: c.wdl.draw, loss: c.wdl.loss }
          : { win: c.wdl.loss, draw: c.wdl.draw, loss: c.wdl.win })
      : null;

    let closeEnough = false;
    if (bestRaw.scoreType === 'mate' && bestRaw.mateIn > 0) {
      closeEnough = scoreType === 'mate' && mateIn > 0 && mateIn <= bestRaw.mateIn + maxMateDelay;
    } else if (bestRaw.scoreType === 'mate' && bestRaw.mateIn < 0) {
      closeEnough = false;
    } else if (bestRaw.scoreType === 'cp') {
      const bestCp = bestRaw.cp ?? bestRaw.score ?? 0;
      const notAlreadyCrushing = !alreadyCrushingQuietly;
      const isOnlyMoveSave = Boolean(
        c === bestRaw &&
        secondRaw &&
        bestRaw.scoreType === 'cp' &&
        secondRaw.scoreType === 'cp' &&
        (bestCp - (secondRaw.cp ?? secondRaw.score ?? 0)) >= 150
      );
      const evalFloor = isOnlyMoveSave ? Math.min(effectiveMinEval, -95) : effectiveMinEval;
      if (scoreType === 'cp') {
        const winDrop = Math.max(0, bestWinProb - candidateMoverWinProb(c));
        const maxWinDrop = architectMode ? 1.2 : Math.max(3.5, effectiveTolerance * 0.08);
        closeEnough = notAlreadyCrushing &&
          (bestCp - cp) <= effectiveTolerance &&
          cp >= evalFloor &&
          winDrop <= maxWinDrop;
      } else if (scoreType === 'mate' && mateIn > 0) {
        closeEnough = true;
      }
    }

    const isForcedMate = scoreType === 'mate' && mateIn > 0;
    const sacrifice = closeEnough
      ? evaluateSacrifice(fen, pv, { isForcedMate })
      : isProgress
        ? {
            isSacrifice: false,
            accepted: false,
            sacrificedPiece: null,
            sacrificedSquare: null,
            netMaterialRisk: 0,
            reason: null,
            _suppressedByFilter: true
          }
        : {
            ...evaluateSacrifice(fen, pv, { isForcedMate }),
            _suppressedByFilter: true
          };

    const isBrilliantCandidate = closeEnough && sacrifice.isSacrifice;

    const candOut = {
      pvIdx: c.pvIdx || 1,
      depth: c.depth || 0,
      move: c.move,
      san,
      from: parsedMove ? parsedMove.from : c.move.slice(0, 2),
      to: parsedMove ? parsedMove.to : c.move.slice(2, 4),
      promotion: parsedMove?.promotion || null,
      score: c.score,
      scoreType,
      cp,
      mateIn,
      scoreWhite,
      mateWhite,
      pv,
      pvSan,
      fromSacrificeProbe: Boolean(c.fromSacrificeProbe),
      lookaheadSacrifice: c.lookaheadSacrifice || null,
      sacrifice: {
        isSacrifice: sacrifice.isSacrifice,
        accepted: sacrifice.accepted,
        sacrificedPiece: sacrifice.sacrificedPiece,
        sacrificedSquare: sacrifice.sacrificedSquare,
        netMaterialRisk: sacrifice.netMaterialRisk,
        reason: sacrifice.reason,
        motif: (!isProgress || closeEnough) ? detectTacticMotif(fen, pv, sacrifice) : null
      },
      isBrilliantCandidate,
      setup: null,
      architect: null
    };
    if (c.wdl) {
      candOut.wdl = c.wdl;
      candOut.wdlWhite = wdlWhite;
    }
    return candOut;
  });

  const best = candidates[0];
  const second = candidates[1] || null;
  const brilliant = candidates.find((c) => c.isBrilliantCandidate) || null;

  let setupChosen = null;
  let plannedSacrifice = null;
  let setupReasons = [];
  let architectPlan = null;
  let architectReason = null;

  const isCriticalOnlyMove = Boolean(
    second &&
    best.scoreType === 'cp' &&
    second.scoreType === 'cp' &&
    (best.cp - second.cp) >= 45
  );

  // 10-Zug-Brillant-Planer (Null-Verlust / Architect Mode)
  if (architectMode && !skipSetup && (!isProgress || (best.depth || 0) >= 8)) {
    if (brilliant) {
      const readyPlan = evaluateLongHorizonPlan(fen, brilliant, best, {
        maxMoves: 12,
        maxLossCp: Math.max(clampedArchLoss, 15)
      });
      brilliant.architect = { ...readyPlan, phase: 'sacrifice_ready' };
      architectPlan = brilliant.architect;
    } else {
      const bestPlan = evaluateLongHorizonPlan(fen, best, best, {
        maxMoves: 12,
        maxLossCp: clampedArchLoss,
        baselineOwnDanger: null
      });
      best.architect = bestPlan;
      best.setup = {
        plannedSacrifice: bestPlan.plannedSacrifice,
        rawScore: bestPlan.rawScore,
        netScore: bestPlan.netScore,
        reasons: bestPlan.goals,
        isQueenTrade: !bestPlan.queensKept
      };

      const zeroLossPool = candidates.filter((c) => {
        if (c === best) return true;
        if (best.scoreType === 'mate' && best.mateIn > 0) {
          return c.scoreType === 'mate' && c.mateIn > 0 && c.mateIn <= best.mateIn;
        }
        if (best.scoreType === 'cp' && c.scoreType === 'cp') {
          const lossCp = best.cp - c.cp;
          const winDrop = Math.max(0, bestWinProb - candidateMoverWinProb(c));
          const evalFloorOk = best.cp >= -100 || lossCp <= 5;
          return lossCp <= clampedArchLoss && winDrop <= 1.0 && evalFloorOk;
        }
        return false;
      });

      for (const c of zeroLossPool) {
        if (c === best) continue;
        c.architect = evaluateLongHorizonPlan(fen, c, best, {
          maxMoves: 12,
          maxLossCp: clampedArchLoss,
          baselineOwnDanger: bestPlan.ownDangerIncrease
        });
        c.setup = {
          plannedSacrifice: c.architect.plannedSacrifice,
          rawScore: c.architect.rawScore,
          netScore: c.architect.netScore,
          reasons: c.architect.goals,
          isQueenTrade: !c.architect.queensKept
        };
      }

      const safePool = zeroLossPool.filter((c) => c === best || c.architect?.kingSafe !== false);
      safePool.sort((a, b) => {
        const aSac = a.architect?.plannedSacrifice || null;
        const bSac = b.architect?.plannedSacrifice || null;
        if (aSac && !bSac) return -1;
        if (!aSac && bSac) return 1;
        if (
          aSac &&
          bSac &&
          Math.abs((a.architect?.netScore || 0) - (b.architect?.netScore || 0)) <= 25 &&
          aSac.inMoves !== bSac.inMoves
        ) {
          return aSac.inMoves - bSac.inMoves;
        }
        return (b.architect?.netScore || 0) - (a.architect?.netScore || 0);
      });

      const topArch = safePool[0] || best;
      const topSac = topArch.architect?.plannedSacrifice || null;
      const bestSac = bestPlan.plannedSacrifice || null;
      const improvesSac = Boolean(topSac && (!bestSac || topSac.inMoves < bestSac.inMoves));
      const improvesScore = ((topArch.architect?.netScore || 0) - bestPlan.netScore) >= 12;
      const winner = (topArch.move !== best.move && (improvesSac || improvesScore)) ? topArch : best;
      architectPlan = winner.architect;

      if (winner.move !== best.move || architectPlan.plannedSacrifice) {
        setupChosen = winner;
        plannedSacrifice = architectPlan.plannedSacrifice || null;
        setupReasons = [...(architectPlan.goals || [])];
      }

      const lossTag = architectPlan.evalLossCp === 0
        ? '±0.00'
        : `-${(architectPlan.evalLossCp / 100).toFixed(2)}`;
      if (plannedSacrifice) {
        const zLabel = plannedSacrifice.inMoves === 1 ? 'Zug' : 'Zügen';
        architectReason = `10-Zug-Plan (${lossTag}): bereitet Opfer ${plannedSacrifice.san}!! in ${plannedSacrifice.inMoves} ${zLabel} vor`;
      } else if (setupChosen) {
        architectReason = `10-Zug-Plan (${lossTag}): ${setupReasons.slice(0, 2).join(', ') || 'Schärft die Stellung ohne Verlust'}`;
      } else {
        architectReason = `10-Zug-Plan (${lossTag}): ${architectPlan.goals.slice(0, 2).join(', ') || 'Stärkster Zug hält alle Brillant-Optionen offen'}`;
      }
    }
  }

  const allowSetup = !architectMode && !skipSetup && (!isProgress || (best.depth || 0) >= 8);
  if (
    allowSetup &&
    !brilliant &&
    !isCriticalOnlyMove &&
    brilliantHunt &&
    best.scoreType === 'cp' &&
    best.cp >= -120 &&
    best.cp <= 550
  ) {
    const maxPlannedLoss = Math.min(25, effectiveTolerance);
    const maxPositionalLoss = 12;
    const inspectPool = candidates.filter(
      (c) =>
        !c.sacrifice?.isSacrifice &&
        c.scoreType === 'cp' &&
        (best.cp - c.cp) <= maxPlannedLoss &&
        c.cp >= -120
    );
    for (const c of inspectPool) {
      c.setup = evaluateBrilliantSetup(fen, c, best);
    }

    const bestBaseScore = best.setup?.netScore || 0;
    const eligible = inspectPool.filter((c) => {
      const loss = best.cp - c.cp;
      if (c.setup?.plannedSacrifice && c.setup.plannedSacrifice.inMoves <= 2) {
        return loss <= maxPlannedLoss;
      }
      if (c.setup?.plannedSacrifice && c.setup.plannedSacrifice.inMoves <= 6) {
        return loss <= Math.min(18, effectiveTolerance);
      }
      return loss <= maxPositionalLoss;
    });

    if (eligible.length > 0) {
      eligible.sort((a, b) => (b.setup?.netScore || 0) - (a.setup?.netScore || 0));
      const bestSetup = eligible[0];
      const hasPlanned = Boolean(bestSetup.setup?.plannedSacrifice && bestSetup.setup.plannedSacrifice.inMoves <= 6);
      if (
        hasPlanned ||
        (bestSetup.move !== best.move && ((bestSetup.setup?.netScore || 0) - bestBaseScore) >= 14)
      ) {
        setupChosen = bestSetup;
        plannedSacrifice = bestSetup.setup.plannedSacrifice || null;
        setupReasons = [...(bestSetup.setup.reasons || [])];
        if (best.setup?.isQueenTrade && !bestSetup.setup?.isQueenTrade && !setupReasons.includes('Vermeidet Damentausch')) {
          setupReasons.unshift('Vermeidet Damentausch');
        }
      }
    }
  }

  const chosen = brilliant || setupChosen || best;

  let reason;
  if (brilliant) {
    reason = brilliant.sacrifice.reason || 'Starkes Opfer bei nahezu gleicher Bewertung';
  } else if (architectReason) {
    reason = architectReason;
  } else if (setupChosen) {
    if (plannedSacrifice) {
      const zLabel = plannedSacrifice.inMoves === 1 ? 'Zug' : 'Zügen';
      reason = `Bereitet Opfer ${plannedSacrifice.san}!! in ${plannedSacrifice.inMoves} ${zLabel} vor`;
    } else {
      reason = `Brillant-Aufbau: ${setupReasons.slice(0, 2).join(', ') || 'Schärft die Stellung für taktische Opfer'}`;
    }
  } else if (best.scoreType === 'mate' && best.mateIn > 0) {
    const anySac = candidates.some((c) => c.sacrifice.isSacrifice);
    reason = anySac
      ? `Schnellstes erzwungenes Matt in ${best.mateIn} priorisiert`
      : `Erzwungenes Matt in ${best.mateIn}`;
  } else if (best.scoreType === 'mate' && best.mateIn < 0) {
    reason = `Zäheste Verteidigung gegen Matt in ${Math.abs(best.mateIn)}`;
  } else if (best.cp !== null && best.cp > effectiveMaxBest) {
    reason = 'Stellung bereits klar gewonnen – sauberster Zug gewählt';
  } else {
    reason = 'Bester Engine-Zug ohne qualifiziertes Opfer';
  }

  return {
    move: chosen.move,
    san: chosen.san,
    from: chosen.from,
    to: chosen.to,
    promotion: chosen.promotion,
    isBrilliant: Boolean(brilliant),
    isBrilliantSetup: Boolean(setupChosen),
    plannedSacrifice,
    setupReasons,
    architectPlan: architectPlan || null,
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
    reason,
    motif: chosen.sacrifice?.motif || plannedSacrifice?.motif || null,
    sacrifice: chosen.sacrifice,
    bestMove: best.move,
    candidates
  };
}
