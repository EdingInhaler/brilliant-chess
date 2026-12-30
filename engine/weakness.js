// Reiner Schwachstellen- & Eröffnungs-Scanner (ESM ohne Abhängigkeiten — läuft in Node & Browser)

export const WEAKNESS_DIMENSIONS = [
  {
    key: 'kingAttack',
    label: 'Königssicherheit',
    short: 'Königsangriff',
    icon: '👑',
    tip: 'Übe frühzeitige Rochade und Verteidigung von f7/h7 gegen Mattangriffe.'
  },
  {
    key: 'forks',
    label: 'Gabeln & Springer-Taktik',
    short: 'Gabeln',
    icon: '🐴',
    tip: 'Achte nach jedem Zug auf ungedeckte Figuren und Springergabeln.'
  },
  {
    key: 'pins',
    label: 'Fesselungen & Spieße',
    short: 'Fesselungen',
    icon: '📐',
    tip: 'Prüfe offene Linien und Diagonalen gegen König und Dame vor Abtauschen.'
  },
  {
    key: 'endgame',
    label: 'Endspiel-Technik',
    short: 'Endspiel',
    icon: '♟',
    tip: 'Trainiere Freibauern, Königsaktivität und Turmendspiele im Endspiel-Trainer.'
  },
  {
    key: 'queenPress',
    label: 'Damen-Druck & offene Felder',
    short: 'Damen-Druck',
    icon: '♛',
    tip: 'Vermeide frühe Schwächungen rund um den König, die der gegnerischen Dame Einfallsfelder öffnen.'
  },
  {
    key: 'chaos',
    label: 'Komplexe Taktik & Chaos',
    short: 'Taktik-Chaos',
    icon: '🌀',
    tip: 'Berechne in scharfen Stellungen immer zuerst Schachs, Schlagzüge und Drohungen.'
  }
];

const ECO_RE = /^[A-E]\d{2}$/;

const DIM_MAP = new Map(WEAKNESS_DIMENSIONS.map((d) => [d.key, d]));

function clampWeight(val, fallback = 50) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export const DEFAULT_WEAKNESS_PROFILE = {
  source: 'default',
  updatedAt: null,
  gamesAnalyzed: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  winRatePct: 0,
  weights: {
    kingAttack: 65,
    forks: 60,
    pins: 55,
    endgame: 50,
    queenPress: 55,
    chaos: 60
  },
  weakOpenings: [],
  bestOpenings: [],
  openingStats: [],
  phaseErrors: { opening: 0, middlegame: 0, endgame: 0 },
  topWeakness: {
    key: 'kingAttack',
    label: 'Königssicherheit',
    score: 65,
    tip: DIM_MAP.get('kingAttack').tip
  },
  tips: [
    'Scanne deine Archiv- oder Chess.com/Lichess-Partien, damit Nemesis deine echten Schwachstellen ausnutzt.'
  ]
};

function computeTopWeakness(weights) {
  let bestKey = 'kingAttack';
  let bestScore = -1;
  for (const dim of WEAKNESS_DIMENSIONS) {
    const score = Number(weights[dim.key]) || 0;
    if (score > bestScore) {
      bestScore = score;
      bestKey = dim.key;
    }
  }
  const meta = DIM_MAP.get(bestKey) || WEAKNESS_DIMENSIONS[0];
  return {
    key: meta.key,
    label: meta.label,
    score: Math.max(0, bestScore),
    tip: meta.tip
  };
}

/**
 * Normalisiert und validiert ein Schwachstellen-Profil (für Engine, Buch & UI).
 */
