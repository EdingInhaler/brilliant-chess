import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { Chess } from 'chess.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const ENGINE_NAME_RE = /reckless|stockfish|sf[-_ ]?\d+|dragon|komodo|berserk|ethereal|koivisto|lc0|leela|lczero|caissa|obsidian|plentychess|integral|stormphrax|alexandria|viridithas|clover|rubichess|seer|maia|torch|chess/i;
const IGNORED_EXTS = new Set([
  '.js', '.mjs', '.cjs', '.json', '.md', '.txt', '.zip', '.tar', '.gz', '.7z', '.rar',
  '.nnue', '.pb', '.dll', '.so', '.dylib', '.bat', '.cmd', '.sh', '.pdf', '.h', '.hpp',
  '.c', '.cpp', '.py', '.html', '.css', '.png', '.svg', '.jpg', '.jpeg', '.ico'
]);
const IGNORED_BASENAMES = new Set([
  'readme', 'license', 'licence', 'copying', 'authors', 'makefile',
  'cmakelists', 'changelog', 'notice', 'contributing', 'todo', 'install', 'news'
]);

export const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const ATTACKER_ORDER = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const PIECE_NAMES_DE = {
  p: 'Bauer',
  n: 'Springer',
  b: 'Läufer',
  r: 'Turm',
  q: 'Dame',
  k: 'König'
};

export const MATE_SCORE_BASE = 100000;
export const UCI_MOVE_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/i;

/**
 * Empfiehlt optimale Threads/Hash-Werte anhand der lokalen CPU- und RAM-Ausstattung.
 */
export function getRecommendedHardware() {
  const cpuCount = Math.max(1, (os.cpus() || []).length || 1);
  const totalMemMb = Math.max(512, Math.round(os.totalmem() / (1024 * 1024)));
  const threads = Math.max(1, Math.min(16, cpuCount >= 4 ? cpuCount - 1 : cpuCount));
  const hash = totalMemMb >= 16000 ? 512 : totalMemMb >= 8000 ? 256 : 128;
  return { cpuCount, totalMemMb, threads, hash };
}

/**
 * Berechnet maximale sinnvolle Threads/Hash-Werte für den puren Reckless-Max-Modus.
 */
export function getMaxHardware() {
  const cpuCount = Math.max(1, (os.cpus() || []).length || 1);
  const totalMemMb = Math.max(512, Math.round(os.totalmem() / (1024 * 1024)));
  const threads = Math.max(1, Math.min(128, cpuCount));
  const hash = Math.max(256, Math.min(8192, Math.floor((totalMemMb * 0.45) / 64) * 64));
  return { cpuCount, totalMemMb, threads, hash };
}

function isIgnoredBinaryName(name) {
  const lower = name.toLowerCase();
  const ext = path.extname(lower);
  const base = path.basename(lower, ext);
  return IGNORED_BASENAMES.has(base) || /(unins|vcredist|vc_redist)/i.test(lower);
}

