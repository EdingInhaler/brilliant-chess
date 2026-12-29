import { Chess } from 'chess.js';
import { OPENING_BOOK, SHARP_BOOK_LINES } from '../openings.js';
import { START_FEN, fenCorePrefix } from './utils.js';
import { probeCustomBook } from './polyglot.js';

let builtIndex = null;

function getBuiltBookIndex() {
  if (builtIndex) return builtIndex;
  const idx = new Map();
  const allLines = [
    ...OPENING_BOOK.map((e) => ({ ...e, sharp: Boolean(e.sharp), weight: e.weight || 4 })),
    ...SHARP_BOOK_LINES.map((e) => ({ ...e, sharp: true, weight: e.weight || 10 }))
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
      } else {
        list.set(uci, {
          move: uci,
          san: moved.san,
          from: moved.from,
          to: moved.to,
          promotion: moved.promotion || null,
          weight: entry.weight,
          sharp: entry.sharp,
          openingName: entry.name,
          eco: entry.eco
        });
      }
    }
  }
  builtIndex = idx;
  return idx;
}

/**
 * Wählt einen gewichteten Buchzug für die gegebene FEN (bevorzugt optionales book.json, sonst eingebautes Repertoire).
 */
export function pickBookMove(fen, { style = 'tal', rng = Math.random, bookPath = null } = {}) {
  const custom = probeCustomBook(fen, { bookPath, rng });
  if (custom) return custom;

  const map = getBuiltBookIndex().get(fenCorePrefix(fen));
  if (!map || map.size === 0) return null;

  const dubiousGambitEcos = new Set(['C33', 'C21', 'A52', 'B21']);
  const wildEcos = new Set(['C33', 'C21', 'A52', 'B21', 'C51', 'C57', 'D44']);
  const attackEcos = new Set(['B76', 'B89', 'B90', 'B96', 'C51', 'C57', 'C18', 'C13', 'E76', 'E97', 'D44']);
  const entries = [...map.values()].map((e) => {
    let w = e.weight;
    if (style === 'trickieless') {
      if (e.sharp) w *= 3.5;
      if (wildEcos.has(e.eco)) w = Math.round(w * 1.4);
    } else if (style === 'gambitless') {
      if (dubiousGambitEcos.has(e.eco) || wildEcos.has(e.eco)) w *= 5;
      else if (e.sharp) w *= 3;
    } else if (style === 'drawless') {
      if (dubiousGambitEcos.has(e.eco) || wildEcos.has(e.eco)) w = Math.max(1, Math.round(w * 0.15));
      else if (e.sharp) w = Math.max(1, Math.round(w * 0.5));
      else w = Math.round(w * 2.0);
    } else if (style === 'endgameless' || style === 'fortressless') {
      if (dubiousGambitEcos.has(e.eco)) w = Math.max(1, Math.round(w * 0.15));
      else if (e.sharp) w = Math.max(1, Math.round(w * 0.65));
      else w = Math.round(w * 1.6);
    } else if (style === 'crazy' || style === 'chaos') {
      if (e.sharp) w *= 4;
      if (wildEcos.has(e.eco)) w = Math.round(w * 1.6);
    } else if (style === 'aggressive') {
      if (dubiousGambitEcos.has(e.eco)) w = Math.max(1, Math.round(w * 0.5));
      else if (attackEcos.has(e.eco)) w *= 4;
      else if (e.sharp) w *= 3;
    } else if (style === 'architect') {
      if (dubiousGambitEcos.has(e.eco)) w = Math.max(1, Math.round(w * 0.25));
      else if (e.sharp) w *= 3;
    } else if (style === 'brilliant' || style === 'tal' || style === 'trap') {
      if (e.sharp) w *= 3;
    } else if (style === 'gm' || style === 'precise') {
      if (dubiousGambitEcos.has(e.eco)) w = Math.max(1, Math.round(w * 0.15));
      else if (e.sharp) w = Math.max(1, Math.round(w * 0.6));
      else w = Math.round(w * 1.4);
    }
    return { ...e, effWeight: w };
  });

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
