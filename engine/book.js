import { Chess } from 'chess.js';
import { OPENING_BOOK, SHARP_BOOK_LINES } from '../openings.js';
import { START_FEN, fenCorePrefix } from './utils.js';
import { probeCustomBook } from './polyglot.js';

let builtIndex = null;

function getBuiltBookIndex() {
  if (builtIndex) return builtIndex;
  const idx = new Map();
  const allLines = [
    ...OPENING_BOOK.map((e) => ({ ...e, sharp: Boolean(e.sharp), dirty: Boolean(e.dirty), weight: e.weight || 4 })),
    ...SHARP_BOOK_LINES.map((e) => ({ ...e, sharp: e.sharp !== false, dirty: Boolean(e.dirty), weight: e.weight || 10 }))
  ];

  for (const entry of allLines) {
    const tokens = String(entry.moves || '').trim().split(/\s+/).filter(Boolean);
    const chess = new Chess(START_FEN);
    for (const sanToken of tokens) {
      const key = fenCorePrefix(chess.fen());
      let moved;
      try {
        moved = chess.move(sanToken);
      } catch {
        break;
      }
      if (!moved) break;
      const uci = `${moved.from}${moved.to}${moved.promotion || ''}`;
      let list = idx.get(key);
      if (!list) {
        list = new Map();
        idx.set(key, list);
      }
      const prev = list.get(uci);
      if (prev) {
        prev.weight = Math.max(prev.weight, entry.weight);
        prev.sharp = prev.sharp || entry.sharp;
        prev.dirty = prev.dirty || entry.dirty;
      } else {
        list.set(uci, {
          move: uci,
          san: moved.san,
          from: moved.from,
          to: moved.to,
          promotion: moved.promotion || null,
          weight: entry.weight,
          sharp: entry.sharp,
          dirty: entry.dirty,
          openingName: entry.name,
          eco: entry.eco
        });
      }
    }
  }
  builtIndex = idx;
  return idx;
}

const DUBIOUS_GAMBIT_ECOS = new Set(['C33', 'C21', 'A52', 'B21', 'D08', 'C40']);
const WILD_ECOS = new Set(['C33', 'C21', 'A52', 'B21', 'C51', 'C57', 'D44', 'D08', 'C40']);
const ATTACK_ECOS = new Set(['B76', 'B89', 'B90', 'B96', 'C51', 'C57', 'C18', 'C13', 'E76', 'E97', 'D44']);