function isCompatiblePeBinary(filePath, arch = process.arch) {
  let fd = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(1024);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    if (bytesRead < 64) return true;
    if (buf[0] !== 0x4d || buf[1] !== 0x5a) return true; // kein MZ/PE
    const peOffset = buf.readUInt32LE(0x3c);
    if (peOffset <= 0 || peOffset + 6 > bytesRead) return true;
    if (buf[peOffset] !== 0x50 || buf[peOffset + 1] !== 0x45 || buf[peOffset + 2] !== 0x00 || buf[peOffset + 3] !== 0x00) {
      return true;
    }
    const machine = buf.readUInt16LE(peOffset + 4);
    if (machine === 0xaa64 && arch !== 'arm64') return false; // ARM64 PE auf Nicht-ARM64
    if (machine === 0x8664 && arch !== 'x64' && arch !== 'arm64') return false; // AMD64 PE auf 32-Bit o. Ä.
    return true;
  } catch {
    return true;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

function isIncompatibleArchName(name, arch = process.arch) {
  const lower = String(name || '').toLowerCase();
  if (arch !== 'arm64') {
    return /arm64|aarch64|armv8|armv7/i.test(lower) && !/x86[-_]?64|amd64|\bx64\b/i.test(lower);
  }
  return /x86[-_]?64|amd64|\bx64\b/i.test(lower) && !/arm64|aarch64|armv8|universal/i.test(lower);
}

function isEngineBinaryCandidate(name, full, platform, arch = process.arch) {
  if (isIgnoredBinaryName(name)) return false;
  if (isIncompatibleArchName(name, arch)) return false;
  const lower = name.toLowerCase();
  const ext = path.extname(lower);
  if (platform === 'win32') {
    if (ext !== '.exe' || lower === 'node.exe') return false;
    if (!ENGINE_NAME_RE.test(lower)) return false;
    return isCompatiblePeBinary(full, arch);
  }
  if (IGNORED_EXTS.has(ext) || lower.endsWith('.tar.gz')) return false;
  if (!ENGINE_NAME_RE.test(lower)) return false;
  try {
    fs.accessSync(full, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Findet lokale ausführbare UCI-Engine-Dateien im Projektordner und rekursiv in engines/ (Tiefe <= 3).
 */
export function discoverLocalEngines(dir = PROJECT_ROOT, platform = process.platform, { enginesDir = null, arch = process.arch } = {}) {
  const found = [];
  const seenPaths = new Set();

  const pushEntry = (entry) => {
    const resolved = path.resolve(entry.path);
    if (seenPaths.has(resolved)) return;
    seenPaths.add(resolved);
    found.push(entry);
  };

  // 1. Projekt-Root (Tiefe 0 — bestehende Namen bleiben exakt erhalten)
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const full = path.join(dir, entry.name);
      if (isEngineBinaryCandidate(entry.name, full, platform, arch)) {
        pushEntry({ name: entry.name, path: full, catalogId: null, relativeDir: '' });
      }
    }
  } catch {
    // non-fatal
  }

  // 2. engines/-Ordner rekursiv (Tiefe <= 3)
  const effEnginesDir = enginesDir || path.join(dir, 'engines');
  const walk = (curDir, depth, topSubDir) => {
    if (depth > 3) return;
    let entries = [];
    try {
      entries = fs.readdirSync(curDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(curDir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
        walk(full, depth + 1, topSubDir || entry.name);
      } else if (entry.isFile()) {
        const lower = entry.name.toLowerCase();
        if (isIgnoredBinaryName(entry.name)) continue;
        if (isIncompatibleArchName(entry.name, arch)) continue;
        const catalogId = topSubDir ? topSubDir.toLowerCase() : null;
        const okMatch = isEngineBinaryCandidate(entry.name, full, platform, arch)
          || (catalogId && ENGINE_NAME_RE.test(catalogId) && isEngineBinaryCandidate(`${catalogId}-${entry.name}`, full, platform, arch));
        if (!okMatch) continue;
        // Doppelte .exe-Basisprüfung auf Windows
        if (platform === 'win32' && (path.extname(lower) !== '.exe' || lower === 'node.exe')) continue;
        const relDir = path.relative(effEnginesDir, curDir).replace(/\\/g, '/');
        const displayName = topSubDir ? `${topSubDir}/${entry.name}` : entry.name;
        pushEntry({
          name: displayName,
          path: full,
          catalogId,
          relativeDir: relDir === '.' ? '' : relDir
        });
      }
    }
  };

  if (effEnginesDir && path.resolve(effEnginesDir) !== path.resolve(dir)) {
    walk(effEnginesDir, 0, null);
  }

  found.sort((a, b) => a.name.localeCompare(b.name));
  return found;
}

/**
 * Parst Telemetrie-Kennzahlen (nodes, nps, hashfull, seldepth, timeMs sowie optional tbhits, currmove)
 * aus einer UCI-`info`-Zeile.
 */
export function parseInfoTelemetry(line) {
  if (typeof line !== 'string' || !line.startsWith('info ') || line.startsWith('info string ')) {
    return null;
  }
  const nodesMatch = line.match(/\bnodes\s+(\d+)/);
  const npsMatch = line.match(/\bnps\s+(\d+)/);
  const hashMatch = line.match(/\bhashfull\s+(\d+)/);
  const selMatch = line.match(/\bseldepth\s+(\d+)/);
  const timeMatch = line.match(/\btime\s+(\d+)/);
  const tbMatch = line.match(/\btbhits\s+(\d+)/);
  const currMatch = line.match(/\bcurrmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/i);

  if (!nodesMatch && !npsMatch && !hashMatch && !selMatch && !timeMatch && !tbMatch && !currMatch) {
    return null;
  }
  const out = {
    nodes: nodesMatch ? parseInt(nodesMatch[1], 10) : null,
    nps: npsMatch ? parseInt(npsMatch[1], 10) : null,
    hashfull: hashMatch ? parseInt(hashMatch[1], 10) : null,
    seldepth: selMatch ? parseInt(selMatch[1], 10) : null,
    timeMs: timeMatch ? parseInt(timeMatch[1], 10) : null
  };
  if (tbMatch) out.tbhits = parseInt(tbMatch[1], 10);
  if (currMatch) out.currmove = currMatch[1].toLowerCase();
  return out;
}

export function fenCorePrefix(fen) {
  return String(fen || '').trim().split(/\s+/).slice(0, 4).join(' ');
}

/**
 * Erzeugt `position startpos/fen ... moves ...`, sofern die Zughistorie exakt zur Ziel-FEN passt,
 * damit die Engine Zugwiederholungen (3-fold) erkennt und History/TT sauber weiterführt.
 */
export function buildPositionCommand(fen, baseFen = null, uciMoves = null) {
  const cleanFen = String(fen || '').trim();
  if (!baseFen || !Array.isArray(uciMoves) || uciMoves.length === 0) {
    return `position fen ${cleanFen}`;
  }
  const cleanBase = String(baseFen).trim();
  const normalizedMoves = uciMoves
    .map((m) => String(m || '').trim().toLowerCase())
    .filter((m) => UCI_MOVE_RE.test(m));
  if (normalizedMoves.length !== uciMoves.length || normalizedMoves.length === 0) {
    return `position fen ${cleanFen}`;
  }

  try {
    const chess = new Chess(cleanBase);
    for (const uci of normalizedMoves) {
      const moved = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        ...(uci[4] ? { promotion: uci[4] } : {})
      });
      if (!moved) return `position fen ${cleanFen}`;
    }
    if (fenCorePrefix(chess.fen()) !== fenCorePrefix(cleanFen)) {
      return `position fen ${cleanFen}`;
    }
    if (fenCorePrefix(cleanBase) === fenCorePrefix(START_FEN)) {
      return `position startpos moves ${normalizedMoves.join(' ')}`;
    }
    return `position fen ${cleanBase} moves ${normalizedMoves.join(' ')}`;
  } catch {
    return `position fen ${cleanFen}`;
  }
}

/**
 * Ermittelt den Pfad zur UCI-Engine (Option -> ENV -> OS-Standard).
 */
export function resolveEnginePath(explicitPath) {
  if (explicitPath && typeof explicitPath === 'string' && explicitPath.trim()) {
    return explicitPath.trim();
  }
  if (process.env.ENGINE_PATH && process.env.ENGINE_PATH.trim()) {
    return process.env.ENGINE_PATH.trim();
  }

  const candidates = process.platform === 'win32'
    ? ['reckless.exe', 'stockfish.exe', 'reckless']
    : ['reckless', 'stockfish', 'reckless.exe'];

  for (const name of candidates) {
    const full = path.join(PROJECT_ROOT, name);
    if (fs.existsSync(full)) return full;
  }

  return path.join(PROJECT_ROOT, candidates[0]);
}

export function parseUciMove(uci) {
  if (typeof uci !== 'string' || !UCI_MOVE_RE.test(uci)) return null;
  const move = {
    from: uci.slice(0, 2).toLowerCase(),
    to: uci.slice(2, 4).toLowerCase()
  };
  if (uci.length === 5) {
    move.promotion = uci[4].toLowerCase();
  }
  return move;
}

export function toUci(moveObj) {
  return `${moveObj.from}${moveObj.to}${moveObj.promotion || ''}`;
}

export function makeOpponentTurnFen(fen) {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 2) return null;
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  if (parts.length >= 4) parts[3] = '-';
  return parts.join(' ');
}

