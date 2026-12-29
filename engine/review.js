import { Chess } from 'chess.js';
import { PIECE_NAMES_DE, PIECE_VALUES, cpToWinProb, parseUciMove, pvToSan, wdlToWhiteWinProb } from './utils.js';
import { detectTacticMotif, evaluateSacrifice } from './sacrifice.js';
import { selectMoveByMode } from './modes.js';

export const CLASSIFICATION_META = [
  { key: 'brilliant', symbol: '!!', label: 'Brillant', color: '#1baca6' },
  { key: 'great', symbol: '!', label: 'Großartig', color: '#5c8bb0' },
  { key: 'best', symbol: '★', label: 'Bester Zug', color: '#81b64c' },
  { key: 'excellent', symbol: '✓', label: 'Exzellent', color: '#96bc4b' },
  { key: 'good', symbol: '○', label: 'Gut', color: '#96af8b' },
  { key: 'book', symbol: '📖', label: 'Buchzug', color: '#a88865' },
  { key: 'inaccuracy', symbol: '?!', label: 'Ungenauigkeit', color: '#f7c631' },
  { key: 'mistake', symbol: '?', label: 'Fehler', color: '#e58f2a' },
  { key: 'miss', symbol: '✕', label: 'Verpasste Chance', color: '#ff7769' },
  { key: 'blunder', symbol: '??', label: 'Patzer', color: '#ca3431' }
];

const META_BY_KEY = new Map(CLASSIFICATION_META.map((m) => [m.key, m]));

export function createEmptyCounts() {
  return {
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
  };
}

function sanToDe(san) {
  if (!san || typeof san !== 'string') return '';
  const map = { Q: 'D', R: 'T', B: 'L', N: 'S', K: 'K' };
  let out = san;
  if (map[out[0]]) out = map[out[0]] + out.slice(1);
  return out.replace(/=([QRBN])/g, (_, p) => `=${map[p] || p}`);
}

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

function detectHangingCapture(fenAfter, oppFirstUci) {
  if (!fenAfter || !oppFirstUci) return null;
  try {
    const c = new Chess(fenAfter);
    const parsed = parseUciMove(oppFirstUci);
    if (!parsed) return null;
    const mv = c.move(parsed);
    if (!mv || !mv.captured) return null;
    const val = PIECE_VALUES[mv.captured] || 0;
    if (val < 3) return null;
    return {
      san: mv.san,
      pieceName: PIECE_NAMES_DE[mv.captured] || 'Figur',
      square: mv.to,
      value: val
    };
  } catch {
    return null;
  }
}

function detectMissedFreeCapture(fenBefore, bestMove) {
  if (!fenBefore || !bestMove) return null;
  try {
    const c = new Chess(fenBefore);
    const parsed = parseUciMove(bestMove);
    if (!parsed) return null;
    const mv = c.move(parsed);
    if (!mv || !mv.captured) return null;
    const capturedVal = PIECE_VALUES[mv.captured] || 0;
    if (capturedVal < 3) return null;
    const moverVal = PIECE_VALUES[mv.piece] || 0;
    const oppColor = c.turn();
    const oppAttackers = typeof c.attackers === 'function' ? c.attackers(mv.to, oppColor).length : 0;
    if (oppAttackers === 0 || capturedVal > moverVal) {
      return {
        san: mv.san,
        pieceName: PIECE_NAMES_DE[mv.captured] || 'Figur',
        square: mv.to,
        undefended: oppAttackers === 0
      };
    }
    return null;
  } catch {
    return null;
  }
}