function computeStyleBookWeight(e, style, weaknessProfile = null) {
  let w = e.weight;
  if (style === 'nemesis') {
    const weakOpenings = Array.isArray(weaknessProfile?.weakOpenings)
      ? weaknessProfile.weakOpenings.map((code) => String(code || '').toUpperCase())
      : [];
    const eco = String(e.eco || '').toUpperCase();
    if (eco && weakOpenings.includes(eco)) {
      w *= 8;
    } else if (e.sharp) {
      const wk = weaknessProfile?.weights || {};
      const highSharp = (Number(wk.kingAttack) || 65) >= 60 || (Number(wk.chaos) || 60) >= 60;
      if (highSharp) w *= 2.5;
    }
  } else if (['sf19', 'sf18', 'sf17', 'sf16', 'sf15'].includes(style)) {
    if (e.dirty || DUBIOUS_GAMBIT_ECOS.has(e.eco)) w = Math.max(1, Math.round(w * 0.2));
    else if (style === 'sf15' && e.sharp) w *= 2.2;
    else if (!e.sharp) w = Math.round(w * 1.6);
  } else if (style === 'leela' || style === 'alphazero') {
    if (['D30', 'E00', 'E60', 'E97', 'C60', 'C78', 'B90', 'A15', 'A20'].includes(e.eco)) w *= 2.8;
    else if (e.sharp) w *= style === 'alphazero' ? 2.6 : 1.7;
    if (e.dirty) w = Math.max(1, Math.round(w * 0.35));
  } else if (style === 'maia') {
    if (['C50', 'C53', 'B20', 'C00', 'B10', 'D02', 'D06'].includes(e.eco)) w *= 2.8;
    else if (e.dirty || DUBIOUS_GAMBIT_ECOS.has(e.eco)) w = Math.max(1, Math.round(w * 0.35));
  } else if (style === 'torch' || style === 'berserk') {
    if (ATTACK_ECOS.has(e.eco)) w *= 3.0;
    else if (e.sharp) w *= 2.2;
  } else if (style === 'dragon' || style === 'obsidian') {
    if (e.dirty || DUBIOUS_GAMBIT_ECOS.has(e.eco)) w = Math.max(1, Math.round(w * 0.25));
    else if (e.sharp) w = Math.round(w * 1.4);
    else w = Math.round(w * 1.5);
  } else if (style === 'trickieless') {
    if (e.sharp) w *= 3.5;
    if (WILD_ECOS.has(e.eco)) w = Math.round(w * 1.4);
  } else if (style === 'dirtyless') {
    if (e.dirty) w *= 6;
    else if (DUBIOUS_GAMBIT_ECOS.has(e.eco) || WILD_ECOS.has(e.eco)) w *= 4.5;
    else if (e.sharp) w *= 2.8;
  } else if (style === 'gambitless') {
    if (DUBIOUS_GAMBIT_ECOS.has(e.eco) || WILD_ECOS.has(e.eco)) w *= 5;
    else if (e.sharp) w *= 3;
  } else if (style === 'drawless') {
    if (e.dirty || DUBIOUS_GAMBIT_ECOS.has(e.eco) || WILD_ECOS.has(e.eco)) w = Math.max(1, Math.round(w * 0.15));
    else if (e.sharp) w = Math.max(1, Math.round(w * 0.5));
    else w = Math.round(w * 2.0);
  } else if (style === 'endgameless' || style === 'fortressless') {
    if (e.dirty || DUBIOUS_GAMBIT_ECOS.has(e.eco)) w = Math.max(1, Math.round(w * 0.15));
    else if (e.sharp) w = Math.max(1, Math.round(w * 0.65));
    else w = Math.round(w * 1.6);
  } else if (style === 'checkless') {
    if (ATTACK_ECOS.has(e.eco)) w *= 3.5;
    else if (e.sharp) w *= 2.5;
  } else if (style === 'pawnless') {
    if (e.sharp) w *= 2.2;
    else w = Math.round(w * 1.3);
  } else if (style === 'tradeless') {
    if (e.sharp) w *= 2.8;
    if (WILD_ECOS.has(e.eco)) w = Math.round(w * 1.3);
  } else if (style === 'knightless') {
    if (['C57', 'C47', 'C46', 'C48', 'E61', 'E70', 'A52'].includes(e.eco)) w *= 3.0;
    else if (e.sharp) w *= 1.6;
  } else if (style === 'bishopless') {
    if (['B76', 'B70', 'E00', 'E20', 'C50', 'C53', 'C60', 'A07', 'E60'].includes(e.eco)) w *= 3.0;
    else if (e.sharp) w *= 1.6;
  } else if (style === 'speedless') {
    if (ATTACK_ECOS.has(e.eco)) w *= 3.8;
    else if (e.sharp) w *= 2.6;
  } else if (style === 'centerless') {
    if (['D06', 'D30', 'D85', 'C45', 'C60', 'C78', 'B54', 'E20', 'D15'].includes(e.eco)) w *= 3.0;
    else if (e.dirty || DUBIOUS_GAMBIT_ECOS.has(e.eco)) w = Math.max(1, Math.round(w * 0.4));
  } else if (style === 'queenless') {
    if (['B01', 'C18', 'C21', 'B21', 'C57'].includes(e.eco)) w *= 3.2;
    else if (e.sharp) w *= 2.0;
  } else if (style === 'loseless' || style === 'kingless' || style === 'randomless') {
    w = 1;
  } else if (style === 'crazy' || style === 'chaos') {
    if (e.sharp) w *= 4;
    if (WILD_ECOS.has(e.eco)) w = Math.round(w * 1.6);
  } else if (style === 'aggressive') {
    if (DUBIOUS_GAMBIT_ECOS.has(e.eco)) w = Math.max(1, Math.round(w * 0.5));
    else if (ATTACK_ECOS.has(e.eco)) w *= 4;
    else if (e.sharp) w *= 3;
  } else if (style === 'architect') {
    if (DUBIOUS_GAMBIT_ECOS.has(e.eco)) w = Math.max(1, Math.round(w * 0.25));
    else if (e.sharp) w *= 3;
  } else if (style === 'brilliant' || style === 'tal' || style === 'trap') {
    if (e.sharp) w *= 3;
  } else if (style === 'gm' || style === 'precise') {
    if (e.dirty || DUBIOUS_GAMBIT_ECOS.has(e.eco)) w = Math.max(1, Math.round(w * 0.15));
    else if (e.sharp) w = Math.max(1, Math.round(w * 0.6));
    else w = Math.round(w * 1.4);
  }
  return Math.max(1, w);
}

