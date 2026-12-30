// Reine ESM-Logik für Figuren-Vorgabe (Odds/Handicap) & Daily Challenge — ohne Abhängigkeiten (Node & Browser).

const START_RANKS = [
  'rnbqkbnr',
  'pppppppp',
  '8',
  '8',
  '8',
  '8',
  'PPPPPPPP',
  'RNBQKBNR'
];

export const HANDICAP_PRESETS = {
  none: {
    id: 'none',
    label: 'Standard (kein Handicap)',
    shortLabel: 'Standard',
    removeSquares: { w: [], b: [] }
  },
  no_f_pawn: {
    id: 'no_f_pawn',
    label: 'Ohne f-Bauer (f7 / f2)',
    shortLabel: 'Ohne f-Bauer',
    removeSquares: { w: ['f2'], b: ['f7'] }
  },
  no_knight_b: {
    id: 'no_knight_b',
    label: 'Ohne Springer (b8 / b1)',
    shortLabel: 'Ohne Springer',
    removeSquares: { w: ['b1'], b: ['b8'] }
  },
  no_rook_a: {
    id: 'no_rook_a',
    label: 'Ohne Turm (a8 / a1)',
    shortLabel: 'Ohne Turm',
    removeSquares: { w: ['a1'], b: ['a8'] }
  },
  no_both_knights: {
    id: 'no_both_knights',
    label: 'Ohne beide Springer',
    shortLabel: 'Ohne 2 Springer',
    removeSquares: { w: ['b1', 'g1'], b: ['b8', 'g8'] }
  },
  no_queen: {
    id: 'no_queen',
    label: 'Ohne Dame (d8 / d1)',
    shortLabel: 'Ohne Dame',
    removeSquares: { w: ['d1'], b: ['d8'] }
  },
  random: {
    id: 'random',
    label: 'Zufalls-Vorgabe',
    shortLabel: 'Zufall',
    random: true
  }
};

const RANDOM_POOL = ['no_f_pawn', 'no_knight_b', 'no_rook_a', 'no_both_knights', 'no_queen'];

function expandRank(rankStr) {
  const cells = [];
  for (const ch of rankStr) {
    const n = Number(ch);
    if (Number.isInteger(n) && n >= 1 && n <= 8) {
      for (let i = 0; i < n; i += 1) cells.push(null);
    } else {
      cells.push(ch);
    }
  }
  return cells;
}

function compressRank(cells) {
  let out = '';
  let empty = 0;
  for (const cell of cells) {
    if (!cell) {
      empty += 1;
    } else {
      if (empty > 0) {
        out += String(empty);
        empty = 0;
      }
      out += cell;
    }
  }
  if (empty > 0) out += String(empty);
  return out || '8';
}

/**
 * Erzeugt eine Start-FEN mit Figuren-Vorgabe (Odds-Handicap) für die angegebene Seite.
 * Bereinigt Rochaderechte automatisch, falls ein Turm auf a1/h1/a8/h8 entfernt wurde.
 */
export function buildHandicapFen(presetId = 'none', handicapSide = 'b', rng = Math.random) {
  const side = handicapSide === 'w' ? 'w' : 'b';
  let resolvedId = typeof presetId === 'string' && Object.prototype.hasOwnProperty.call(HANDICAP_PRESETS, presetId)
    ? presetId
    : 'none';

  if (HANDICAP_PRESETS[resolvedId].random) {
    const r = Math.max(0, Math.min(0.999999, Number(rng?.()) || 0));
    resolvedId = RANDOM_POOL[Math.floor(r * RANDOM_POOL.length)];
  }

  const preset = HANDICAP_PRESETS[resolvedId] || HANDICAP_PRESETS.none;
  const removeSquares = [...(preset.removeSquares?.[side] || [])];
  const board = START_RANKS.map(expandRank);

  const removedSet = new Set(removeSquares.map((s) => s.toLowerCase()));
  for (const sq of removedSet) {
    const file = sq.charCodeAt(0) - 97;
    const rankNum = parseInt(sq[1], 10);
    const row = 8 - rankNum;
    if (row >= 0 && row < 8 && file >= 0 && file < 8) {
      board[row][file] = null;
    }
  }

  let castling = 'KQkq';
  if (removedSet.has('h1')) castling = castling.replace('K', '');
  if (removedSet.has('a1')) castling = castling.replace('Q', '');
  if (removedSet.has('h8')) castling = castling.replace('k', '');
  if (removedSet.has('a8')) castling = castling.replace('q', '');
  if (!castling) castling = '-';

  const placement = board.map(compressRank).join('/');
  const fen = `${placement} w ${castling} - 0 1`;

  return {
    id: resolvedId,
    label: preset.label,
    side,
    fen,
    removedSquares: [...removedSet]
  };
}

/**
 * Liefert das heutige Datum im kompakten YYYY-MM-DD Format.
 */
export function getTodayDateKey(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Deterministischer Index für das tägliche Rätsel (FNV-1a-Hash über YYYY-MM-DD).
 */
export function getDailyChallengeIndex(dateStr = null, totalCount = 20) {
  const count = Math.floor(Number(totalCount) || 0);
  if (count <= 0) return 0;
  const key = typeof dateStr === 'string' && dateStr.trim() ? dateStr.trim() : getTodayDateKey();
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % count;
}
