// Reine Turnier-Engine (ESM ohne Node-Abhängigkeiten — läuft im Browser & in Node.js)

export const TOURNAMENT_FORMATS = {
  swiss: {
    id: 'swiss',
    label: 'Schweizer System',
    icon: '🇨🇭',
    badge: '🇨🇭 Schweizer System',
    minPlayers: 4,
    defaultRounds: 4,
    description: 'Gleiche Punktzahl trifft aufeinander — keine Rückmatches, fairer Farbausgleich & Buchholz-/Sonneborn-Berger-Feinwertung.'
  },
  round_robin: {
    id: 'round_robin',
    label: 'Jeder gegen Jeden',
    icon: '🔄',
    badge: '🔄 Jeder gegen Jeden',
    minPlayers: 3,
    description: 'Liga-System (Berger-Kreisverfahren): jedes Modell spielt gegen jedes andere, optional mit Hin- und Rückrunde.'
  },
  knockout: {
    id: 'knockout',
    label: 'K.O.-System',
    icon: '🥊',
    badge: '🥊 K.O.-System',
    minPlayers: 2,
    description: 'Ausscheidungsbaum mit Freilosen, Tiebreak-Rematch bei Remis (Farbtausch) und finalem Armageddon für Schwarz.'
  },
  king_of_the_hill: {
    id: 'king_of_the_hill',
    label: 'King of the Hill',
    icon: '👑',
    badge: '👑 King of the Hill',
    minPlayers: 3,
    defaultRounds: 8,
    description: 'Der König bleibt bei Sieg oder Remis auf dem Thron. Wer den König besiegt, übernimmt Krone & Siegesserie.'
  },
  gauntlet: {
    id: 'gauntlet',
    label: 'Gauntlet (1 vs. Alle)',
    icon: '🎯',
    badge: '🎯 Gauntlet',
    minPlayers: 2,
    description: 'Ein gewähltes Fokus-Modell tritt nacheinander gegen alle anderen ausgewählten Teilnehmer an.'
  }
};