/**
 * Parst eine UCI-`info`-Zeile inklusive `depth`, `multipv`, `score`, optional `wdl` und `pv`.
 * Ignoriert `info string`, `upperbound`/`lowerbound` und Zeilen ohne gültige PV.
 */
export function parseInfoLine(line) {
  if (typeof line !== 'string') return null;
  const trimmed = line.trim();
  if (!trimmed.startsWith('info ')) return null;
  if (trimmed.startsWith('info string ')) return null;
  if (/\b(upperbound|lowerbound)\b/.test(trimmed)) return null;

  const pvSplitIdx = trimmed.indexOf(' pv ');
  if (pvSplitIdx === -1) return null;

  const header = trimmed.slice(0, pvSplitIdx);
  const pvRaw = trimmed.slice(pvSplitIdx + 4).trim();
  if (!pvRaw) return null;

  const pvMoves = [];
  for (const tok of pvRaw.split(/\s+/)) {
    if (UCI_MOVE_RE.test(tok)) {
      pvMoves.push(tok.toLowerCase());
    } else {
      break;
    }
  }
  if (pvMoves.length === 0) return null;

  const depthMatch = header.match(/\bdepth\s+(\d+)/);
  const seldepthMatch = header.match(/\bseldepth\s+(\d+)/);
  const pvMatch = header.match(/\bmultipv\s+(\d+)/);
  const cpMatch = header.match(/\bscore\s+cp\s+(-?\d+)/);
  const mateMatch = header.match(/\bscore\s+mate\s+(-?\d+)/);
  const wdlMatch = header.match(/\bwdl\s+(\d+)\s+(\d+)\s+(\d+)/);

  let scoreType;
  let cp = null;
  let mateIn = null;
  let score = 0;

  if (mateMatch) {
    const m = parseInt(mateMatch[1], 10);
    scoreType = 'mate';
    mateIn = m;
    score = m > 0 ? MATE_SCORE_BASE - m : m < 0 ? -MATE_SCORE_BASE - m : -MATE_SCORE_BASE;
  } else if (cpMatch) {
    const val = parseInt(cpMatch[1], 10);
    scoreType = 'cp';
    cp = val;
    score = val;
  } else {
    return null;
  }

  const parsed = {
    depth: depthMatch ? parseInt(depthMatch[1], 10) : 0,
    seldepth: seldepthMatch ? parseInt(seldepthMatch[1], 10) : null,
    pvIdx: pvMatch ? parseInt(pvMatch[1], 10) : 1,
    move: pvMoves[0],
    scoreType,
    cp,
    mateIn,
    score,
    pv: pvMoves
  };

  if (wdlMatch) {
    parsed.wdl = {
      win: parseInt(wdlMatch[1], 10),
      draw: parseInt(wdlMatch[2], 10),
      loss: parseInt(wdlMatch[3], 10)
    };
  }

  return parsed;
}