function generateCoachComment({
  fenBefore,
  fenAfter,
  playedSan,
  type,
  label,
  motif,
  reason,
  bestMove,
  bestSan,
  bestCand,
  analysisAfter,
  winLoss,
  deliveredMate,
  isTopEngineMove
}) {
  const sanDe = sanToDe(playedSan || '');
  const bestDe = sanToDe(bestSan || '');

  if (type === 'book') {
    return sanDe ? `${sanDe} ist bekannte Eröffnungstheorie.` : 'Bekannter Eröffnungszug.';
  }
  if (deliveredMate) {
    return `${sanDe} setzt Schachmatt! Perfekter Abschluss.`;
  }
  if (type === 'brilliant') {
    const mPart = motif ? ` (${motif})` : '';
    const rPart = reason ? ` — ${reason}` : ' mit starker taktischer Kompensation';
    return `${sanDe}!! ist ein brillantes Opfer${mPart}${rPart}.`;
  }
  if (type === 'great') {
    return `${sanDe}! ist der einzige starke Zug in dieser Stellung und sichert deinen Vorteil.`;
  }
  if (type === 'best') {
    if (bestCand?.scoreType === 'mate' && bestCand.mateIn > 0) {
      return `${sanDe} ist der beste Zug und kündigt Matt in ${bestCand.mateIn} an!`;
    }
    return isTopEngineMove
      ? `${sanDe} ist der objektiv stärkste Zug.`
      : `${sanDe} hält das Niveau des besten Zugs.`;
  }
  if (type === 'excellent') {
    return bestDe && bestDe !== sanDe
      ? `${sanDe} ist ein exzellenter Zug — fast so stark wie ${bestDe}.`
      : `${sanDe} ist ein exzellenter Zug.`;
  }
  if (type === 'good') {
    return bestDe && bestDe !== sanDe
      ? `${sanDe} ist solide, aber ${bestDe} war etwas genauer.`
      : `${sanDe} ist ein solider Zug.`;
  }

  // Gegnerische Antwort / Matt-Check / verpasster freier Figurengewinn
  const oppMateIn = analysisAfter?.scoreType === 'mate' && analysisAfter.mateIn > 0
    ? analysisAfter.mateIn
    : null;
  const bestMateIn = bestCand?.scoreType === 'mate' && bestCand.mateIn > 0
    ? bestCand.mateIn
    : null;
  const refuteUci = analysisAfter?.pv?.[0] || null;
  const hanging = detectHangingCapture(fenAfter, refuteUci);
  const missedFree = detectMissedFreeCapture(fenBefore, bestMove || bestCand?.move || null);

  if (type === 'miss') {
    if (bestMateIn) {
      return `Verpasste Chance: Du hast ein erzwungenes Matt in ${bestMateIn} mit ${bestDe} übersehen.`;
    }
    if (hanging) {
      return `Verpasste Chance: ${sanDe} erlaubt ${sanToDe(hanging.san)}. Besser war ${bestDe}.`;
    }
    if (missedFree) {
      return `Verpasste Chance: Mit ${sanToDe(missedFree.san)} hättest du den ${missedFree.undefended ? 'ungedeckten ' : ''}gegnerischen ${missedFree.pieceName} auf ${missedFree.square} gewonnen.`;
    }
    return bestDe
      ? `Verpasste Gewinnchance: ${bestDe} hätte den Vorteil entscheidend ausgebaut.`
      : `${sanDe} vergibt eine große Gewinnchance.`;
  }

  // inaccuracy / mistake / blunder
  if (oppMateIn) {
    return `${sanDe} erlaubt ein erzwungenes Matt in ${oppMateIn}!${bestDe ? ` Besser war ${bestDe}.` : ''}`;
  }
  if (bestMateIn) {
    return `Du hast Matt in ${bestMateIn} mit ${bestDe} übersehen.`;
  }
  if (hanging) {
    return `${sanDe} lässt deinen ${hanging.pieceName} auf ${hanging.square} hängen (${sanToDe(hanging.san)}).${bestDe ? ` Besser war ${bestDe}.` : ''}`;
  }
  if (missedFree && winLoss >= 10) {
    return `${sanDe} übersieht ${sanToDe(missedFree.san)} — damit war der gegnerische ${missedFree.pieceName} auf ${missedFree.square} zu gewinnen.`;
  }
  const article = type === 'inaccuracy' ? 'eine' : 'ein';
  const lossRounded = Math.max(1, Math.round(winLoss));
  if (bestDe && bestDe !== sanDe) {
    return `${sanDe} ist ${article} ${label} (−${lossRounded}% Gewinnchance). Besser war ${bestDe}.`;
  }
  return `${sanDe} ist ${article} ${label} (−${lossRounded}% Gewinnchance).`;
}

