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
    Event: headers.Event || 'Brilliant Chess v10.0',
    Site: headers.Site || 'Local Studio',
    Date: headers.Date || dateStr,
    White: headers.White || 'Weiß',
    Black: headers.Black || 'Schwarz',
    Result: headers.Result || '*'
  };
  if (headers.Round) {
    finalHeaders.Round = String(headers.Round);
  }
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
 * Exportiert alle abgeschlossenen Partien eines Turniers als kombiniertes Multi-Game-PGN.
 */
export function buildTournamentPgn(tournament, archiveGames = []) {
  if (!tournament || !Array.isArray(tournament.matches)) return '';
  const games = Array.isArray(archiveGames) ? archiveGames : [];
  const byId = new Map(games.map((g) => [g.id, g]));
  const doneMatches = tournament.matches.filter((m) => m.status === 'done' && m.whiteId && m.blackId);
  const chunks = [];
  for (const m of doneMatches) {
    const wLabel = tournament.players?.[m.whiteId]?.label || m.whiteId;
    const bLabel = tournament.players?.[m.blackId]?.label || m.blackId;
    let arch = m.archiveId ? byId.get(m.archiveId) : null;
    if (!arch) {
      arch = games.find(
        (g) => g.source === 'arena' && g.whiteModel === m.whiteId && g.blackModel === m.blackId && g.result === m.result
      ) || null;
    }
    chunks.push(
      buildAnnotatedPgn({
        baseFen: arch?.baseFen || START_FEN,
        moves: Array.isArray(arch?.moves) ? arch.moves : [],
        headers: {
          Event: `${tournament.label || 'Turnier'} (${tournament.badge || 'Arena'})`,
          Round: String(m.round || 1),
          White: wLabel,
          Black: bLabel,
          Result: m.result || '*'
        }
      })
    );
  }
  return chunks.join('\n\n');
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
