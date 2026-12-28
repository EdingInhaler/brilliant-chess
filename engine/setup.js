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

function kingZonePressure(chess, enemyKingSq, attackerColor) {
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

function isQueenTradeMove(fen, pvMoves) {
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
 * Sucht in den nächsten 1–3 eigenen Zügen der PV nach einem echten kommenden Opfer.
 */
export function findPlannedSacrificeInPv(fen, pvMoves) {
  if (!Array.isArray(pvMoves) || pvMoves.length < 3) return null;
  let chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }

  const maxReplay = Math.min(pvMoves.length, 6);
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

    const k = i + 1;
    if ((k === 2 || k === 4 || k === 6) && k < pvMoves.length) {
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
          netMaterialRisk: sac.netMaterialRisk
        };
      }
    }
  }
  return null;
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

  const plannedSacrifice = findPlannedSacrificeInPv(fen, pv);
  if (plannedSacrifice) {
    const bonus = plannedSacrifice.inMoves === 1 ? 120 : plannedSacrifice.inMoves === 2 ? 75 : 40;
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

  if (['q', 'r', 'b', 'n'].includes(moveObj.piece) && enemyKingSq) {
    const dBefore = manhattanDist(moveObj.from, enemyKingSq);
    const dAfter = manhattanDist(moveObj.to, enemyKingSq);
    const rankTo = parseInt(moveObj.to[1], 10);
    const inEnemyTerritory = myColor === 'w' ? rankTo >= 5 : rankTo <= 4;
    if (dAfter < dBefore && inEnemyTerritory) {
      rawScore += dAfter <= 3 ? 14 : 10;
      reasons.push('Figuren in Angriffsstellung');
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
    const rankTo = parseInt(moveObj.to[1], 10);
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

  if (moveObj.piece !== 'k' && !moveObj.captured && typeof chessAfter.attackers === 'function') {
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

function candidateMoverWinProb(cand) {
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
    brilliantToleranceCp = 30,
    minEvalCp = -60,
    maxBestEvalCp = 450,
    maxMateDelay = 0,
    isProgress = false,
    skipSetup = false
  } = options;

  const effectiveTolerance = brilliantHunt ? brilliantToleranceCp : Math.min(brilliantToleranceCp, 25);
  const effectiveMinEval = brilliantHunt ? minEvalCp : Math.max(minEvalCp, -40);
  const effectiveMaxBest = brilliantHunt ? maxBestEvalCp : Math.min(maxBestEvalCp, 400);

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
  const bestWinProb = candidateMoverWinProb(bestRaw);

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
      const notAlreadyCrushing = bestCp <= effectiveMaxBest;
      if (scoreType === 'cp') {
        const winDrop = Math.max(0, bestWinProb - candidateMoverWinProb(c));
        const maxWinDrop = Math.max(3.5, effectiveTolerance * 0.08);
        closeEnough = notAlreadyCrushing &&
          (bestCp - cp) <= effectiveTolerance &&
          cp >= effectiveMinEval &&
          winDrop <= maxWinDrop;
      } else if (scoreType === 'mate' && mateIn > 0) {
        closeEnough = true;
      }
    }

    const sacrifice = closeEnough
      ? evaluateSacrifice(fen, pv)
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
            ...evaluateSacrifice(fen, pv),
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
      setup: null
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

  const isCriticalOnlyMove = Boolean(
    second &&
    best.scoreType === 'cp' &&
    second.scoreType === 'cp' &&
    (best.cp - second.cp) >= 45
  );

  const allowSetup = !skipSetup && (!isProgress || (best.depth || 0) >= 8);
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
      return loss <= maxPositionalLoss;
    });

    if (eligible.length > 0) {
      eligible.sort((a, b) => (b.setup?.netScore || 0) - (a.setup?.netScore || 0));
      const bestSetup = eligible[0];
      const hasPlanned = Boolean(bestSetup.setup?.plannedSacrifice && bestSetup.setup.plannedSacrifice.inMoves <= 2);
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
