import { Chess } from 'chess.js';
import {
  ATTACKER_ORDER,
  PIECE_NAMES_DE,
  PIECE_VALUES,
  findKingSquareOnBoard,
  makeOpponentTurnFen,
  parseUciMove
} from './utils.js';

const SACRIFICE_CACHE_MAX = 512;
const SACRIFICE_CACHE = new Map();

function setCachedSacrifice(key, result) {
  if (SACRIFICE_CACHE.size >= SACRIFICE_CACHE_MAX) {
    const oldestKey = SACRIFICE_CACHE.keys().next().value;
    if (oldestKey !== undefined) SACRIFICE_CACHE.delete(oldestKey);
  }
  SACRIFICE_CACHE.set(key, result);
  return { ...result };
}

/**
 * Legale rekursive Static Exchange Evaluation (SEE) aus Sicht der Seite am Zug.
 * Schließt Umwandlungszüge aus, damit Bauernumwandlungen nicht als Opfer fehlgezählt werden.
 * Sortiert Angreifer nach ATTACKER_ORDER (König zuletzt, da PIECE_VALUES.k === 0).
 */
export function staticExchangeGainForMover(chess, targetSquare) {
  if (typeof chess.attackers === 'function' && chess.attackers(targetSquare, chess.turn()).length === 0) {
    return 0;
  }
  const captures = chess
    .moves({ verbose: true })
    .filter((m) => m.to === targetSquare && Boolean(m.captured) && !m.promotion);

  if (captures.length === 0) return 0;

  captures.sort((a, b) => ATTACKER_ORDER[a.piece] - ATTACKER_ORDER[b.piece]);
  const best = captures[0];
  const capturedVal = PIECE_VALUES[best.captured] || 0;

  const moved = chess.move(best);
  if (!moved) return 0;

  let gain = 0;
  try {
    const replyGain = staticExchangeGainForMover(chess, targetSquare);
    gain = Math.max(0, capturedVal - replyGain);
  } finally {
    chess.undo();
  }

  return gain;
}

function hasSafeEscape(chessBefore, square) {
  const escapes = chessBefore.moves({ verbose: true }).filter((m) => m.from === square);
  for (const esc of escapes) {
    const capturedVal = esc.captured ? (PIECE_VALUES[esc.captured] || 0) : 0;
    const promoGain = esc.promotion ? (PIECE_VALUES[esc.promotion] - PIECE_VALUES.p) : 0;
    const moved = chessBefore.move(esc);
    if (!moved) continue;
    try {
      const seeAfter = staticExchangeGainForMover(chessBefore, esc.to);
      if (seeAfter - capturedVal - promoGain < 2) {
        return true;
      }
    } finally {
      chessBefore.undo();
    }
  }
  return false;
}

function evaluateSquareBeforeMove(chessBefore, fen, square) {
  if (chessBefore.inCheck()) return 0;
  const oppColor = chessBefore.turn() === 'w' ? 'b' : 'w';
  if (typeof chessBefore.attackers === 'function' && chessBefore.attackers(square, oppColor).length === 0) {
    return 0;
  }
  const oppFen = makeOpponentTurnFen(fen);
  if (!oppFen) return 0;
  try {
    const oppChess = new Chess(oppFen);
    return staticExchangeGainForMover(oppChess, square);
  } catch {
    return 0;
  }
}