export function normalizeWeaknessProfile(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_WEAKNESS_PROFILE,
      weights: { ...DEFAULT_WEAKNESS_PROFILE.weights },
      weakOpenings: [],
      bestOpenings: [],
      openingStats: [],
      phaseErrors: { ...DEFAULT_WEAKNESS_PROFILE.phaseErrors },
      topWeakness: { ...DEFAULT_WEAKNESS_PROFILE.topWeakness },
      tips: [...DEFAULT_WEAKNESS_PROFILE.tips]
    };
  }

  const rawW = raw.weights && typeof raw.weights === 'object' ? raw.weights : {};
  const defW = DEFAULT_WEAKNESS_PROFILE.weights;
  const weights = {
    kingAttack: clampWeight(rawW.kingAttack, defW.kingAttack),
    forks: clampWeight(rawW.forks, defW.forks),
    pins: clampWeight(rawW.pins, defW.pins),
    endgame: clampWeight(rawW.endgame, defW.endgame),
    queenPress: clampWeight(rawW.queenPress, defW.queenPress),
    chaos: clampWeight(rawW.chaos, defW.chaos)
  };

  const weakOpenings = [];
  const seenEco = new Set();
  if (Array.isArray(raw.weakOpenings)) {
    for (const item of raw.weakOpenings) {
      const code = typeof item === 'string'
        ? item.trim().toUpperCase()
        : (typeof item?.eco === 'string' ? item.eco.trim().toUpperCase() : '');
      if (ECO_RE.test(code) && !seenEco.has(code)) {
        seenEco.add(code);
        weakOpenings.push(code);
        if (weakOpenings.length >= 8) break;
      }
    }
  }

  const bestOpenings = Array.isArray(raw.bestOpenings) ? raw.bestOpenings.slice(0, 6) : [];
  const openingStats = Array.isArray(raw.openingStats) ? raw.openingStats.slice(0, 24) : [];
  const pe = raw.phaseErrors && typeof raw.phaseErrors === 'object' ? raw.phaseErrors : {};
  const phaseErrors = {
    opening: Math.max(0, Math.round(Number(pe.opening) || 0)),
    middlegame: Math.max(0, Math.round(Number(pe.middlegame) || 0)),
    endgame: Math.max(0, Math.round(Number(pe.endgame) || 0))
  };

  const gamesAnalyzed = Math.max(0, Math.round(Number(raw.gamesAnalyzed) || 0));
  const wins = Math.max(0, Math.round(Number(raw.wins) || 0));
  const draws = Math.max(0, Math.round(Number(raw.draws) || 0));
  const losses = Math.max(0, Math.round(Number(raw.losses) || 0));
  const winRatePct = gamesAnalyzed > 0
    ? Math.max(0, Math.min(100, Math.round(((wins + draws * 0.5) / gamesAnalyzed) * 100)))
    : 0;

  return {
    source: typeof raw.source === 'string' && raw.source.trim() ? raw.source.trim().slice(0, 24) : 'custom',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    gamesAnalyzed,
    wins,
    draws,
    losses,
    winRatePct,
    weights,
    weakOpenings,
    bestOpenings,
    openingStats,
    phaseErrors,
    topWeakness: computeTopWeakness(weights),
    tips: Array.isArray(raw.tips) && raw.tips.length > 0
      ? raw.tips.filter((t) => typeof t === 'string' && t.trim()).slice(0, 4)
      : [...DEFAULT_WEAKNESS_PROFILE.tips]
  };
}

/**
 * Extrahiert Header und bereinigte SAN-Züge aus einem PGN-String (ohne externe Abhängigkeiten).
 */