/**
 * Listet alle gewichteten Eröffnungsbuch-Züge für die gegebene FEN sortiert nach Gewicht auf.
 */
export function listBookMoves(fen, { style = 'brilliant', bookPath = null, weaknessProfile = null } = {}) {
  const map = getBuiltBookIndex().get(fenCorePrefix(fen));
  const combined = new Map();
  if (map) {
    for (const [uci, entry] of map.entries()) {
      combined.set(uci, { ...entry, effWeight: computeStyleBookWeight(entry, style, weaknessProfile) });
    }
  }
  const custom = probeCustomBook(fen, { bookPath, rng: () => 0 });
  if (custom && custom.move && !combined.has(custom.move)) {
    combined.set(custom.move, {
      ...custom,
      weight: 10,
      effWeight: 10
    });
  }
  if (combined.size === 0) return [];
  const arr = [...combined.values()].sort((a, b) => b.effWeight - a.effWeight);
  const total = arr.reduce((sum, e) => sum + e.effWeight, 0) || 1;
  return arr.map((e) => ({
    move: e.move,
    san: e.san,
    from: e.from,
    to: e.to,
    promotion: e.promotion || null,
    openingName: e.openingName || 'Eröffnungsbuch',
    eco: e.eco || '',
    sharp: Boolean(e.sharp),
    weight: e.effWeight,
    pct: Math.max(1, Math.round((e.effWeight / total) * 100))
  }));
}

/**
 * Wählt einen gewichteten Buchzug für die gegebene FEN (bevorzugt optionales book.json, sonst eingebautes Repertoire).
 */
export function pickBookMove(fen, { style = 'tal', rng = Math.random, bookPath = null, weaknessProfile = null } = {}) {
  const custom = probeCustomBook(fen, { bookPath, rng });
  if (custom) return custom;

  const map = getBuiltBookIndex().get(fenCorePrefix(fen));
  if (!map || map.size === 0) return null;

  const entries = [...map.values()].map((e) => ({ ...e, effWeight: computeStyleBookWeight(e, style, weaknessProfile) }));

  const total = entries.reduce((sum, e) => sum + e.effWeight, 0) || 1;
  let r = Math.max(0, Math.min(0.999999, rng())) * total;
  let picked = entries[0];
  for (const e of entries) {
    r -= e.effWeight;
    if (r <= 0) {
      picked = e;
      break;
    }
  }

  return {
    move: picked.move,
    san: picked.san,
    from: picked.from,
    to: picked.to,
    promotion: picked.promotion,
    openingName: picked.openingName,
    eco: picked.eco,
    sharp: picked.sharp,
    isBook: true
  };
}