function evaluatePvVerifiedCapture(chessAfterM1, pvMoves, targetSquare, capturedValue, promotionGain) {
  // 3. Halbzug (pvMoves[2]) ist nötig, um zu belegen, dass der Zuggeber nicht sofort zurückschlägt
  if (!pvMoves || pvMoves.length < 3) return null;
  const parsedM2 = parseUciMove(pvMoves[1]);
  if (!parsedM2 || parsedM2.to !== targetSquare) return null;

  const clone = new Chess(chessAfterM1.fen());
  let m2Obj;
  try {
    m2Obj = clone.move(parsedM2);
  } catch {
    return null;
  }
  if (!m2Obj || !m2Obj.captured || m2Obj.promotion) return null;

  const lossAfter2 = (PIECE_VALUES[m2Obj.captured] || 0) - capturedValue - promotionGain;
  if (lossAfter2 < 2) return null;

  let m3Recovery = 0;
  if (pvMoves.length >= 3) {
    const parsedM3 = parseUciMove(pvMoves[2]);
    if (parsedM3) {
      try {
        const m3Obj = clone.move(parsedM3);
        if (m3Obj) {
          m3Recovery = (m3Obj.captured ? (PIECE_VALUES[m3Obj.captured] || 0) : 0) +
            (m3Obj.promotion ? (PIECE_VALUES[m3Obj.promotion] - PIECE_VALUES.p) : 0);
        }
      } catch {
        // Ignorieren, falls PV[2] nicht legal ausführbar ist
      }
    }
  }

  const pvNetLoss = lossAfter2 - m3Recovery;
  if (pvNetLoss < 2) return null;

  return {
    pieceType: m2Obj.captured,
    pvNetLoss
  };
}