export function parsePgnSanMoves(pgn) {
  const headers = {};
  if (typeof pgn !== 'string' || !pgn.trim()) {
    return { headers, moves: [] };
  }

  const headerRe = /^\s*\[([A-Za-z0-9_]+)\s+"([^"]*)"\]/gm;
  let match;
  while ((match = headerRe.exec(pgn)) !== null) {
    headers[match[1]] = match[2];
  }

  // Body nach Header-Block abtrennen
  let body = pgn.replace(/^\s*\[[^\]]*\]\s*$/gm, ' ');
  // Kommentare {...} entfernen
  body = body.replace(/\{[^}]*\}/g, ' ');
  // Verschachtelte Varianten (...) schrittweise entfernen
  let prev;
  let guard = 0;
  do {
    prev = body;
    body = body.replace(/\([^()]*\)/g, ' ');
    guard += 1;
  } while (body !== prev && guard < 12);

  // Semikolon-Zeilenkommentare, Zugnummern & NAGs bereinigen
  body = body
    .replace(/;[^\n]*/g, ' ')
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.+/g, ' ');

  const rawTokens = body.split(/\s+/).filter(Boolean);
  const RESULT_TOKENS = new Set(['1-0', '0-1', '1/2-1/2', '*']);
  const moves = rawTokens
    .filter((tok) => !RESULT_TOKENS.has(tok))
    .map((tok) => tok.replace(/[!?]+$/g, ''))
    .filter((tok) => tok.length >= 2 && /^(O-O-O|O-O|0-0-0|0-0|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?[+#]?)$/.test(tok))
    .map((tok) => tok.replace(/^0-0-0/, 'O-O-O').replace(/^0-0/, 'O-O'));

  return { headers, moves };
}

function resolveUserSide(game, usernameLower) {
  if (!game || typeof game !== 'object') return null;
  const whiteName = String(game.white || game.whiteLabel || '').trim().toLowerCase();
  const blackName = String(game.black || game.blackLabel || '').trim().toLowerCase();

  if (usernameLower) {
    if (whiteName === usernameLower) return 'w';
    if (blackName === usernameLower) return 'b';
    if (whiteName.includes(usernameLower) && !blackName.includes(usernameLower)) return 'w';
    if (blackName.includes(usernameLower) && !whiteName.includes(usernameLower)) return 'b';
  }

  // Reine Arena-Partien standardmäßig überspringen
  if (game.source === 'arena') return null;

  // Lokale Partien aus dem Archiv erkennen
  if (game.source === 'play') {
    const wIsHuman = game.whiteModel === null || whiteName === 'du' || whiteName === 'spieler' || whiteName === 'weiß' || whiteName === 'weiss';
    const bIsHuman = game.blackModel === null || blackName === 'du' || blackName === 'spieler' || blackName === 'schwarz';
    if (wIsHuman && !bIsHuman) return 'w';
    if (bIsHuman && !wIsHuman) return 'b';
    if (game.whiteModel && !game.blackModel) return 'b';
    if (game.blackModel && !game.whiteModel) return 'w';
  }

  // Online-Importe ohne passenden Benutzernamen nicht blind auf Weiß zuordnen, falls User explizit angegeben
  if (usernameLower && game.pgn && !game.source) return null;

  return 'w';
}

function extractGameMoves(game, parsedPgn) {
  if (Array.isArray(game.moves) && game.moves.length > 0) {
    return game.moves
      .map((m) => (typeof m === 'string' ? m : (m?.san || '')))
      .filter(Boolean);
  }
  return parsedPgn.moves;
}

function outcomeForSide(resultRaw, userSide) {
  const res = String(resultRaw || '').trim();
  if (res === '1-0') return userSide === 'w' ? 'win' : 'loss';
  if (res === '0-1') return userSide === 'b' ? 'win' : 'loss';
  if (res === '1/2-1/2' || res === '½-½') return 'draw';
  return null;
}

function safeDetectOpening(sanMoves, detectOpeningFn) {
  if (typeof detectOpeningFn !== 'function' || sanMoves.length === 0) return null;
  try {
    const res = detectOpeningFn(sanMoves);
    if (res && typeof res === 'object') return res;
  } catch {
    // Versuche Objekt-Format { san } falls die Funktion das erwartet
    try {
      const res2 = detectOpeningFn(sanMoves.map((san) => ({ san })));
      if (res2 && typeof res2 === 'object') return res2;
    } catch { /* ignore */ }
  }
  return null;
}

function parseEcoFromUrl(url) {
  if (typeof url !== 'string' || !url) return '';
  const m = url.match(/openings\/([A-E]\d{2})/i);
  return m ? m[1].toUpperCase() : '';
}

function getGameOpening(game, parsedPgn, sanMoves, detectOpeningFn) {
  const detected = safeDetectOpening(sanMoves, detectOpeningFn);
  if (detected?.eco && ECO_RE.test(String(detected.eco).toUpperCase())) {
    return {
      eco: String(detected.eco).toUpperCase(),
      name: detected.name || game.opening || parsedPgn.headers.Opening || detected.eco
    };
  }
  const rawEco = String(game.eco || parsedPgn.headers.ECO || parseEcoFromUrl(parsedPgn.headers.ECOUrl) || '').trim().toUpperCase();
  const eco = ECO_RE.test(rawEco) ? rawEco : '';
  const name = String(game.opening || parsedPgn.headers.Opening || (eco ? `Eröffnung ${eco}` : '')).trim();
  if (!eco && !name) return null;
  return { eco, name: name || eco };
}

/**
 * Scannt archivierte lokale & importierte Online-Partien nach persönlichen Schwachstellen.
 */
export function analyzeGamesForWeaknesses(games = [], { username = '', detectOpeningFn = null } = {}) {
  const list = Array.isArray(games) ? games : [];
  const usernameLower = String(username || '').trim().toLowerCase();

  let gamesAnalyzed = 0;
  let wins = 0;
  let draws = 0;
  let losses = 0;

  const openingMap = new Map();
  const phaseErrors = { opening: 0, middlegame: 0, endgame: 0 };

  let fastLosses = 0;
  let mateLosses = 0;
  let lateLosses = 0;
  let oppChecksAgainstLoss = 0;
  let oppKnightHits = 0;
  let oppBishopRookHits = 0;
  let oppQueenHits = 0;
  let captureHeavyLosses = 0;
  let totalBlunders = 0;
  let totalMistakes = 0;

  for (const game of list) {
    if (!game || typeof game !== 'object') continue;
    const userSide = resolveUserSide(game, usernameLower);
    if (!userSide) continue;

    const parsedPgn = game.pgn ? parsePgnSanMoves(game.pgn) : { headers: {}, moves: [] };
    const resultRaw = game.result || parsedPgn.headers.Result || '';
    const outcome = outcomeForSide(resultRaw, userSide);
    if (!outcome) continue;

    const sanMoves = extractGameMoves(game, parsedPgn);
    const plyCount = Math.max(Number(game.plyCount) || 0, sanMoves.length);
    const reasonLower = String(game.reason || parsedPgn.headers.Termination || '').toLowerCase();

    gamesAnalyzed += 1;
    if (outcome === 'win') wins += 1;
    else if (outcome === 'draw') draws += 1;
    else losses += 1;

    // Eröffnung erfassen
    const op = getGameOpening(game, parsedPgn, sanMoves, detectOpeningFn);
    if (op) {
      const key = op.eco || op.name;
      let stat = openingMap.get(key);
      if (!stat) {
        stat = { eco: op.eco || '', name: op.name || key, games: 0, wins: 0, draws: 0, losses: 0, scorePct: 0 };
        openingMap.set(key, stat);
      }
      stat.games += 1;
      if (outcome === 'win') stat.wins += 1;
      else if (outcome === 'draw') stat.draws += 1;
      else stat.losses += 1;
    }

    // Fehlerzahlen aus Archiv / Review auswerten
    const counts = game.counts && typeof game.counts === 'object' ? game.counts : null;
    if (counts) {
      const b = Math.max(0, Number(counts.blunder) || 0);
      const m = Math.max(0, Number(counts.mistake) || 0);
      const miss = Math.max(0, Number(counts.miss) || 0);
      totalBlunders += b + miss;
      totalMistakes += m;
    }

    if (Array.isArray(game.mistakes) && game.mistakes.length > 0) {
      for (const mk of game.mistakes) {
        const ply = Number(mk?.ply) || 0;
        if (ply <= 20) phaseErrors.opening += 1;
        else if (ply <= 56) phaseErrors.middlegame += 1;
        else phaseErrors.endgame += 1;
      }
    } else if (outcome === 'loss' && plyCount > 0) {
      if (plyCount <= 24) phaseErrors.opening += 1;
      else if (plyCount <= 58) phaseErrors.middlegame += 1;
      else phaseErrors.endgame += 1;
    }

    if (outcome === 'loss') {
      if (plyCount > 0 && plyCount <= 44) fastLosses += 1;
      if (reasonLower.includes('matt') || reasonLower.includes('checkmate') || reasonLower.includes('mate')) mateLosses += 1;
      if (plyCount >= 60) lateLosses += 1;

      let captures = 0;
      let oppChecks = 0;
      for (let i = 0; i < sanMoves.length; i += 1) {
        const san = sanMoves[i];
        const moveColor = i % 2 === 0 ? 'w' : 'b';
        if (san.includes('x')) captures += 1;
        if (moveColor !== userSide) {
          const isCheck = san.includes('+') || san.includes('#');
          const isCap = san.includes('x');
          if (isCheck) oppChecks += 1;
          if (/^N/.test(san) && (isCap || isCheck)) oppKnightHits += 1;
          if (/^[BR]/.test(san) && (isCap || isCheck)) oppBishopRookHits += 1;
          if (/^Q/.test(san) && (isCap || isCheck)) oppQueenHits += 1;
        }
      }
      if (oppChecks >= 2) oppChecksAgainstLoss += 1;
      if (sanMoves.length >= 16 && (captures / sanMoves.length) >= 0.28) captureHeavyLosses += 1;
    }
  }

  if (gamesAnalyzed === 0) {
    return {
      ...DEFAULT_WEAKNESS_PROFILE,
      weights: { ...DEFAULT_WEAKNESS_PROFILE.weights },
      weakOpenings: [],
      bestOpenings: [],
      openingStats: [],
      phaseErrors: { ...DEFAULT_WEAKNESS_PROFILE.phaseErrors },
      topWeakness: { ...DEFAULT_WEAKNESS_PROFILE.topWeakness },
      tips: ['Keine passenden Spieler-Partien gefunden. Spiele eine Partie oder lade Partien von Chess.com/Lichess.']
    };
  }

  // Opening-Scores berechnen
  const openingStats = [...openingMap.values()].map((s) => ({
    ...s,
    scorePct: Math.round(((s.wins + s.draws * 0.5) / s.games) * 100)
  }));

  const weakSorted = [...openingStats]
    .filter((s) => s.losses > 0 || s.scorePct < 50)
    .sort((a, b) => a.scorePct - b.scorePct || b.losses - a.losses || b.games - a.games);

  const bestSorted = [...openingStats]
    .filter((s) => s.scorePct >= 50 && s.wins > 0)
    .sort((a, b) => b.scorePct - a.scorePct || b.wins - a.wins || b.games - a.games);

  const weakOpenings = [];
  const seenWeak = new Set();
  for (const op of weakSorted) {
    if (op.eco && ECO_RE.test(op.eco) && !seenWeak.has(op.eco)) {
      seenWeak.add(op.eco);
      weakOpenings.push(op.eco);
      if (weakOpenings.length >= 6) break;
    }
  }

  // Dimensionen 0..100 skalieren (auf Basis von Verlustmustern & Phasenfehlern)
  const lossDenom = Math.max(1, losses);
  const gDenom = Math.max(1, gamesAnalyzed);
  const baseLossRate = losses / gDenom;

  const kingRaw = 38
    + (fastLosses / lossDenom) * 34
    + (mateLosses / lossDenom) * 20
    + (oppChecksAgainstLoss / lossDenom) * 14
    + baseLossRate * 10;

  const forksRaw = 35
    + Math.min(1, oppKnightHits / (lossDenom * 2.2)) * 34
    + Math.min(1, (totalBlunders + totalMistakes) / (gDenom * 4)) * 22
    + (phaseErrors.middlegame / Math.max(1, phaseErrors.opening + phaseErrors.middlegame + phaseErrors.endgame)) * 10;

  const pinsRaw = 35
    + Math.min(1, oppBishopRookHits / (lossDenom * 3.0)) * 32
    + Math.min(1, phaseErrors.opening / Math.max(1, gDenom)) * 18
    + Math.min(1, totalMistakes / (gDenom * 3.5)) * 14;

  const endgameRaw = 34
    + (lateLosses / lossDenom) * 40
    + (phaseErrors.endgame / Math.max(1, phaseErrors.opening + phaseErrors.middlegame + phaseErrors.endgame)) * 26;

  const queenRaw = 35
    + Math.min(1, oppQueenHits / (lossDenom * 2.4)) * 36
    + (fastLosses / lossDenom) * 16
    + baseLossRate * 10;

  const chaosRaw = 36
    + (captureHeavyLosses / lossDenom) * 28
    + Math.min(1, totalBlunders / (gDenom * 2.5)) * 26
    + (baseLossRate * 12);

  const weights = {
    kingAttack: clampWeight(kingRaw),
    forks: clampWeight(forksRaw),
    pins: clampWeight(pinsRaw),
    endgame: clampWeight(endgameRaw),
    queenPress: clampWeight(queenRaw),
    chaos: clampWeight(chaosRaw)
  };

  const topWeakness = computeTopWeakness(weights);
  const tips = [topWeakness.tip];

  if (weakSorted[0]) {
    const w0 = weakSorted[0];
    tips.push(`Schwächste Eröffnung: ${w0.eco ? `${w0.eco} ` : ''}${w0.name} (${w0.scorePct}% aus ${w0.games} Partie${w0.games === 1 ? '' : 'n'}).`);
  }
  const phasePairs = [
    { key: 'opening', label: 'Eröffnung', val: phaseErrors.opening },
    { key: 'middlegame', label: 'Mittelspiel', val: phaseErrors.middlegame },
    { key: 'endgame', label: 'Endspiel', val: phaseErrors.endgame }
  ].sort((a, b) => b.val - a.val);
  if (phasePairs[0].val > 0) {
    tips.push(`Die meisten Verlustmuster liegen im ${phasePairs[0].label} (${phasePairs[0].val} Ereignisse).`);
  }
  if (totalBlunders > 0) {
    tips.push('Nutze „+ Als Trainer-Puzzles“, um deine größten Patzer gezielt zu wiederholen.');
  }

  return normalizeWeaknessProfile({
    source: 'scan',
    updatedAt: new Date().toISOString(),
    gamesAnalyzed,
    wins,
    draws,
    losses,
    weights,
    weakOpenings,
    bestOpenings: bestSorted.slice(0, 5),
    openingStats: [...openingStats].sort((a, b) => b.games - a.games || a.scorePct - b.scorePct).slice(0, 16),
    phaseErrors,
    topWeakness,
    tips
  });
}

/**
 * Extrahiert gespeicherte Fehler/Blunder aus archivierten Partien als Trainer-Puzzles.
 */
export function extractWeaknessPuzzles(games = [], { username = '', maxPuzzles = 8 } = {}) {
  const list = Array.isArray(games) ? games : [];
  const usernameLower = String(username || '').trim().toLowerCase();
  const candidates = [];

  for (const game of list) {
    if (!game || typeof game !== 'object' || !Array.isArray(game.mistakes)) continue;
    const userSide = resolveUserSide(game, usernameLower);
    if (!userSide) continue;

    for (const mk of game.mistakes) {
      if (!mk || typeof mk !== 'object') continue;
      const fenBefore = typeof mk.fenBefore === 'string' ? mk.fenBefore.trim() : '';
      const bestMove = typeof mk.bestMove === 'string' ? mk.bestMove.trim().toLowerCase() : '';
      if (!fenBefore || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(bestMove)) continue;
      const cls = String(mk.classification || '').toLowerCase();
      if (cls && !['blunder', 'miss', 'mistake', 'inaccuracy'].includes(cls)) continue;
      const cpLoss = Math.max(0, Math.round(Number(mk.cpLoss) || 0));
      const prio = cls === 'blunder' ? 3 : cls === 'miss' ? 2.5 : cls === 'mistake' ? 2 : 1;
      candidates.push({
        prio,
        cpLoss,
        fenBefore,
        bestMove,
        playedSan: mk.playedSan || '?',
        bestSan: mk.bestSan || bestMove,
        classification: cls || 'mistake',
        gameId: game.id || 'g'
      });
    }
  }

  candidates.sort((a, b) => b.prio - a.prio || b.cpLoss - a.cpLoss);

  const seenFen = new Set();
  const puzzles = [];
  for (const c of candidates) {
    if (seenFen.has(c.fenBefore)) continue;
    seenFen.add(c.fenBefore);
    const idSlug = `${c.gameId}-${c.bestMove}-${puzzles.length}`.replace(/[^a-zA-Z0-9_-]/g, '');
    puzzles.push({
      id: `weak-${idSlug}`,
      title: `Schwäche: ${c.playedSan} → ${c.bestSan}`,
      player: 'Aus deiner Partie',
      motif: c.cpLoss > 0 ? `Dein Fehler (${c.cpLoss} cp)` : 'Dein Fehler',
      fen: c.fenBefore,
      pvUci: [c.bestMove],
      custom: true,
      source: 'weakness'
    });
    if (puzzles.length >= Math.max(1, maxPuzzles)) break;
  }

  return puzzles;
}