function clampInt(val, min, max, fallback) {
  const n = parseInt(val, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeParticipants(rawList) {
  const seen = new Set();
  const list = [];
  for (const item of Array.isArray(rawList) ? rawList : []) {
    const id = typeof item === 'string' ? item.trim() : String(item?.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    list.push({
      id,
      label: (typeof item === 'object' && item?.label) ? String(item.label) : id,
      accent: (typeof item === 'object' && item?.accent) ? String(item.accent) : '#81b64c',
      enginePath: (typeof item === 'object' && typeof item?.enginePath === 'string' && item.enginePath.trim()) ? item.enginePath.trim() : null,
      modelId: (typeof item === 'object' && typeof item?.modelId === 'string' && item.modelId.trim()) ? item.modelId.trim() : id
    });
  }
  return list;
}

function shuffleArray(arr, rng = Math.random) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function makePlayerRecord(p, seed) {
  return {
    id: p.id,
    label: p.label,
    accent: p.accent,
    enginePath: p.enginePath || null,
    modelId: p.modelId || p.id,
    seed,
    points: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    games: 0,
    whites: 0,
    blacks: 0,
    colorStreak: 0,
    lastColor: null,
    hadBye: false,
    opponents: [],
    results: [],
    eliminated: false,
    eliminatedRound: null,
    streak: 0,
    bestStreak: 0,
    reigns: 0,
    brilliants: 0
  };
}

function knockoutRoundLabel(slotCount, roundNum) {
  if (slotCount === 1) return 'Finale';
  if (slotCount === 2) return 'Halbfinale';
  if (slotCount === 4) return 'Viertelfinale';
  if (slotCount === 8) return 'Achtelfinale';
  return `Runde ${roundNum}`;
}

function buildSeedOrder(size) {
  let order = [0, 1];
  let cur = 2;
  while (cur < size) {
    cur *= 2;
    const next = [];
    for (const s of order) {
      next.push(s, cur - 1 - s);
    }
    order = next;
  }
  return order;
}

function chooseBalancedColors(pa, pb, fallbackFlip = false) {
  const diffA = (pa.whites || 0) - (pa.blacks || 0);
  const diffB = (pb.whites || 0) - (pb.blacks || 0);
  const aForceBlack = pa.lastColor === 'w' && pa.colorStreak >= 2;
  const aForceWhite = pa.lastColor === 'b' && pa.colorStreak >= 2;
  const bForceBlack = pb.lastColor === 'w' && pb.colorStreak >= 2;
  const bForceWhite = pb.lastColor === 'b' && pb.colorStreak >= 2;

  if (aForceBlack && !bForceBlack) return [pb.id, pa.id];
  if (bForceBlack && !aForceBlack) return [pa.id, pb.id];
  if (aForceWhite && !bForceWhite) return [pa.id, pb.id];
  if (bForceWhite && !aForceWhite) return [pb.id, pa.id];

  if (diffA !== diffB) {
    return diffA < diffB ? [pa.id, pb.id] : [pb.id, pa.id];
  }
  if (pa.lastColor && pb.lastColor && pa.lastColor !== pb.lastColor) {
    return pa.lastColor === 'b' ? [pa.id, pb.id] : [pb.id, pa.id];
  }
  return fallbackFlip ? [pb.id, pa.id] : [pa.id, pb.id];
}

function nextMatchId(t) {
  t._matchSeq = (t._matchSeq || 0) + 1;
  return `m-${t._matchSeq}`;
}

function computeTiebreakMaps(t) {
  const buchholz = new Map();
  const sb = new Map();
  for (const id of t.order) {
    const p = t.players[id];
    let bh = 0;
    let sonneborn = 0;
    for (const r of p.results) {
      if (!r.opponentId || !t.players[r.opponentId]) continue;
      const oppPts = t.players[r.opponentId].points;
      bh += oppPts;
      if (r.score === 1) sonneborn += oppPts;
      else if (r.score === 0.5) sonneborn += oppPts * 0.5;
    }
    buchholz.set(id, Math.round(bh * 100) / 100);
    sb.set(id, Math.round(sonneborn * 100) / 100);
  }
  return { buchholz, sb };
}

function countPriorMeetings(playerA, playerBId) {
  let count = 0;
  for (const opp of playerA.opponents) {
    if (opp === playerBId) count += 1;
  }
  return count;
}

function generateSwissPairings(t, roundNum) {
  const standings = getTournamentStandings(t);
  let pool = standings.map((s) => t.players[s.id]);
  const created = [];

  if (pool.length % 2 === 1) {
    // Freilos an punktniedrigsten Spieler ohne bisheriges Freilos
    let byeIdx = -1;
    for (let i = pool.length - 1; i >= 0; i--) {
      if (!pool[i].hadBye) {
        byeIdx = i;
        break;
      }
    }
    if (byeIdx === -1) byeIdx = pool.length - 1;
    const byePlayer = pool.splice(byeIdx, 1)[0];
    byePlayer.hadBye = true;
    byePlayer.points += 1;
    byePlayer.results.push({ opponentId: null, color: null, result: 'BYE', score: 1, round: roundNum });
    created.push({
      id: nextMatchId(t),
      round: roundNum,
      roundLabel: `Runde ${roundNum}`,
      slotIndex: Math.floor(pool.length / 2),
      whiteId: byePlayer.id,
      blackId: null,
      status: 'bye',
      result: '1-0',
      winnerId: byePlayer.id,
      reason: 'Freilos (+1.0)',
      startName: '',
      tiebreakOf: null,
      tiebreakAttempt: 0
    });
  }

  let pairs = null;
  if (roundNum === 1) {
    // Runde 1: obere Hälfte gegen untere Hälfte
    const half = pool.length / 2;
    pairs = [];
    for (let i = 0; i < half; i++) {
      pairs.push([pool[i], pool[half + i]]);
    }
  } else {
    let steps = 0;
    const maxSteps = 5000;
    const backtrack = (rem) => {
      if (rem.length === 0) return [];
      if (++steps > maxSteps) return null;
      const first = rem[0];
      for (let i = 1; i < rem.length; i++) {
        const opp = rem[i];
        if (countPriorMeetings(first, opp.id) > 0) continue;
        const rest = rem.slice(1, i).concat(rem.slice(i + 1));
        const sub = backtrack(rest);
        if (sub !== null) {
          return [[first, opp], ...sub];
        }
      }
      return null;
    };
    pairs = backtrack(pool);
    if (!pairs) {
      // Fallback: gierig mit minimaler Anzahl bisheriger Begegnungen
      const rem = [...pool];
      pairs = [];
      while (rem.length >= 2) {
        const first = rem.shift();
        let bestIdx = 0;
        let bestMeetings = Infinity;
        for (let i = 0; i < rem.length; i++) {
          const m = countPriorMeetings(first, rem[i].id);
          if (m < bestMeetings) {
            bestMeetings = m;
            bestIdx = i;
          }
        }
        const opp = rem.splice(bestIdx, 1)[0];
        pairs.push([first, opp]);
      }
    }
  }

  pairs.forEach(([pa, pb], idx) => {
    const [wId, bId] = chooseBalancedColors(pa, pb, idx % 2 === 1);
    created.unshift({
      id: nextMatchId(t),
      round: roundNum,
      roundLabel: `Runde ${roundNum}`,
      slotIndex: idx,
      whiteId: wId,
      blackId: bId,
      status: 'pending',
      result: null,
      winnerId: null,
      reason: '',
      startName: '',
      tiebreakOf: null,
      tiebreakAttempt: 0
    });
  });

  // Nach slotIndex aufsteigend sortieren
  created.sort((a, b) => a.slotIndex - b.slotIndex);
  t.matches.push(...created);
}

function generateRoundRobinMatches(t, doubleRound) {
  const arr = [...t.order];
  if (arr.length % 2 === 1) arr.push('__BYE__');
  const numTeams = arr.length;
  const numRounds = numTeams - 1;
  const half = numTeams / 2;
  const rot = [...arr];
  const leg1 = [];

  for (let r = 0; r < numRounds; r++) {
    let slot = 0;
    for (let i = 0; i < half; i++) {
      let p1 = rot[i];
      let p2 = rot[numTeams - 1 - i];
      if (p1 === '__BYE__' || p2 === '__BYE__') continue;
      if (i === 0 && r % 2 === 1) [p1, p2] = [p2, p1];
      else if (i > 0 && i % 2 === 1) [p1, p2] = [p2, p1];
      leg1.push({
        id: nextMatchId(t),
        round: r + 1,
        roundLabel: doubleRound ? `Hinrunde R${r + 1}` : `Runde ${r + 1}`,
        slotIndex: slot++,
        whiteId: p1,
        blackId: p2,
        status: 'pending',
        result: null,
        winnerId: null,
        reason: '',
        startName: '',
        tiebreakOf: null,
        tiebreakAttempt: 0
      });
    }
    // Berger-Rotation: Index 0 bleibt fix
    const last = rot.pop();
    rot.splice(1, 0, last);
  }

  t.matches.push(...leg1);
  if (doubleRound) {
    for (const m of leg1) {
      t.matches.push({
        id: nextMatchId(t),
        round: m.round + numRounds,
        roundLabel: `Rückrunde R${m.round}`,
        slotIndex: m.slotIndex,
        whiteId: m.blackId,
        blackId: m.whiteId,
        status: 'pending',
        result: null,
        winnerId: null,
        reason: '',
        startName: '',
        tiebreakOf: null,
        tiebreakAttempt: 0
      });
    }
    t.totalRounds = numRounds * 2;
  } else {
    t.totalRounds = numRounds;
  }
}

function generateKnockoutRound(t, contestantIds, roundNum) {
  const slots = Math.floor(contestantIds.length / 2);
  const label = knockoutRoundLabel(slots, roundNum);
  for (let i = 0; i < slots; i++) {
    const a = contestantIds[2 * i];
    const b = contestantIds[2 * i + 1];
    if (a && !b) {
      t.matches.push({
        id: nextMatchId(t),
        round: roundNum,
        roundLabel: label,
        slotIndex: i,
        whiteId: a,
        blackId: null,
        status: 'bye',
        result: '1-0',
        winnerId: a,
        reason: 'Freilos',
        startName: '',
        tiebreakOf: null,
        tiebreakAttempt: 0
      });
    } else if (!a && b) {
      t.matches.push({
        id: nextMatchId(t),
        round: roundNum,
        roundLabel: label,
        slotIndex: i,
        whiteId: b,
        blackId: null,
        status: 'bye',
        result: '1-0',
        winnerId: b,
        reason: 'Freilos',
        startName: '',
        tiebreakOf: null,
        tiebreakAttempt: 0
      });
    } else if (a && b) {
      const [wId, bId] = chooseBalancedColors(t.players[a], t.players[b], i % 2 === 1);
      t.matches.push({
        id: nextMatchId(t),
        round: roundNum,
        roundLabel: label,
        slotIndex: i,
        whiteId: wId,
        blackId: bId,
        status: 'pending',
        result: null,
        winnerId: null,
        reason: '',
        startName: '',
        tiebreakOf: null,
        tiebreakAttempt: 0
      });
    }
  }
}

function generateGauntletMatches(t, focusId, doubleRound) {
  const opponents = t.order.filter((id) => id !== focusId);
  let r = 1;
  opponents.forEach((oppId, idx) => {
    const focusWhite = doubleRound ? true : (idx % 2 === 0);
    t.matches.push({
      id: nextMatchId(t),
      round: r++,
      roundLabel: `Partie ${idx + 1}`,
      slotIndex: 0,
      whiteId: focusWhite ? focusId : oppId,
      blackId: focusWhite ? oppId : focusId,
      status: 'pending',
      result: null,
      winnerId: null,
      reason: '',
      startName: '',
      tiebreakOf: null,
      tiebreakAttempt: 0
    });
  });
  if (doubleRound) {
    opponents.forEach((oppId, idx) => {
      t.matches.push({
        id: nextMatchId(t),
        round: r++,
        roundLabel: `Rückspiel ${idx + 1}`,
        slotIndex: 0,
        whiteId: oppId,
        blackId: focusId,
        status: 'pending',
        result: null,
        winnerId: null,
        reason: '',
        startName: '',
        tiebreakOf: null,
        tiebreakAttempt: 0
      });
    });
  }
  t.totalRounds = r - 1;
}

/**
 * Erstellt ein neues Turnier in einem der 5 unterstützten Formate.
 */
export function createTournament({
  format = 'swiss',
  participants = [],
  rounds = null,
  doubleRound = false,
  focusId = null,
  maxTiebreaks = 2,
  shuffle = false,
  rng = Math.random
} = {}) {
  const fmt = TOURNAMENT_FORMATS[format];
  if (!fmt) {
    throw new Error(`Unbekanntes Turnierformat: ${format}`);
  }
  let list = normalizeParticipants(participants);
  if (list.length < fmt.minPlayers) {
    throw new Error(`${fmt.label} benötigt mindestens ${fmt.minPlayers} Modelle (aktuell ${list.length}).`);
  }
  if (shuffle) {
    list = shuffleArray(list, rng);
  }

  const players = {};
  const order = [];
  list.forEach((p, idx) => {
    players[p.id] = makePlayerRecord(p, idx + 1);
    order.push(p.id);
  });

  const t = {
    id: `t-${Date.now()}-${Math.floor(rng() * 10000)}`,
    format,
    label: fmt.label,
    badge: fmt.badge,
    status: 'running',
    currentRound: 1,
    totalRounds: 1,
    doubleRound: Boolean(doubleRound),
    maxTiebreaks: clampInt(maxTiebreaks, 0, 5, 2),
    focusId: null,
    championId: null,
    order,
    players,
    matches: [],
    koth: null,
    _matchSeq: 0
  };

  if (format === 'swiss') {
    const n = order.length;
    const maxSwiss = n % 2 === 0 ? Math.max(1, n - 1) : n;
    t.totalRounds = clampInt(rounds, 1, maxSwiss, Math.min(fmt.defaultRounds || 4, maxSwiss));
    generateSwissPairings(t, 1);
  } else if (format === 'round_robin') {
    generateRoundRobinMatches(t, Boolean(doubleRound));
  } else if (format === 'knockout') {
    const bracketSize = 2 ** Math.ceil(Math.log2(order.length));
    t.totalRounds = Math.round(Math.log2(bracketSize));
    const seedOrder = buildSeedOrder(bracketSize);
    const seededIds = seedOrder.map((idx) => (idx < order.length ? order[idx] : null));
    generateKnockoutRound(t, seededIds, 1);
  } else if (format === 'king_of_the_hill') {
    const targetGames = clampInt(rounds, 1, 40, fmt.defaultRounds || 8);
    t.totalRounds = targetGames;
    const kingId = order[0];
    const challengerId = order[1];
    players[kingId].reigns = 1;
    t.koth = {
      kingId,
      queue: order.slice(2),
      gamesPlayed: 0,
      targetGames,
      kingColor: 'w'
    };
    t.matches.push({
      id: nextMatchId(t),
      round: 1,
      roundLabel: 'Duell 1',
      slotIndex: 0,
      whiteId: kingId,
      blackId: challengerId,
      status: 'pending',
      result: null,
      winnerId: null,
      reason: '',
      startName: '',
      tiebreakOf: null,
      tiebreakAttempt: 0
    });
  } else if (format === 'gauntlet') {
    const resolvedFocus = (focusId && players[focusId]) ? focusId : order[0];
    t.focusId = resolvedFocus;
    generateGauntletMatches(t, resolvedFocus, Boolean(doubleRound));
  }

  return t;
}

export function getNextPendingMatch(t) {
  if (!t || !Array.isArray(t.matches) || t.status === 'finished') return null;
  return t.matches.find((m) => m.status === 'pending') || null;
}

export function getNextPendingMatches(t, maxCount = 1, { allowSamePlayerParallel } = {}) {
  if (!t || !Array.isArray(t.matches) || t.status === 'finished') return [];
  const limit = Math.max(1, Math.floor(Number(maxCount) || 1));
  const pending = t.matches.filter((m) => m.status === 'pending');
  if (pending.length === 0) return [];

  const busyPlayers = new Set();
  for (const m of t.matches) {
    if (m.status === 'running') {
      if (m.whiteId) busyPlayers.add(m.whiteId);
      if (m.blackId) busyPlayers.add(m.blackId);
    }
  }

  const selected = [];
  const selectedIds = new Set();

  // Pass 1: disjunkte Spieler bevorzugen (kein Modell spielt gleichzeitig doppelt, wenn möglich)
  for (const m of pending) {
    if (selected.length >= limit) break;
    if (!m.blackId) continue;
    if (!busyPlayers.has(m.whiteId) && !busyPlayers.has(m.blackId)) {
      selected.push(m);
      selectedIds.add(m.id);
      busyPlayers.add(m.whiteId);
      busyPlayers.add(m.blackId);
    }
  }

  // Pass 2: Bei festem Spielplan (Liga / Gauntlet) verbleibende freie Bretter auffüllen
  const canOverlap = typeof allowSamePlayerParallel === 'boolean'
    ? allowSamePlayerParallel
    : (t.format === 'round_robin' || t.format === 'gauntlet');
  if (canOverlap && selected.length < limit) {
    for (const m of pending) {
      if (selected.length >= limit) break;
      if (selectedIds.has(m.id) || !m.blackId) continue;
      selected.push(m);
      selectedIds.add(m.id);
    }
  }

  return selected;
}

export function markMatchRunning(t, matchId) {
  if (!t || !Array.isArray(t.matches)) return null;
  const m = t.matches.find((item) => item.id === matchId);
  if (m && m.status === 'pending') {
    m.status = 'running';
  }
  return m || null;
}

function updatePlayerColor(p, color) {
  if (color === 'w') p.whites += 1;
  else if (color === 'b') p.blacks += 1;
  if (p.lastColor === color) {
    p.colorStreak += 1;
  } else {
    p.lastColor = color;
    p.colorStreak = 1;
  }
}

export function recordTournamentMatchResult(t, matchId, result, { reason = '', startName = '', whiteBrilliants = 0, blackBrilliants = 0, plies = 0, archiveId = null } = {}) {
  if (!t || !Array.isArray(t.matches)) return t;
  const match = t.matches.find((m) => m.id === matchId);
  if (!match || match.status === 'done' || match.status === 'bye') return t;
  if (!['1-0', '0-1', '1/2-1/2'].includes(result)) {
    throw new Error(`Ungültiges Ergebnis: ${result}`);
  }

  const pw = t.players[match.whiteId];
  const pb = t.players[match.blackId];
  if (!pw || !pb) return t;

  const wBril = Math.max(0, Number(whiteBrilliants) || 0);
  const bBril = Math.max(0, Number(blackBrilliants) || 0);
  match.status = 'done';
  match.result = result;
  match.reason = reason || '';
  match.startName = startName || '';
  match.whiteBrilliants = wBril;
  match.blackBrilliants = bBril;
  match.plies = Math.max(0, Number(plies) || 0);
  match.archiveId = archiveId || null;

  pw.brilliants = (pw.brilliants || 0) + wBril;
  pb.brilliants = (pb.brilliants || 0) + bBril;
  pw.games += 1;
  pb.games += 1;
  pw.opponents.push(pb.id);
  pb.opponents.push(pw.id);
  updatePlayerColor(pw, 'w');
  updatePlayerColor(pb, 'b');

  if (result === '1-0') {
    pw.points += 1;
    pw.wins += 1;
    pb.losses += 1;
    match.winnerId = pw.id;
    pw.results.push({ opponentId: pb.id, color: 'w', result: 'W', score: 1, round: match.round });
    pb.results.push({ opponentId: pw.id, color: 'b', result: 'L', score: 0, round: match.round });
  } else if (result === '0-1') {
    pb.points += 1;
    pb.wins += 1;
    pw.losses += 1;
    match.winnerId = pb.id;
    pw.results.push({ opponentId: pb.id, color: 'w', result: 'L', score: 0, round: match.round });
    pb.results.push({ opponentId: pw.id, color: 'b', result: 'W', score: 1, round: match.round });
  } else {
    pw.points += 0.5;
    pb.points += 0.5;
    pw.draws += 1;
    pb.draws += 1;
    match.winnerId = null;
    pw.results.push({ opponentId: pb.id, color: 'w', result: 'D', score: 0.5, round: match.round });
    pb.results.push({ opponentId: pw.id, color: 'b', result: 'D', score: 0.5, round: match.round });
  }

  if (t.format === 'swiss') {
    const roundDone = t.matches
      .filter((m) => m.round === t.currentRound)
      .every((m) => m.status === 'done' || m.status === 'bye');
    if (roundDone) {
      if (t.currentRound < t.totalRounds) {
        t.currentRound += 1;
        generateSwissPairings(t, t.currentRound);
      } else {
        t.status = 'finished';
        const standings = getTournamentStandings(t);
        t.championId = standings[0]?.id || null;
      }
    }
  } else if (t.format === 'round_robin' || t.format === 'gauntlet') {
    const open = t.matches.filter((m) => m.status === 'pending' || m.status === 'running');
    if (open.length > 0) {
      t.currentRound = Math.min(...open.map((m) => m.round));
    } else {
      t.status = 'finished';
      const standings = getTournamentStandings(t);
      t.championId = standings[0]?.id || null;
    }
  } else if (t.format === 'knockout') {
    if (result === '1/2-1/2') {
      if ((match.tiebreakAttempt || 0) < t.maxTiebreaks) {
        const nextAttempt = (match.tiebreakAttempt || 0) + 1;
        const baseLabel = knockoutRoundLabel(
          new Set(t.matches.filter((m) => m.round === match.round).map((m) => m.slotIndex)).size,
          match.round
        );
        t.matches.push({
          id: nextMatchId(t),
          round: match.round,
          roundLabel: `${baseLabel} (TB ${nextAttempt})`,
          slotIndex: match.slotIndex,
          whiteId: match.blackId,
          blackId: match.whiteId,
          status: 'pending',
          result: null,
          winnerId: null,
          reason: '',
          startName: '',
          tiebreakOf: match.id,
          tiebreakAttempt: nextAttempt
        });
        return t;
      }
      // Nach maxTiebreaks: Schwarz gewinnt per Armageddon
      match.winnerId = match.blackId;
      match.reason = reason ? `${reason} · Armageddon-Sieg Schwarz` : 'Armageddon-Sieg Schwarz';
    }
    const loserId = match.winnerId === match.whiteId ? match.blackId : match.whiteId;
    if (t.players[loserId]) {
      t.players[loserId].eliminated = true;
      t.players[loserId].eliminatedRound = match.round;
    }
    const roundMatches = t.matches.filter((m) => m.round === match.round);
    const hasOpen = roundMatches.some((m) => m.status === 'pending' || m.status === 'running');
    if (!hasOpen) {
      const slotMap = new Map();
      for (const rm of roundMatches) {
        if (rm.winnerId) slotMap.set(rm.slotIndex, rm.winnerId);
      }
      const slots = [...slotMap.keys()].sort((a, b) => a - b);
      const winners = slots.map((s) => slotMap.get(s));
      if (winners.length <= 1) {
        t.status = 'finished';
        t.championId = winners[0] || null;
      } else {
        t.currentRound += 1;
        generateKnockoutRound(t, winners, t.currentRound);
      }
    }
  } else if (t.format === 'king_of_the_hill' && t.koth) {
    const k = t.koth;
    const oldKingId = k.kingId;
    const challengerId = match.whiteId === oldKingId ? match.blackId : match.whiteId;
    const oldKing = t.players[oldKingId];
    const challenger = t.players[challengerId];

    if (match.winnerId === challengerId) {
      oldKing.streak = 0;
      k.queue.push(oldKingId);
      k.kingId = challengerId;
      challenger.reigns += 1;
      challenger.streak = 1;
      challenger.bestStreak = Math.max(challenger.bestStreak, challenger.streak);
    } else {
      challenger.streak = 0;
      k.queue.push(challengerId);
      oldKing.streak += 1;
      oldKing.bestStreak = Math.max(oldKing.bestStreak, oldKing.streak);
    }
    k.gamesPlayed += 1;
    if (k.gamesPlayed < k.targetGames && k.queue.length > 0) {
      const nextChallenger = k.queue.shift();
      k.kingColor = k.kingColor === 'w' ? 'b' : 'w';
      t.currentRound = k.gamesPlayed + 1;
      t.matches.push({
        id: nextMatchId(t),
        round: t.currentRound,
        roundLabel: `Duell ${t.currentRound}`,
        slotIndex: 0,
        whiteId: k.kingColor === 'w' ? k.kingId : nextChallenger,
        blackId: k.kingColor === 'w' ? nextChallenger : k.kingId,
        status: 'pending',
        result: null,
        winnerId: null,
        reason: '',
        startName: '',
        tiebreakOf: null,
        tiebreakAttempt: 0
      });
    } else {
      t.status = 'finished';
      const standings = getTournamentStandings(t);
      t.championId = standings[0]?.id || k.kingId;
    }
  }

  return t;
}

export function getTournamentStandings(t) {
  if (!t || !t.players) return [];
  const { buchholz, sb } = computeTiebreakMaps(t);
  const rows = t.order.map((id) => {
    const p = t.players[id];
    const scorePct = p.games > 0 ? Math.round((p.points / p.games) * 1000) / 10 : 0;
    const perfElo = p.games > 0
      ? Math.round(1500 + Math.max(-400, Math.min(400, ((p.points / p.games) - 0.5) * 600)))
      : 1500;
    return {
      ...p,
      enginePath: p.enginePath || null,
      modelId: p.modelId || p.id,
      buchholz: buchholz.get(id) || 0,
      sonnebornBerger: sb.get(id) || 0,
      scorePct,
      perfElo,
      isCurrentKing: Boolean(t.koth && t.koth.kingId === id)
    };
  });

  rows.sort((a, b) => {
    if (t.format === 'swiss') {
      if (b.points !== a.points) return b.points - a.points;
      if (b.buchholz !== a.buchholz) return b.buchholz - a.buchholz;
      if (b.sonnebornBerger !== a.sonnebornBerger) return b.sonnebornBerger - a.sonnebornBerger;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.seed - b.seed;
    }
    if (t.format === 'knockout') {
      if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
      const ar = a.eliminatedRound || 999;
      const br = b.eliminatedRound || 999;
      if (br !== ar) return br - ar;
      if (b.points !== a.points) return b.points - a.points;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.seed - b.seed;
    }
    if (t.format === 'king_of_the_hill') {
      if (b.points !== a.points) return b.points - a.points;
      if (b.bestStreak !== a.bestStreak) return b.bestStreak - a.bestStreak;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.seed - b.seed;
    }
    // round_robin / gauntlet
    if (b.points !== a.points) return b.points - a.points;
    if (b.sonnebornBerger !== a.sonnebornBerger) return b.sonnebornBerger - a.sonnebornBerger;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return a.seed - b.seed;
  });

  return rows;
}

export function getTournamentProgress(t) {
  if (!t) {
    return { played: 0, total: 0, running: 0, currentRound: 0, totalRounds: 0, finished: false, leader: null, champion: null };
  }
  const realMatches = t.matches.filter((m) => m.status !== 'bye');
  const played = realMatches.filter((m) => m.status === 'done').length;
  const running = realMatches.filter((m) => m.status === 'running').length;
  const total = t.format === 'swiss'
    ? Math.max(realMatches.length, Math.floor(t.order.length / 2) * t.totalRounds)
    : t.format === 'king_of_the_hill'
      ? (t.koth?.targetGames || t.totalRounds)
      : realMatches.length;
  const standings = getTournamentStandings(t);
  return {
    played,
    total,
    running,
    currentRound: t.currentRound,
    totalRounds: t.totalRounds,
    finished: t.status === 'finished',
    leader: standings[0] || null,
    champion: t.championId ? t.players[t.championId] || null : null
  };
}

/**
 * Erstellt eine nach aktuellem Stand sortierte Kreuztabelle (Paarungs-Matrix).
 */
export function buildTournamentCrosstable(t) {
  if (!t || !t.players) return { players: [], matrix: {} };
  const standings = getTournamentStandings(t);
  const players = standings.map((r) => ({
    id: r.id,
    label: r.label,
    accent: r.accent || '#81b64c',
    points: r.points || 0,
    games: r.games || 0,
    brilliants: r.brilliants || 0
  }));
  const matrix = {};
  for (const p of players) {
    matrix[p.id] = {};
    for (const q of players) {
      matrix[p.id][q.id] = { wins: 0, draws: 0, losses: 0, games: 0, points: 0 };
    }
  }
  for (const m of t.matches || []) {
    if (m.status !== 'done' || !m.whiteId || !m.blackId) continue;
    const wCell = matrix[m.whiteId]?.[m.blackId];
    const bCell = matrix[m.blackId]?.[m.whiteId];
    if (!wCell || !bCell) continue;
    wCell.games += 1;
    bCell.games += 1;
    if (m.result === '1-0') {
      wCell.wins += 1;
      wCell.points += 1;
      bCell.losses += 1;
    } else if (m.result === '0-1') {
      bCell.wins += 1;
      bCell.points += 1;
      wCell.losses += 1;
    } else {
      wCell.draws += 1;
      bCell.draws += 1;
      wCell.points += 0.5;
      bCell.points += 0.5;
    }
  }
  return { players, matrix };
}

/**
 * Berechnet Turnier-Highlights (Podium, Entscheidungsquote, Brillant-König, schnellster Sieg, längste Schlacht).
 */
export function getTournamentHighlights(t) {
  if (!t || !t.players) {
    return {
      totalGames: 0,
      decisiveGames: 0,
      drawGames: 0,
      decisivePct: 0,
      totalBrilliants: 0,
      brilliantKing: null,
      fastestWin: null,
      longestGame: null,
      podium: []
    };
  }
  const doneMatches = (t.matches || []).filter((m) => m.status === 'done' && m.whiteId && m.blackId);
  const totalGames = doneMatches.length;
  const drawGames = doneMatches.filter((m) => m.result === '1/2-1/2').length;
  const decisiveGames = totalGames - drawGames;
  const decisivePct = totalGames > 0 ? Math.round((decisiveGames / totalGames) * 100) : 0;

  const standings = getTournamentStandings(t);
  const totalBrilliants = standings.reduce((sum, p) => sum + (p.brilliants || 0), 0);
  const sortedByBril = [...standings].sort((a, b) => (b.brilliants || 0) - (a.brilliants || 0) || b.points - a.points);
  const brilliantKing = (sortedByBril[0] && (sortedByBril[0].brilliants || 0) > 0)
    ? { id: sortedByBril[0].id, label: sortedByBril[0].label, brilliants: sortedByBril[0].brilliants }
    : null;

  let fastestWin = null;
  let longestGame = null;
  for (const m of doneMatches) {
    const plies = Number(m.plies) || 0;
    if (plies <= 0) continue;
    const wLabel = t.players[m.whiteId]?.label || m.whiteId;
    const bLabel = t.players[m.blackId]?.label || m.blackId;
    if (m.result === '1-0' || m.result === '0-1') {
      if (!fastestWin || plies < fastestWin.plies) {
        fastestWin = {
          matchId: m.id,
          archiveId: m.archiveId || null,
          whiteLabel: wLabel,
          blackLabel: bLabel,
          winnerLabel: m.result === '1-0' ? wLabel : bLabel,
          result: m.result,
          plies
        };
      }
    }
    if (!longestGame || plies > longestGame.plies) {
      longestGame = {
        matchId: m.id,
        archiveId: m.archiveId || null,
        whiteLabel: wLabel,
        blackLabel: bLabel,
        result: m.result,
        plies
      };
    }
  }

  return {
    totalGames,
    decisiveGames,
    drawGames,
    decisivePct,
    totalBrilliants,
    brilliantKing,
    fastestWin,
    longestGame,
    podium: standings.slice(0, 3)
  };
}