export function pvToSan(fen, pvMoves) {
  const sanMoves = [];
  let chess;
  try {
    chess = new Chess(fen);
  } catch {
    return sanMoves;
  }

  for (const uci of pvMoves) {
    const parsed = parseUciMove(uci);
    if (!parsed) break;
    try {
      const m = chess.move(parsed);
      if (!m) break;
      sanMoves.push(m.san);
    } catch {
      break;
    }
  }
  return sanMoves;
}

export function compareCandidates(a, b) {
  if (b.score !== a.score) return b.score - a.score;
  return (a.pvIdx || 1) - (b.pvIdx || 1);
}

export function createAbortError(message = 'Suche abgebrochen') {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

export function findKingSquareOnBoard(chess, color) {
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq && sq.type === 'k' && sq.color === color) return sq.square;
    }
  }
  return null;
}

export function manhattanDist(sqA, sqB) {
  if (!sqA || !sqB) return 99;
  return Math.abs(sqA.charCodeAt(0) - sqB.charCodeAt(0)) +
    Math.abs(parseInt(sqA[1], 10) - parseInt(sqB[1], 10));
}

/**
 * Wandelt eine weiße Centipawn-/Matt-Bewertung in die Gewinnwahrscheinlichkeit (0..100%) für Weiß um.
 */