/**
 * Klassifiziert einen gespielten Zug anhand der Engine-Analyse davor und danach (10 Chess.com-Kategorien).
 */
export function classifyMove({ fenBefore, playedUci, analysisBefore, analysisAfter, isBook = false }) {
  if (isBook) {
    let bookSan = null;
    try {
      const c = new Chess(fenBefore);
      const parsed = parseUciMove(playedUci);
      if (parsed) bookSan = c.move(parsed)?.san || null;
    } catch { /* ignore */ }
    return {
      type: 'book',
      symbol: '📖',
      label: 'Buchzug',
      winBefore: 50,
      winAfter: 50,
      winLoss: 0,
      moveAccuracy: 100,
      missedBrilliant: false,
      missedWin: false,
      bestMove: playedUci,
      bestSan: bookSan,
      bestPvUci: [playedUci],
      bestPvSan: bookSan ? [bookSan] : [],
      refutationPvUci: [],
      refutationPvSan: [],
      motif: null,
      reason: 'Eröffnungstheorie (Buchzug)',
      coachText: generateCoachComment({ playedSan: bookSan, type: 'book', label: 'Buchzug' })
    };
  }

  if (!fenBefore || !playedUci || !analysisBefore) return null;

  let moverColor = 'w';
  let deliveredMate = false;
  let playedSan = playedUci;
  let fenAfter = null;
  try {
    const c = new Chess(fenBefore);
    moverColor = c.turn();
    const parsed = parseUciMove(playedUci);
    if (parsed) {
      const m = c.move(parsed);
      if (m) {
        playedSan = m.san;
        fenAfter = c.fen();
        if (c.isCheckmate()) deliveredMate = true;
      }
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
  const secondEvalCp = secondCand && secondCand.scoreType === 'cp'
    ? (secondCand.cp ?? secondCand.score ?? 0)
    : null;
  const notCrushing = moverBestEvalCp === null ||
    moverBestEvalCp <= 450 ||
    (isTopEngineMove && secondEvalCp !== null && secondEvalCp <= 450);

  let isBrilliant = Boolean(playedCand?.isBrilliantCandidate);
  let sacInfo = playedCand?.sacrifice || null;
  if (!isBrilliant && notCrushing && winLoss <= 3.5 && winAfter >= 42 && winBefore <= 88) {
    const pvLine = [normPlayed, ...(analysisAfter?.pv || [])];
    const isForcedMate = Boolean(playedCand?.scoreType === 'mate' && playedCand?.mateIn > 0);
    const checkSac = evaluateSacrifice(fenBefore, pvLine, { isForcedMate });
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
  } else if (isTopEngineMove) {
    type = 'best';
    symbol = '★';
    label = 'Bester Zug';
  } else if (winLoss <= 2.0) {
    type = 'excellent';
    symbol = '✓';
    label = 'Exzellent';
  } else if (winLoss <= 5.0) {
    type = 'good';
    symbol = '○';
    label = 'Gut';
  } else if (winBefore >= 70 && winLoss >= 12 && winAfter >= 38) {
    type = 'miss';
    symbol = '✕';
    label = 'Verpasste Chance';
  } else if (winLoss <= 10.0) {
    type = 'inaccuracy';
    symbol = '?!';
    label = 'Ungenauigkeit';
  } else if (winLoss <= 20.0) {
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
  const missedWin = Boolean(type === 'miss' || (winBefore >= 72 && winLoss >= 18));

  const bestSan = bestCand?.san || analysisBefore.san || null;
  const bestPvUci = (bestCand?.pv || analysisBefore.pv || []).slice(0, 8);
  const bestPvSan = Array.isArray(bestCand?.pvSan) && bestCand.pvSan.length > 0
    ? bestCand.pvSan.slice(0, 8)
    : (Array.isArray(analysisBefore.pvSan) && analysisBefore.pvSan.length > 0
        ? analysisBefore.pvSan.slice(0, 8)
        : (bestPvUci.length > 0 ? pvToSan(fenBefore, bestPvUci) : []));
  const refutationPvUci = (analysisAfter?.pv || []).slice(0, 8);
  const refutationPvSan = Array.isArray(analysisAfter?.pvSan) && analysisAfter.pvSan.length > 0
    ? analysisAfter.pvSan.slice(0, 8)
    : (fenAfter && refutationPvUci.length > 0 ? pvToSan(fenAfter, refutationPvUci) : []);

  const motif = sacInfo?.motif || null;
  const reason = sacInfo?.reason || (isBrilliant ? analysisBefore.reason : null);
  const coachText = generateCoachComment({
    fenBefore,
    fenAfter,
    playedSan,
    type,
    label,
    motif,
    reason,
    bestMove: analysisBefore.bestMove || bestCand?.move || null,
    bestSan,
    bestCand,
    analysisAfter,
    winBefore,
    winAfter,
    winLoss,
    deliveredMate,
    isTopEngineMove
  });

  return {
    type,
    symbol,
    label,
    winBefore: Math.round(winBefore * 10) / 10,
    winAfter: Math.round(winAfter * 10) / 10,
    winLoss: Math.round(winLoss * 10) / 10,
    moveAccuracy,
    missedBrilliant,
    missedWin,
    bestMove: analysisBefore.bestMove,
    bestSan,
    bestPvUci,
    bestPvSan,
    refutationPvUci,
    refutationPvSan,
    motif,
    reason,
    coachText
  };
}

/**
 * Schätzt ein Chess.com-ähnliches Game Rating (400..3000, in 50er-Schritten) aus Genauigkeit und Fehlerquote.
 */
export function estimateGameRating({ accuracy = 50, counts = null, moveCount = 0 } = {}) {
  const acc = Math.max(0, Math.min(100, Number(accuracy) || 0));
  // Nichtlineare Kalibrierung: 98% ~ 2800, 90% ~ 2250, 80% ~ 1650, 70% ~ 1250, 55% ~ 850
  let rating = 350 + 2650 * Math.pow(acc / 100, 2.35);

  const nMoves = Math.max(1, Number(moveCount) || 1);
  if (counts && typeof counts === 'object') {
    const blunderRate = (counts.blunder || 0) / nMoves;
    const mistakeRate = (counts.mistake || 0) / nMoves;
    const brilliantBonus = Math.min(120, (counts.brilliant || 0) * 45 + (counts.great || 0) * 20);
    rating -= blunderRate * 900 + mistakeRate * 280;
    rating += brilliantBonus;
  }

  // Sehr kurze Partien leicht zur Mitte dämpfen
  if (moveCount > 0 && moveCount < 8) {
    const weight = moveCount / 8;
    rating = 1500 * (1 - weight) + rating * weight;
  }

  const clamped = Math.max(400, Math.min(3000, rating));
  return Math.round(clamped / 50) * 50;
}

function nonPawnMaterialScore(fen) {
  try {
    const c = new Chess(fen);
    let total = 0;
    for (const row of c.board()) {
      for (const sq of row) {
        if (!sq || sq.type === 'k' || sq.type === 'p') continue;
        total += PIECE_VALUES[sq.type] || 0;
      }
    }
    return total;
  } catch {
    return 62;
  }
}

function gradeFromPhaseAccuracy(acc, moveCount) {
  if (!moveCount) {
    return { grade: '–', symbol: '–', key: 'none', color: '#8a8884' };
  }
  if (acc >= 94) return { grade: 'Brillant', symbol: '!!', key: 'brilliant', color: META_BY_KEY.get('brilliant').color };
  if (acc >= 88) return { grade: 'Bester Zug', symbol: '★', key: 'best', color: META_BY_KEY.get('best').color };
  if (acc >= 80) return { grade: 'Exzellent', symbol: '✓', key: 'excellent', color: META_BY_KEY.get('excellent').color };
  if (acc >= 70) return { grade: 'Gut', symbol: '○', key: 'good', color: META_BY_KEY.get('good').color };
  if (acc >= 58) return { grade: 'Ungenauigkeit', symbol: '?!', key: 'inaccuracy', color: META_BY_KEY.get('inaccuracy').color };
  if (acc >= 45) return { grade: 'Fehler', symbol: '?', key: 'mistake', color: META_BY_KEY.get('mistake').color };
  return { grade: 'Patzer', symbol: '??', key: 'blunder', color: META_BY_KEY.get('blunder').color };
}

/**
 * Berechnet Genauigkeit & Bewertungs-Symbol getrennt für Eröffnung, Mittelspiel und Endspiel.
 */
export function computePhaseRatings(plyEntries = []) {
  const buckets = {
    w: { opening: [], middlegame: [], endgame: [] },
    b: { opening: [], middlegame: [], endgame: [] }
  };

  let enteredEndgame = false;
  for (const entry of plyEntries) {
    if (!entry || !entry.classification) continue;
    const color = entry.color === 'b' ? 'b' : 'w';
    const cls = entry.classification;
    const mat = entry.fenBefore ? nonPawnMaterialScore(entry.fenBefore) : 62;
    if (mat <= 26) enteredEndgame = true;

    let phase = 'middlegame';
    if (enteredEndgame) {
      phase = 'endgame';
    } else if (cls.type === 'book' || (entry.ply <= 16 && mat >= 50)) {
      phase = 'opening';
    }
    buckets[color][phase].push(cls.winLoss ?? 0);
  }

  const out = { w: {}, b: {} };
  for (const color of ['w', 'b']) {
    for (const phase of ['opening', 'middlegame', 'endgame']) {
      const losses = buckets[color][phase];
      const count = losses.length;
      const accuracy = count > 0 ? computeAccuracy(losses) : null;
      const g = gradeFromPhaseAccuracy(accuracy ?? 0, count);
      out[color][phase] = {
        accuracy,
        moveCount: count,
        grade: g.grade,
        symbol: g.symbol,
        key: g.key,
        color: g.color
      };
    }
  }
  return out;
}

/**
 * Extrahiert die wichtigsten Schlüsselmomente (Brilliants, Großartig, Verpasste Chancen, Fehler, Patzer).
 */
export function buildKeyMoments(plyEntries = [], maxItems = 12) {
  const priority = {
    brilliant: 100,
    blunder: 90,
    miss: 82,
    great: 75,
    mistake: 60
  };
  const candidates = [];
  for (const entry of plyEntries) {
    const cls = entry?.classification;
    if (!cls) continue;
    const baseScore = priority[cls.type] || (cls.missedBrilliant ? 70 : 0);
    if (baseScore <= 0) continue;
    candidates.push({
      ply: entry.ply,
      color: entry.color,
      san: entry.san,
      move: entry.move,
      type: cls.type,
      symbol: cls.symbol,
      label: cls.label,
      bestSan: cls.bestSan,
      winLoss: cls.winLoss,
      motif: cls.motif || null,
      coachText: cls.coachText || '',
      score: baseScore + (cls.winLoss || 0)
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates
    .slice(0, maxItems)
    .sort((a, b) => a.ply - b.ply)
    .map(({ score: _score, ...rest }) => rest);
}

/**
 * Wählt abhängig von Modus/Persönlichkeit/Elo einen Zug aus den MultiPV-Kandidaten.
 */
export function pickMoveForStyle(fen, result, options = {}) {
  return selectMoveByMode(fen, result, options);
}
