import { Chess } from '/vendor/chess.js';
import { START_FEN } from './state.js';

const REVIEW_SYMBOL_MAP = {
  brilliant: '!!',
  great: '!',
  inaccuracy: '?!',
  mistake: '?',
  miss: '?',
  blunder: '??'
};

function formatEvalComment(rev) {
  if (!rev) return '';
  if (rev.mateWhite !== null && rev.mateWhite !== undefined) {
    return `{ [%eval #${rev.mateWhite}] }`;
  }
  if (Number.isFinite(rev.scoreWhite)) {
    const val = (rev.scoreWhite / 100).toFixed(2);
    return `{ [%eval ${rev.scoreWhite >= 0 ? '+' : ''}${val}] }`;
  }
  return '';
}

function escapeHeaderVal(v) {
  return String(v ?? '').replace(/[\r\n"]+/g, ' ').trim();
}

/**
 * Erzeugt ein vollständiges PGN inkl. optionaler Bewertungskommentare ([%eval ...]) und Symbole (!!, !, ?!, ?, ??).
 */
export function buildAnnotatedPgn({ baseFen = START_FEN, moves = [], reviewByPly = null, headers = {} } = {}) {
  const now = new Date();
  const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
  const isCustomStart = baseFen && baseFen !== START_FEN;

  const finalHeaders = {
    Event: headers.Event || 'Brilliant Chess v6.0',
    Site: headers.Site || 'Local Studio',
    Date: headers.Date || dateStr,
    White: headers.White || 'Weiß',
    Black: headers.Black || 'Schwarz',
    Result: headers.Result || '*'
  };
  if (isCustomStart) {
    finalHeaders.SetUp = '1';
    finalHeaders.FEN = baseFen;
  }

  const headerLines = Object.entries(finalHeaders)
    .map(([k, v]) => `[${k} "${escapeHeaderVal(v)}"]`)
    .join('\n');

  const replay = new Chess(baseFen || START_FEN);
  const startMoveNum = replay.moveNumber ? replay.moveNumber() : 1;
  const startsBlack = replay.turn() === 'b';
  const tokens = [];

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const isWhite = replay.turn() === 'w';
    const moveNum = startsBlack
      ? startMoveNum + Math.floor((i + 1) / 2)
      : startMoveNum + Math.floor(i / 2);

    let san = m.san;
    try {
      const moved = replay.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
      if (moved) san = moved.san;
    } catch { /* fallback to saved san */ }

    if (isWhite) tokens.push(`${moveNum}.`);
    else if (i === 0) tokens.push(`${moveNum}...`);

    const rev = reviewByPly?.get?.(i + 1) || null;
    const sym = rev?.classification?.type ? (REVIEW_SYMBOL_MAP[rev.classification.type] || '') : (m.isBrilliant ? '!!' : '');
    tokens.push(`${san}${sym}`);

    const evalComment = formatEvalComment(rev);
    if (evalComment) tokens.push(evalComment);
  }

  tokens.push(finalHeaders.Result);
  return `${headerLines}\n\n${tokens.join(' ')}`;
}

/**
 * Lädt einen PGN-Text als Datei (.pgn) direkt im Browser herunter.
 */
export function downloadPgnFile(pgnText, filename = 'brilliant-chess-partie.pgn') {
  const blob = new Blob([pgnText], { type: 'application/x-chess-pgn;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