export function cpToWinProb(scoreWhite, mateWhite = null) {
  if (mateWhite !== null && mateWhite !== undefined) {
    if (mateWhite > 0) return 100;
    if (mateWhite < 0) return 0;
    return 50;
  }
  const cp = Number.isFinite(scoreWhite) ? scoreWhite : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/**
 * Wandelt ein WDL-Tripel aus weißer Sicht (Promille-Werte win/draw/loss) in eine Gewinnwahrscheinlichkeit (0..100%) um.
 */
export function wdlToWhiteWinProb(wdlWhite) {
  if (!wdlWhite || !Number.isFinite(wdlWhite.win) || !Number.isFinite(wdlWhite.draw)) {
    return null;
  }
  const prob = (wdlWhite.win + 0.5 * wdlWhite.draw) / 10;
  return Math.max(0, Math.min(100, prob));
}

/**
 * Schätzt eine realistische WDL-Verteilung (Promille-Werte win/draw/loss aus weißer Sicht)
 * aus Centipawn-Bewertung und verbleibendem Material, falls die Engine kein natives UCI_ShowWDL meldet.
 */
export function estimateWdlFromCp(scoreWhite, mateWhite = null, fen = null) {
  if (mateWhite !== null && mateWhite !== undefined) {
    if (mateWhite > 0) return { win: 1000, draw: 0, loss: 0, estimated: true };
    if (mateWhite < 0) return { win: 0, draw: 0, loss: 1000, estimated: true };
  }
  let nonPawnMat = 40;
  if (typeof fen === 'string' && fen.trim()) {
    try {
      const boardPart = fen.trim().split(/\s+/)[0];
      let total = 0;
      for (const ch of boardPart) {
        const lower = ch.toLowerCase();
        if (lower === 'q') total += 9;
        else if (lower === 'r') total += 5;
        else if (lower === 'b' || lower === 'n') total += 3;
      }
      nonPawnMat = Math.max(0, Math.min(62, total));
    } catch {
      nonPawnMat = 40;
    }
  }
  const cp = Number.isFinite(scoreWhite) ? scoreWhite : 0;
  const expW = cpToWinProb(cp, null) / 100;
  const phaseFactor = Math.max(0.75, Math.min(1.28, 1.25 - (nonPawnMat / 62) * 0.45));
  const baseDraw = Math.exp(-Math.pow(cp / 215, 2)) * 0.56 * phaseFactor;
  const draw = Math.max(0, Math.min(920, Math.round(baseDraw * 1000)));
  const rem = 1000 - draw;
  const win = Math.max(0, Math.min(rem, Math.round(expW * 1000 - draw / 2)));
  const loss = Math.max(0, 1000 - win - draw);
  return { win, draw, loss, estimated: true };
}

/**
 * Erkennt tote Leichtfiguren-Endspiele (wie K+L vs K+S, K+S vs K+S, K+L vs K+L, K+SS vs K),
 * die in chess.js wegen theoretischer Eck-Hilfsmatts nicht als insufficientMaterial gelten.
 */
export function isDeadMinorEndgame(chess) {
  if (!chess) return false;
  if (typeof chess.isInsufficientMaterial === 'function' && chess.isInsufficientMaterial()) {
    return true;
  }
  let wMinor = 0;
  let bMinor = 0;
  let wBishops = 0;
  let bBishops = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type === 'k') continue;
      if (sq.type === 'p' || sq.type === 'r' || sq.type === 'q') return false;
      if (sq.color === 'w') {
        wMinor += 1;
        if (sq.type === 'b') wBishops += 1;
      } else {
        bMinor += 1;
        if (sq.type === 'b') bBishops += 1;
      }
    }
  }
  if (wMinor <= 1 && bMinor <= 1) return true;
  if ((wMinor === 2 && wBishops === 0 && bMinor === 0) || (bMinor === 2 && bBishops === 0 && wMinor === 0)) {
    return true;
  }
  return false;
}