function hasImmediateFullRecovery(chessAfterM1, pvMoves, capturedValue, promotionGain) {
  if (!Array.isArray(pvMoves) || pvMoves.length < 3) return false;
  const m2Parsed = parseUciMove(pvMoves[1]);
  const m3Parsed = parseUciMove(pvMoves[2]);
  if (!m2Parsed || !m3Parsed) return false;

  const clone = new Chess(chessAfterM1.fen());
  let m2;
  let m3;
  try {
    m2 = clone.move(m2Parsed);
    m3 = m2 ? clone.move(m3Parsed) : null;
  } catch {
    return false;
  }
  if (!m2 || !m3 || clone.isCheckmate()) return false;

  const m2Loss = (m2.captured ? (PIECE_VALUES[m2.captured] || 0) : 0) +
    (m2.promotion ? (PIECE_VALUES[m2.promotion] - PIECE_VALUES.p) : 0);
  const m3Gain = (m3.captured ? (PIECE_VALUES[m3.captured] || 0) : 0) +
    (m3.promotion ? (PIECE_VALUES[m3.promotion] - PIECE_VALUES.p) : 0);
  const netDeltaAfterM3 = capturedValue + promotionGain - m2Loss + m3Gain;

  // 3-Halbzug-Filter: sofortiger voller Rückgewinn (z. B. 1. Sxe6 Lxe6 2. Lxd5)
  if (netDeltaAfterM3 >= 0) {
    return true;
  }

  // 5-Halbzug-Filter: 2-zügige Standard-Zwischenschach-/Gabel-Rückgewinn-Taktiken
  if (pvMoves.length >= 5) {
    const m3WasForcing = clone.isCheck() || Boolean(m3.captured);
    if (!m3WasForcing) return false;
    const m4Parsed = parseUciMove(pvMoves[3]);
    const m5Parsed = parseUciMove(pvMoves[4]);
    if (!m4Parsed || !m5Parsed) return false;
    try {
      const m4 = clone.move(m4Parsed);
      if (!m4 || clone.isCheckmate()) return false;
      const m5 = clone.move(m5Parsed);
      if (!m5 || clone.isCheckmate()) return false;
      const m4Loss = (m4.captured ? (PIECE_VALUES[m4.captured] || 0) : 0) +
        (m4.promotion ? (PIECE_VALUES[m4.promotion] - PIECE_VALUES.p) : 0);
      const m5Gain = (m5.captured ? (PIECE_VALUES[m5.captured] || 0) : 0) +
        (m5.promotion ? (PIECE_VALUES[m5.promotion] - PIECE_VALUES.p) : 0);
      const netDeltaAfterM5 = netDeltaAfterM3 - m4Loss + m5Gain;
      if (netDeltaAfterM5 >= 0) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Prüft, ob ein Zug (PV[0]) ein echtes Materialopfer darstellt –
 * unabhängig davon, ob der Gegner das Opfer in PV[1] annimmt oder ablehnt.
 */
export function evaluateSacrifice(fen, pvMoves) {
  const emptyResult = {
    isSacrifice: false,
    accepted: false,
    sacrificedPiece: null,
    sacrificedSquare: null,
    netMaterialRisk: 0,
    reason: null
  };

  if (!pvMoves || pvMoves.length === 0) return emptyResult;
  const parsedFirst = parseUciMove(pvMoves[0]);
  if (!parsedFirst) return emptyResult;

  const cacheKey = `${fen}|${pvMoves.slice(0, 5).join(',')}`;
  const cached = SACRIFICE_CACHE.get(cacheKey);
  if (cached) {
    SACRIFICE_CACHE.delete(cacheKey);
    SACRIFICE_CACHE.set(cacheKey, cached);
    return { ...cached };
  }

  let chessBefore;
  let chessAfterM1;
  try {
    chessBefore = new Chess(fen);
    chessAfterM1 = new Chess(fen);
  } catch {
    return emptyResult;
  }

  const myColor = chessBefore.turn();
  let moveObj;
  try {
    moveObj = chessAfterM1.move(parsedFirst);
  } catch {
    return emptyResult;
  }
  if (!moveObj) return emptyResult;

  // Direktes Matt in 1 ist kein Opfer, sondern das Spielende
  if (chessAfterM1.isCheckmate()) {
    return setCachedSacrifice(cacheKey, emptyResult);
  }

  const capturedValue = moveObj.captured ? (PIECE_VALUES[moveObj.captured] || 0) : 0;
  const promotionGain = moveObj.promotion
    ? (PIECE_VALUES[moveObj.promotion] - PIECE_VALUES.p)
    : 0;
  const replyTo = pvMoves.length >= 2 && parseUciMove(pvMoves[1])
    ? parseUciMove(pvMoves[1]).to
    : null;

  // Prüfung 1 (SEE) & 1b (PV-verifiziertes angenommenes Opfer, z. B. Rxf6! gxf6 Qg4+!)
  const seeOnTo = staticExchangeGainForMover(chessAfterM1, moveObj.to);
  const netRiskOnTo = seeOnTo - capturedValue - promotionGain;
  const pvSacOnTo = evaluatePvVerifiedCapture(
    chessAfterM1,
    pvMoves,
    moveObj.to,
    capturedValue,
    promotionGain
  );

  if (netRiskOnTo >= 2 || pvSacOnTo) {
    const pieceType = moveObj.promotion || moveObj.piece;
    const pieceName = PIECE_NAMES_DE[pieceType] || 'Figur';
    const accepted = Boolean(pvSacOnTo) || replyTo === moveObj.to;
    const immediateFullRecovery = accepted &&
      hasImmediateFullRecovery(chessAfterM1, pvMoves, capturedValue, promotionGain);

    if (!immediateFullRecovery) {
      const netRisk = Math.max(netRiskOnTo, pvSacOnTo ? pvSacOnTo.pvNetLoss : 0);
      return setCachedSacrifice(cacheKey, {
        isSacrifice: true,
        accepted,
        sacrificedPiece: pieceType,
        sacrificedSquare: moveObj.to,
        netMaterialRisk: netRisk,
        reason: accepted
          ? `${pieceName} auf ${moveObj.to} geopfert (angenommen, Risiko ~${netRisk} Bauern)`
          : `${pieceName} auf ${moveObj.to} angeboten (abgelehnt, Risiko ~${netRisk} Bauern)`
      });
    }
  }

  // Prüfung 2: Andere eigene Figur (Wert >= 3) wird neu entblößt oder trotz Fluchtfeld stehen gelassen
  const board = chessAfterM1.board();
  const oppColor = chessAfterM1.turn();
  const hasAttackersFn = typeof chessAfterM1.attackers === 'function';
  let bestExposure = null;

  for (const row of board) {
    for (const sq of row) {
      if (!sq || sq.color !== myColor) continue;
      if (sq.square === moveObj.to) continue;
      if ((PIECE_VALUES[sq.type] || 0) < 3) continue;
      if (hasAttackersFn && chessAfterM1.attackers(sq.square, oppColor).length === 0) continue;

      const seeAfter = staticExchangeGainForMover(chessAfterM1, sq.square);
      const netRisk = seeAfter - capturedValue - promotionGain;
      const pvSacOnSq = evaluatePvVerifiedCapture(
        chessAfterM1,
        pvMoves,
        sq.square,
        capturedValue,
        promotionGain
      );
      if (netRisk < 2 && !pvSacOnSq) continue;

      const seeBefore = evaluateSquareBeforeMove(chessBefore, fen, sq.square);
      let exposureKind = null;

      if (seeBefore < 2) {
        exposureKind = 'newly_exposed';
      } else if (hasSafeEscape(chessBefore, sq.square)) {
        exposureKind = 'counter_sacrifice';
      }

      if (!exposureKind) continue;

      const accepted = Boolean(pvSacOnSq) || replyTo === sq.square;

      // Gegenangriffs-Filter: bei abgelehnter Drohung prüfen, ob wir sofort gleichwertig/höher zurückgewinnen
      if (!accepted) {
        const sqValue = PIECE_VALUES[sq.type] || 0;
        let isSimpleCounterAttack = false;
        const clone = new Chess(chessAfterM1.fen());
        const oppCaps = clone
          .moves({ verbose: true })
          .filter((m) => m.to === sq.square && Boolean(m.captured) && !m.promotion)
          .sort((a, b) => ATTACKER_ORDER[a.piece] - ATTACKER_ORDER[b.piece]);

        if (oppCaps.length > 0) {
          const oppCap = clone.move(oppCaps[0]);
          if (oppCap && !clone.isCheckmate() && clone.turn() === myColor) {
            const myCaps = clone
              .moves({ verbose: true })
              .filter((m) => Boolean(m.captured) && !m.promotion);

            for (const mc of myCaps) {
              const capVal = PIECE_VALUES[mc.captured] || 0;
              if (capVal < sqValue) continue;
              const movedByActivePiece = mc.from === moveObj.to;
              const wasAlreadyCapturable = staticExchangeGainForMover(chessBefore, mc.to) >= sqValue;
              if (!movedByActivePiece && wasAlreadyCapturable) continue;

              const madeMc = clone.move(mc);
              if (!madeMc) continue;
              try {
                if (clone.isCheckmate()) continue;
                const seeReply = staticExchangeGainForMover(clone, mc.to);
                if (capVal - seeReply >= sqValue) {
                  isSimpleCounterAttack = true;
                  break;
                }
              } finally {
                clone.undo();
              }
            }
          }
        }
        if (isSimpleCounterAttack) continue;
      }

      const combinedRisk = Math.max(netRisk, pvSacOnSq ? pvSacOnSq.pvNetLoss : 0);
      if (!bestExposure || combinedRisk > bestExposure.netMaterialRisk) {
        const pieceName = PIECE_NAMES_DE[sq.type] || 'Figur';
        bestExposure = {
          isSacrifice: true,
          accepted,
          sacrificedPiece: sq.type,
          sacrificedSquare: sq.square,
          netMaterialRisk: combinedRisk,
          reason: exposureKind === 'newly_exposed'
            ? `${pieceName} auf ${sq.square} bewusst ungedeckt gelassen (${accepted ? 'angenommen' : 'abgelehnt'})`
            : `${pieceName} auf ${sq.square} als Gegenopfer stehen gelassen (${accepted ? 'angenommen' : 'abgelehnt'})`
        };
      }
    }
  }

  return setCachedSacrifice(cacheKey, bestExposure || emptyResult);
}

/**
 * Kompatibler Boolean-Helfer für einfache Opferprüfungen.
 */
export function isSacrifice(fen, pvMoves) {
  return evaluateSacrifice(fen, pvMoves).isSacrifice;
}

function isSquareBetween(sqA, sqB, sqMid) {
  const ax = sqA.charCodeAt(0) - 97;
  const ay = parseInt(sqA[1], 10) - 1;
  const bx = sqB.charCodeAt(0) - 97;
  const by = parseInt(sqB[1], 10) - 1;
  const mx = sqMid.charCodeAt(0) - 97;
  const my = parseInt(sqMid[1], 10) - 1;

  const dx = bx - ax;
  const dy = by - ay;
  const aligned = dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy);
  if (!aligned) return false;
  const stepX = Math.sign(dx);
  const stepY = Math.sign(dy);
  let x = ax + stepX;
  let y = ay + stepY;
  while (x !== bx || y !== by) {
    if (x === mx && y === my) return true;
    x += stepX;
    y += stepY;
  }
  return false;
}

function isRayAligned(pieceType, fromSq, targetSq) {
  const dx = targetSq.charCodeAt(0) - fromSq.charCodeAt(0);
  const dy = parseInt(targetSq[1], 10) - parseInt(fromSq[1], 10);
  if (dx === 0 && dy === 0) return false;
  const ortho = dx === 0 || dy === 0;
  const diag = Math.abs(dx) === Math.abs(dy);
  if (pieceType === 'r') return ortho;
  if (pieceType === 'b') return diag;
  if (pieceType === 'q') return ortho || diag;
  return false;
}

function hasClearPath(chess, fromSq, toSq) {
  const ax = fromSq.charCodeAt(0) - 97;
  const ay = parseInt(fromSq[1], 10) - 1;
  const bx = toSq.charCodeAt(0) - 97;
  const by = parseInt(toSq[1], 10) - 1;
  const stepX = Math.sign(bx - ax);
  const stepY = Math.sign(by - ay);
  let x = ax + stepX;
  let y = ay + stepY;
  while (x !== bx || y !== by) {
    const sq = `${String.fromCharCode(97 + x)}${y + 1}`;
    if (chess.get(sq)) return false;
    x += stepX;
    y += stepY;
  }
  return true;
}

function classifyMinorSacrificeMotif(fen, pvMoves) {
  if (!Array.isArray(pvMoves) || pvMoves.length < 3) return 'Ablenkungsopfer';
  let chess;
  try {
    chess = new Chess(fen);
  } catch {
    return 'Ablenkungsopfer';
  }
  const moverColor = chess.turn();
  const oppColor = moverColor === 'w' ? 'b' : 'w';

  const p1 = parseUciMove(pvMoves[0]);
  const p2 = parseUciMove(pvMoves[1]);
  const p3 = parseUciMove(pvMoves[2]);
  if (!p1 || !p2 || !p3) return 'Ablenkungsopfer';

  let m1;
  let m2;
  let m3;
  try {
    m1 = chess.move(p1);
    if (!m1) return 'Ablenkungsopfer';
    m2 = chess.move(p2);
    if (!m2) return 'Ablenkungsopfer';
    m3 = chess.move(p3);
    if (!m3) return 'Ablenkungsopfer';
  } catch {
    return 'Ablenkungsopfer';
  }

  const oppKingSq = findKingSquareOnBoard(chess, oppColor);

  // 1. Gabel-Opfer: m3 greift gleichzeitig >= 2 wertvolle gegnerische Figuren (oder König) an
  if (typeof chess.attackers === 'function') {
    let forkedTargets = 0;
    for (const row of chess.board()) {
      for (const sq of row) {
        if (!sq || sq.color !== oppColor) continue;
        if (sq.type !== 'k' && (PIECE_VALUES[sq.type] || 0) < 3) continue;
        if (chess.attackers(sq.square, moverColor).includes(m3.to)) {
          forkedTargets += 1;
        }
      }
    }
    if (forkedTargets >= 2) {
      return 'Gabel-Opfer';
    }
  }

  // 2. Räumungsopfer: m3 nutzt das von m1 geräumte Startfeld oder schlägt über m1.from Schach
  if (m3.to === m1.from || (chess.isCheck() && oppKingSq && isSquareBetween(m3.to, oppKingSq, m1.from))) {
    return 'Räumungsopfer';
  }

  // 3. Fesselungsopfer: m3 (Läufer/Turm/Dame) greift Figur an, die direkt vor König oder Dame steht
  if (['b', 'r', 'q'].includes(m3.piece) && typeof chess.attackers === 'function') {
    const highTargets = [];
    for (const row of chess.board()) {
      for (const sq of row) {
        if (sq && sq.color === oppColor && (sq.type === 'k' || sq.type === 'q')) {
          highTargets.push(sq.square);
        }
      }
    }
    for (const row of chess.board()) {
      for (const sq of row) {
        if (!sq || sq.color !== oppColor || sq.type === 'k' || sq.type === 'q') continue;
        if (!chess.attackers(sq.square, moverColor).includes(m3.to)) continue;
        if (!isRayAligned(m3.piece, m3.to, sq.square)) continue;
        for (const highSq of highTargets) {
          if (isSquareBetween(m3.to, highSq, sq.square) && hasClearPath(chess, sq.square, highSq)) {
            return 'Fesselungsopfer';
          }
        }
      }
    }
  }

  // 4. Linienöffnungsopfer: Gegner zieht durch m2 einen Bauern vor dem eigenen König weg
  if (m2.piece === 'p' && oppKingSq) {
    const pawnFileDist = Math.abs(m2.from.charCodeAt(0) - oppKingSq.charCodeAt(0));
    if (pawnFileDist <= 1 && m2.from[0] !== m2.to[0]) {
      return 'Linienöffnungsopfer';
    }
  }

  return 'Ablenkungsopfer';
}

/**
 * Bestimmt das taktische Motiv (auf Deutsch) für eine Variante/Opferstellung.
 */
export function detectTacticMotif(fen, pvMoves, sacrifice) {
  if (!Array.isArray(pvMoves) || pvMoves.length === 0) return null;

  let leadsToMate = false;
  let matingPiece = null;
  let isSmothered = false;

  try {
    const c = new Chess(fen);
    for (let i = 0; i < Math.min(pvMoves.length, 5); i++) {
      const parsed = parseUciMove(pvMoves[i]);
      if (!parsed) break;
      const m = c.move(parsed);
      if (!m) break;
      if (c.isCheckmate()) {
        leadsToMate = true;
        matingPiece = m.piece;
        if (matingPiece === 'n') {
          const loser = c.turn();
          const kingSq = findKingSquareOnBoard(c, loser);
          if (kingSq) {
            const kf = kingSq.charCodeAt(0);
            const kr = parseInt(kingSq[1], 10);
            let emptyAdj = 0;
            for (let df = -1; df <= 1; df++) {
              for (let dr = -1; dr <= 1; dr++) {
                if (df === 0 && dr === 0) continue;
                const f = kf + df;
                const r = kr + dr;
                if (f < 97 || f > 104 || r < 1 || r > 8) continue;
                if (!c.get(`${String.fromCharCode(f)}${r}`)) emptyAdj++;
              }
            }
            if (emptyAdj === 0) isSmothered = true;
          }
        }
        break;
      }
    }
  } catch {
    // Ignorieren bei unvollständigen FEN/PV-Testdaten
  }

  if (isSmothered) return 'Ersticktes Matt';
  if (sacrifice?.isSacrifice) {
    if (leadsToMate) return 'Matt-Opfer';
    if (
      sacrifice.sacrificedPiece === 'b' &&
      (sacrifice.sacrificedSquare === 'h7' || sacrifice.sacrificedSquare === 'h2')
    ) {
      return 'Griechisches Opfer';
    }
    if (sacrifice.reason?.includes('Gegenopfer')) return 'Gegenopfer';
    if (!sacrifice.accepted) return 'Abgelehntes Opfer';
    if (sacrifice.sacrificedPiece === 'q') return 'Damenopfer';
    if (sacrifice.sacrificedPiece === 'r' && sacrifice.netMaterialRisk <= 3) return 'Qualitätsopfer';
    if (sacrifice.sacrificedPiece === 'r') return 'Turmopfer';
    return classifyMinorSacrificeMotif(fen, pvMoves);
  }
  if (leadsToMate) return 'Mattkombination';
  return null;
}
