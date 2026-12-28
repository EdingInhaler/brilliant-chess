import fs from 'fs';
import path from 'path';
import { Chess } from 'chess.js';
import { PROJECT_ROOT, fenCorePrefix, parseUciMove } from './utils.js';

let cachedBookPath = null;
let cachedBookMtime = 0;
let cachedJsonBook = null;

/**
 * Dekodiert einen 16-Bit Polyglot-Zug in UCI-Notation (inkl. Rochade-Mapping).
 * Hinweis: Für externe .bin-Dateien kann später eine verifizierte 781-Zobrist-Tabelle ergänzt werden.
 */
export function decodePolyglotMove(raw, fen = null) {
  const toFile = raw & 0x7;
  const toRank = (raw >> 3) & 0x7;
  const fromFile = (raw >> 6) & 0x7;
  const fromRank = (raw >> 9) & 0x7;
  const promoIdx = (raw >> 12) & 0x7;
  const promos = ['', 'n', 'b', 'r', 'q'];
  let from = `${String.fromCharCode(97 + fromFile)}${fromRank + 1}`;
  let to = `${String.fromCharCode(97 + toFile)}${toRank + 1}`;
  const promo = promos[promoIdx] || '';

  // Polyglot kodiert Rochaden als König-auf-Turm
  if (fen) {
    try {
      const piece = new Chess(fen).get(from);
      if (piece?.type === 'k') {
        if (from === 'e1' && to === 'h1') to = 'g1';
        else if (from === 'e1' && to === 'a1') to = 'c1';
        else if (from === 'e8' && to === 'h8') to = 'g8';
        else if (from === 'e8' && to === 'a8') to = 'c8';
      }
    } catch {
      // ignore
    }
  }
  return `${from}${to}${promo}`;
}

function loadCustomJsonBook(bookPath) {
  try {
    const stat = fs.statSync(bookPath);
    if (cachedBookPath === bookPath && cachedBookMtime === stat.mtimeMs && cachedJsonBook) {
      return cachedJsonBook;
    }
    const raw = JSON.parse(fs.readFileSync(bookPath, 'utf8'));
    const normalized = new Map();
    if (raw && typeof raw === 'object') {
      for (const [fenKey, entries] of Object.entries(raw)) {
        if (!Array.isArray(entries)) continue;
        normalized.set(
          fenCorePrefix(fenKey),
          entries
            .filter((e) => e && typeof e.move === 'string')
            .map((e) => ({
              move: e.move.trim().toLowerCase(),
              weight: Math.max(1, Number(e.weight) || 1),
              name: e.name || 'Eigenes Buch',
              eco: e.eco || ''
            }))
        );
      }
    }
    cachedBookPath = bookPath;
    cachedBookMtime = stat.mtimeMs;
    cachedJsonBook = normalized;
    return normalized;
  } catch {
    return null;
  }
}

/**
 * Prüft optional ein lokales `book.json` (ENV BOOK_PATH oder Projektordner).
 * Format: { "<fen>": [{ "move": "e2e4", "weight": 10, "name": "...", "eco": "..." }] }
 */
export function probeCustomBook(fen, { bookPath = null, rng = Math.random } = {}) {
  const candidatePath = bookPath ||
    (process.env.BOOK_PATH && process.env.BOOK_PATH.trim()) ||
    path.join(PROJECT_ROOT, 'book.json');

  if (!candidatePath || !fs.existsSync(candidatePath) || !candidatePath.toLowerCase().endsWith('.json')) {
    return null;
  }
  const book = loadCustomJsonBook(candidatePath);
  if (!book) return null;
  const entries = book.get(fenCorePrefix(fen));
  if (!entries || entries.length === 0) return null;

  let chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }

  const legal = [];
  for (const e of entries) {
    const parsed = parseUciMove(e.move);
    if (!parsed) continue;
    try {
      const m = chess.move(parsed);
      if (m) {
        chess.undo();
        legal.push({ ...e, san: m.san, from: m.from, to: m.to, promotion: m.promotion || null });
      }
    } catch {
      // skip illegal
    }
  }
  if (legal.length === 0) return null;

  const total = legal.reduce((s, e) => s + e.weight, 0) || 1;
  let r = Math.max(0, Math.min(0.999999, rng())) * total;
  let picked = legal[0];
  for (const e of legal) {
    r -= e.weight;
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
    openingName: picked.name,
    eco: picked.eco,
    isBook: true
  };
}
