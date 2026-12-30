import { Chess } from '/vendor/chess.js';
import { BRILLIANT_PUZZLES, ENDGAME_DRILLS, OPENING_DRILLS } from '/puzzles.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
export const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];
export const PIECE_VALS = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const STORAGE_KEY = 'brilliant-chess-v3-settings';
export const SETTINGS_REV = 19;
export const GAME_STORAGE_KEY = 'brilliant-chess-v3-game';
export const SAVED_BRILLIANTS_KEY = 'brilliant-chess-v3-saved';
export const TRAINER_STREAK_KEY = 'brilliant-chess-v3-streak';
export const TRAINER_SOLVED_KEY = 'brilliant-chess-v7-trainer-solved';
export const IMPORT_STORAGE_KEY = 'brilliant-chess-v3-import';
export const CUSTOM_MODELS_KEY = 'brilliant-chess-v6-custom-models';
export const ARENA_SETTINGS_KEY = 'brilliant-chess-v7-arena-settings';
export const WEAKNESS_PROFILE_KEY = 'brilliant-chess-v9-weakness';
export const DAILY_CHALLENGE_KEY = 'brilliant-chess-v9-daily';
const MAX_CACHE_ENTRIES = 120;

export const PLAY_MODE_META = {
  pure: {
    id: 'pure',
    group: 'reckless',
    label: 'Reckless Max',
    accent: '#ff7a18',
    limitLabel: '0 cp · 100% Raw',
    description: '100% der objektiv stärkste Zug (MultiPV 1, ohne Buch, Opfer-Radar oder Zeitabkürzung, volle Hardware). Stärkstes Modell.'
  },
  trickieless: {
    id: 'trickieless',
    group: 'reckless',
    label: 'Trickieless',
    accent: '#ff4d94',
    limitLabel: '≤ 28 cp',
    description: 'Giftige, hinterhältige Taktik: Königsgabeln, Doppelangriffe, stille Fallen & Only-Move-Druck (Live-Fallen-Probe, ≤ 28 cp).'
  },
  dirtyless: {
    id: 'dirtyless',
    group: 'reckless',
    label: 'Dirtyless',
    accent: '#cddc39',
    limitLabel: '≤ 55 cp',
    description: 'Richtig dreckiges Straßen-Schach: Giftköder, Scheinopfer, Fesselungen, Abzugs-/Doppelschachs, Damen-Belästigung & Swindle-Chaos (Stafford, Traxler, Albin, ≤ 55 cp).'
  },
  drawless: {
    id: 'drawless',
    group: 'reckless',
    label: 'Drawless',
    accent: '#7c9cb0',
    limitLabel: 'Ziel 0.00',
    description: 'Hält die Bewertung aktiv nahe 0.00: steuert Zugwiederholungen, sofortiges Remis/Patt & tote Endspiele an; verteidigt zäh bei Nachteil.'
  },
  endgameless: {
    id: 'endgameless',
    group: 'reckless',
    label: 'Endgameless',
    accent: '#4db6ac',
    limitLabel: '≤ 15 cp',
    description: 'Endspiel-Techniker (Karpov-Stil): tauscht Damen ab, vereinfacht, bildet Freibauern & aktiviert früh den König (≤ 15 cp).'
  },
  gambitless: {
    id: 'gambitless',
    group: 'reckless',
    label: 'Gambitless',
    accent: '#ff9800',
    limitLabel: '≤ 35 cp',
    description: 'Romantischer Initiative-Gambler: sucht aktive Bauern- & Figurenopfer, Tempo-Druck, Bauernhebel & offene Linien (≤ 35 cp).'
  },
  fortressless: {
    id: 'fortressless',
    group: 'reckless',
    label: 'Fortressless',
    accent: '#90a4ae',
    limitLabel: '≤ 12 cp',
    description: 'Unbezwingbare Festung & Prophylaxe: rochiert sicher, entschärft Gegenspiel & vermeidet Strukturschwächen (≤ 12 cp).'
  },
  checkless: {
    id: 'checkless',
    group: 'reckless',
    label: 'Checkless',
    accent: '#ff6e40',
    limitLabel: '≤ 60 cp',
    description: 'Schach-Jäger: bevorzugt direkte Schachgebote, Doppelschachs, lange Schach-Serien & forcierende Schlagzüge (≤ 60 cp).'
  },
  pawnless: {
    id: 'pawnless',
    group: 'reckless',
    label: 'Pawnless',
    accent: '#66bb6a',
    limitLabel: '≤ 35 cp',
    description: 'Bauernsturm-Spezialist: treibt Freibauern, Bauernstürme am Königsflügel, Zentrumsvorstöße & Umwandlungen voran (≤ 35 cp).'
  },
  tradeless: {
    id: 'tradeless',
    group: 'reckless',
    label: 'Tradeless',
    accent: '#ab47bc',
    limitLabel: '≤ 30 cp',
    description: 'Abtausch-Hasser: weicht Damen- & Figurentauschen aus und hält maximale Brettspannung sowie ein komplexes Mittelspiel (≤ 30 cp).'
  },
  knightless: {
    id: 'knightless',
    group: 'reckless',
    label: 'Knightless',
    accent: '#f06292',
    limitLabel: '≤ 30 cp',
    description: 'Springer-Künstler: liebt Vorposten im Zentrum, Springer-Gabeln, geschlossene Manöver & das Springerpaar (≤ 30 cp).'
  },
  bishopless: {
    id: 'bishopless',
    group: 'reckless',
    label: 'Bishopless',
    accent: '#26c6da',
    limitLabel: '≤ 25 cp',
    description: 'Läuferpaar-Meister: bewahrt das Läuferpaar, öffnet Diagonalen & baut Fianchetto-Batterien (≤ 25 cp).'
  },
  speedless: {
    id: 'speedless',
    group: 'reckless',
    label: 'Speedless',
    accent: '#ffab00',
    limitLabel: '≤ 25 cp',
    description: 'Blitz-Mattjäger: maximiert Tempo, Entwicklung, schnelle Rochade & forcierende Schachs (≤ 25 cp).'
  },
  centerless: {
    id: 'centerless',
    group: 'reckless',
    label: 'Centerless',
    accent: '#9ccc65',
    limitLabel: '≤ 20 cp',
    description: 'Zentrums-Diktator: dominiert d4/e4/d5/e5, stabile Bauernketten & zentrale Harmonie (≤ 20 cp).'
  },
  loseless: {
    id: 'loseless',
    group: 'fun',
    label: 'Loseless',
    accent: '#e53935',
    limitLabel: 'Schlechtester Zug',
    description: 'Anti-Chess / Worstfish: sucht aktiv den objektiv schlechtesten legalen Zug (liebt -M1, Patzer & ungedeckte Figuren, ohne Buch).'
  },
  kingless: {
    id: 'kingless',
    group: 'fun',
    label: 'Kingless',
    accent: '#ffd54f',
    limitLabel: 'Königsmarsch',
    description: 'Bongcloud-Königsmarsch: öffnet dem König den Weg & schickt ihn mutig vor ins Zentrum statt zu rochieren (ohne Buch, meidet -M1).'
  },
  randomless: {
    id: 'randomless',
    group: 'fun',
    label: 'Randomless',
    accent: '#29b6f6',
    limitLabel: 'Zufall ≤ 120 cp',
    description: 'Unberechenbar: gewichteter Zufallszug aus soliden Kandidaten (meidet -M1, nimmt M1 mit, ohne Buch & ohne Cache).'
  },
  queenless: {
    id: 'queenless',
    group: 'fun',
    label: 'Queenless',
    accent: '#ec407a',
    limitLabel: '≤ 50 cp',
    description: 'Damen-Jäger: aktiviert die Dame früh, jagt die gegnerische Dame & dominiert im Zentrum (≤ 50 cp).'
  },
  brilliant: {
    id: 'brilliant',
    group: 'classic',
    label: 'Brillant',
    accent: '#1baca6',
    limitLabel: '≤ 25 cp',
    description: 'Standard-Modus: sucht gezielt echte !!-Opfer & Opfer-Aufbauzüge inkl. Opfer-Radar & 2-Zug-Lookahead (≤ 25 cp).'
  },
  crazy: {
    id: 'crazy',
    group: 'classic',
    label: 'Crazy / Chaos',
    accent: '#b366ff',
    limitLabel: '≤ 25 cp',
    description: 'Maximale taktische Schärfe, Spannung, Komplikationen & scharfe Opfer bei sauberer Sicherheitsgrenze (≤ 25 cp).'
  },
  aggressive: {
    id: 'aggressive',
    group: 'classic',
    label: 'Aggressiv',
    accent: '#ef5350',
    limitLabel: '≤ 18 cp',
    description: 'Direkter Königsangriff, Angriffsbatterien & Linienöffnung bei gewahrter eigener Königssicherheit (≤ 18 cp).'
  },
  architect: {
    id: 'architect',
    group: 'classic',
    label: '10-Zug-Architekt',
    accent: '#26c2ba',
    limitLabel: '≤ 10 cp',
    description: 'Plant 10–12 Züge voraus auf zukünftige Opfer mit extrem strenger Verlustgrenze & Roadmap-Vorschau (≤ 10 cp).'
  },
  trap: {
    id: 'trap',
    group: 'classic',
    label: 'Taktik-Falle',
    accent: '#f7c631',
    limitLabel: '≤ 40 cp',
    description: 'Erzwingende Schachs, Schlagzüge, Opfer & scharfe Drohungen, gegen die man schnell danebengreift (≤ 40 cp).'
  },
  nemesis: {
    id: 'nemesis',
    group: 'reckless',
    label: 'Nemesis',
    accent: '#ff1744',
    limitLabel: '≤ 35 cp · Anti-Du',
    description: 'Analysiert dein persönliches Schwachstellen-Profil und steuert gezielt deine schwächsten Eröffnungen, Phasen & Taktik-Lücken an (≤ 35 cp).'
  },
  sf19: {
    id: 'sf19',
    group: 'engines',
    label: 'Stockfish 19',
    accent: '#4caf50',
    limitLabel: '0 cp · SFNNv16',
    description: 'Neueste Stockfish-Generation (0 cp Präzision / echte Binary automatisch bei Installation).'
  },
  sf18: {
    id: 'sf18',
    group: 'engines',
    label: 'Stockfish 18',
    accent: '#66bb6a',
    limitLabel: '≤ 5 cp · Corr.',
    description: 'Stockfish 18 Stil: Correction-History-Kontrolle, starke Festungs- & Patt-Erkennung (≤ 5 cp).'
  },
  sf17: {
    id: 'sf17',
    group: 'engines',
    label: 'Stockfish 17.1',
    accent: '#81c784',
    limitLabel: '≤ 8 cp · Dual',
    description: 'Stockfish 17.1 Dual-NNUE Stil: blitzschnelle Taktik, Zentrum & Sicherheit (≤ 8 cp).'
  },
  sf16: {
    id: 'sf16',
    group: 'engines',
    label: 'Stockfish 16.1',
    accent: '#26a69a',
    limitLabel: '≤ 12 cp · WDL',
    description: 'Stockfish 16.1 Ära: reine NNUE-Initiative & dynamische Schlagzüge (≤ 12 cp).'
  },
  sf15: {
    id: 'sf15',
    group: 'engines',
    label: 'Stockfish 15.1',
    accent: '#00897b',
    limitLabel: '≤ 16 cp · Hybrid',
    description: 'Stockfish 15.1 Hybrid-Klassiker: scharfer Königsangriff & Linienöffnung (≤ 16 cp).'
  },
  leela: {
    id: 'leela',
    group: 'engines',
    label: 'Leela (Lc0)',
    accent: '#42a5f5',
    limitLabel: '≤ 22 cp · MCTS',
    description: 'Neuronales MCTS-Positionsspiel: Raumvorteil, Läuferpaar, Prophylaxe & Positionsopfer (≤ 22 cp).'
  },
  alphazero: {
    id: 'alphazero',
    group: 'engines',
    label: 'AlphaZero',
    accent: '#9575cd',
    limitLabel: '≤ 26 cp · Legende',
    description: 'DeepMind-Legende: Flügelbauernstürme (a/h), Raum-Quetschung & dynamische Opfer (≤ 26 cp).'
  },
  maia: {
    id: 'maia',
    group: 'engines',
    label: 'Maia (Human-NN)',
    accent: '#ffb74d',
    limitLabel: '≤ 45 cp · Human',
    description: 'Menschliches neuronales Netz: natürliche Entwicklung, frühe Rochade & naheliegende Züge (≤ 45 cp).'
  },
  torch: {
    id: 'torch',
    group: 'engines',
    label: 'Torch',
    accent: '#ff5722',
    limitLabel: '≤ 14 cp · TCEC',
    description: 'Chess.com TCEC-Stil: kompromisslose Taktik, direkter Königsangriff & Initiative (≤ 14 cp).'
  },
  dragon: {
    id: 'dragon',
    group: 'engines',
    label: 'Komodo Dragon',
    accent: '#a1887f',
    limitLabel: '≤ 16 cp · Pos.',
    description: 'Komodo Dragon Stil: gesunde Struktur, Freibauern, Prophylaxe & Zermürbung (≤ 16 cp).'
  },
  obsidian: {
    id: 'obsidian',
    group: 'engines',
    label: 'Obsidian',
    accent: '#7e57c2',
    limitLabel: '≤ 14 cp · NNUE',
    description: 'Lc0-trainierte NNUE-Spitzen-Engine: vereint Diagonalen-/Raumdruck mit Schärfe (≤ 14 cp).'
  },
  berserk: {
    id: 'berserk',
    group: 'engines',
    label: 'Berserk',
    accent: '#ef5350',
    limitLabel: '≤ 18 cp · Tempo',
    description: 'Aggressives UCI-Schach: Tempo, offene Linien & direkter Königsangriff (≤ 18 cp).'
  },
  gm: {
    id: 'gm',
    group: 'classic',
    label: 'Präzise / GM',
    accent: '#81b64c',
    limitLabel: '≤ 10 cp',
    description: 'Großmeister-Stil: objektiv stärkster #1-Zug (0 cp); weicht nur bei gleichwertigen !!-Opfern ab.'
  },
  human: {
    id: 'human',
    group: 'classic',
    label: 'Mensch (Elo)',
    accent: '#5c8bb0',
    limitLabel: 'Elo',
    description: 'Menschlicher Trainingspartner (800–2600 Elo) mit nativem UCI_Elo oder realistischem Softmax-/Tiefen-Fallback.'
  }
};

export const CLS_COLORS = {
  book: '#a88865',
  brilliant: '#1baca6',
  great: '#5c8bb0',
  best: '#81b64c',
  excellent: '#96bc4b',
  good: '#96af8b',
  inaccuracy: '#f7c631',
  mistake: '#e58f2a',
  miss: '#ff7769',
  blunder: '#ca3431'
};

export const CLASSIFICATION_META_UI = [
  { key: 'brilliant', symbol: '!!', label: 'Brillant' },
  { key: 'great', symbol: '!', label: 'Großartig' },
  { key: 'best', symbol: '★', label: 'Bester Zug' },
  { key: 'excellent', symbol: '✓', label: 'Exzellent' },
  { key: 'good', symbol: '○', label: 'Gut' },
  { key: 'book', symbol: '📖', label: 'Buchzug' },
  { key: 'inaccuracy', symbol: '?!', label: 'Ungenauigkeit' },
  { key: 'mistake', symbol: '?', label: 'Fehler' },
  { key: 'miss', symbol: '✕', label: 'Verpasste Chance' },
  { key: 'blunder', symbol: '??', label: 'Patzer' }
];

export function formatSanDe(san) {
  if (!san || typeof san !== 'string') return '';
  const map = { Q: 'D', R: 'T', B: 'L', N: 'S', K: 'K' };
  let out = san;
  if (map[out[0]]) out = map[out[0]] + out.slice(1);
  return out.replace(/=([QRBN])/g, (_, p) => `=${map[p] || p}`);
}

export function formatWhiteScore(scoreType, scoreWhite, mateWhite) {
  if (scoreType === 'mate' && mateWhite !== null && mateWhite !== undefined) {
    if (mateWhite === 0) return '#';
    return mateWhite > 0 ? `M${mateWhite}` : `-M${Math.abs(mateWhite)}`;
  }
  if (scoreWhite === null || scoreWhite === undefined) return '0.00';
  const pawns = scoreWhite / 100;
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(2)}`;
}

export function wdlToWhiteWinProb(wdlWhite) {
  if (!wdlWhite || !Number.isFinite(wdlWhite.win) || !Number.isFinite(wdlWhite.draw)) return null;
  return Math.max(0, Math.min(100, (wdlWhite.win + 0.5 * wdlWhite.draw) / 10));
}

export function cpToWhiteWinProb(scoreWhite, mateWhite, wdlWhite = null) {
  if (mateWhite !== null && mateWhite !== undefined) {
    if (mateWhite > 0) return 100;
    if (mateWhite < 0) return 0;
    return 50;
  }
  if (wdlWhite) {
    const wp = wdlToWhiteWinProb(wdlWhite);
    if (wp !== null) return wp;
  }
  const cp = Number.isFinite(scoreWhite) ? scoreWhite : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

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
  const expW = cpToWhiteWinProb(cp, null) / 100;
  const phaseFactor = Math.max(0.75, Math.min(1.28, 1.25 - (nonPawnMat / 62) * 0.45));
  const baseDraw = Math.exp(-Math.pow(cp / 215, 2)) * 0.56 * phaseFactor;
  const draw = Math.max(0, Math.min(920, Math.round(baseDraw * 1000)));
  const rem = 1000 - draw;
  const win = Math.max(0, Math.min(rem, Math.round(expW * 1000 - draw / 2)));
  const loss = Math.max(0, 1000 - win - draw);
  return { win, draw, loss, estimated: true };
}

export function evalToBarState(evObj) {
  if (!evObj) return { text: '0.0', pct: 50, whiteFavored: true };
  if (evObj.scoreType === 'mate' && evObj.mateWhite !== null && evObj.mateWhite !== undefined) {
    const m = evObj.mateWhite;
    if (m > 0) return { text: `M${m}`, pct: 98, whiteFavored: true };
    if (m < 0) return { text: `M${Math.abs(m)}`, pct: 2, whiteFavored: false };
    return { text: '#', pct: 50, whiteFavored: true };
  }
  const cpW = evObj.scoreWhite ?? 0;
  const pct = evObj.wdlWhite
    ? Math.max(4, Math.min(96, wdlToWhiteWinProb(evObj.wdlWhite) ?? 50))
    : Math.max(4, Math.min(96, 50 + 48 * Math.tanh(cpW / 420)));
  const absVal = Math.abs(cpW / 100);
  const text = absVal >= 10 ? absVal.toFixed(0) : absVal.toFixed(1);
  return {
    text: cpW === 0 ? '0.0' : (cpW > 0 ? `+${text}` : `-${text}`),
    pct,
    whiteFavored: cpW >= 0
  };
}

export function formatTelemetry(tel, searchStats = null) {
  const parts = [];
  if (searchStats && Number.isFinite(searchStats.totalMovesScanned) && searchStats.totalMovesScanned > 0) {
    parts.push(`${searchStats.totalMovesScanned} Züge`);
  }
  if (tel) {
    if (Number.isFinite(tel.nps) && tel.nps > 0) {
      parts.push(tel.nps >= 1000000
        ? `${(tel.nps / 1000000).toFixed(1)} MN/s`
        : `${Math.round(tel.nps / 1000)} kN/s`);
    }
    if (Number.isFinite(tel.seldepth) && tel.seldepth > 0) {
      parts.push(`sel ${tel.seldepth}`);
    }
  }
  return parts.join(' · ');
}

export function squareToGrid(square, orientation) {
  const fileIdx = square.charCodeAt(0) - 97;
  const rankIdx = parseInt(square[1], 10) - 1;
  return orientation === 'w'
    ? { col: fileIdx, row: 7 - rankIdx }
    : { col: 7 - fileIdx, row: rankIdx };
}

export function squareCenterSvg(square, orientation) {
  const { col, row } = squareToGrid(square, orientation);
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

export function getGameStatusText(chess) {
  if (state.clock?.flagged) {
    const winner = state.clock.flagged === 'w' ? 'Schwarz' : 'Weiß';
    return `Zeit abgelaufen — ${winner} gewinnt`;
  }
  if (chess.isCheckmate()) {
    const winner = chess.turn() === 'w' ? 'Schwarz' : 'Weiß';
    return `Schachmatt — ${winner} gewinnt`;
  }
  if (chess.isStalemate()) return 'Patt — Remis';
  if (chess.isThreefoldRepetition()) return 'Wiederholung — Remis';
  if (chess.isInsufficientMaterial()) return 'Zu wenig Material — Remis';
  if (chess.isDraw()) return 'Remis';
  const side = chess.turn() === 'w' ? 'Weiß' : 'Schwarz';
  return chess.isCheck() ? `${side} am Zug (Schach!)` : `${side} am Zug`;
}

export function loadJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export const state = {
  baseFen: START_FEN,
  moves: [],
  variations: [], // [{ id, label, startPly, baseFen, moves, evalHistory }]
  activeVariationIdx: 0, // 0 = Hauptvariante, >=1 = variations[idx - 1]
  mainlineSnapshot: null,
  viewPly: 0,
  chess: new Chess(START_FEN),
  mode: 'play',
  playerColor: 'w',
  orientation: 'w',
  selectedSquare: null,
  legalTargets: [],
  analysis: null,
  displayedEval: null,
  evalHistory: new Map(),
  analysisCache: new Map(),
  reviewSummary: null,
  reviewByPly: new Map(),
  reviewing: false,
  reviewAbort: null,
  previewLine: null,
  showArrows: true,
  showHintArrows: true,
  showThreat: false,
  threatMove: null,
  engineAutoPlay: false,
  infiniteMode: false,
  architectMode: false,
  analysisPaused: false,
  useOpeningBook: true,
  muted: false,
  theme: 'chesscom',
  style: 'brilliant',
  lastNonArchStyle: 'brilliant',
  elo: 1600,
  busy: false,
  streaming: false,
  eventSource: null,
  streamId: 0,
  requestId: 0,
  engineStatus: { ready: false, engineName: null, error: null },
  pureInfinite: true,
  pureDepth: 32,
  pureMultiPV: 1,
  drag: null,
  rightDrag: null,
  userHighlights: new Map(),
  userArrows: [],
  pendingPromotion: null,
  activePresetFen: null,
  // Uhr
  clock: {
    controlId: 'none',
    baseMs: 0,
    incMs: 0,
    wMs: 0,
    bMs: 0,
    activeColor: null,
    lastTick: 0,
    timerId: null,
    flagged: null
  },
  // Brett-Editor
  editorActive: false,
  editorTool: 'wq',
  editorTurn: 'w',
  editorBoard: new Map(),
  // Trainer
  savedBrilliants: loadJsonStorage(SAVED_BRILLIANTS_KEY, []),
  trainerSolvedIds: loadJsonStorage(TRAINER_SOLVED_KEY, []),
  trainerIdx: 0,
  trainerStreak: Number(loadJsonStorage(TRAINER_STREAK_KEY, 0)) || 0,
  trainerIsDaily: false,
  dailyChallenge: loadJsonStorage(DAILY_CHALLENGE_KEY, { lastSolvedDate: null, streak: 0, solvedDates: [] }),
  // Schwachstellen-Scanner & Live-Modi (v9.0)
  weaknessProfile: loadJsonStorage(WEAKNESS_PROFILE_KEY, null),
  lastImportedGames: [],
  lastImportedUsername: '',
  blindfold: false,
  blindfoldPeeking: false,
  handAndBrain: false,
  brainPiece: null,
  brainLoading: false,
  brainFen: null,
  handicap: 'none',
  trainerStep: 0,
  trainerSolved: false,
  trainerHintLevel: 0,
  trainerLocked: false,
  // v7.0 Auto-Replay
  autoplayTimer: null,
  autoplaySpeedMs: 800,
  // v3.8 Chess.com-Style Review / Coach
  analyzeSubtab: 'analysis',
  showMoves: null,
  retryMode: null,
  // v5.0 UI, Premove, Opening Explorer, Arena & Review Speed
  compactArrows: true,
  estimatedWdl: true,
  premove: null,
  premoveQueue: [],
  premoveFrom: null,
  reviewSpeed: 'standard',
  bookMoves: [],
  // v6.0 Extensions
  pieceSet: 'neo',
  autoQueen: false,
  customModels: loadJsonStorage(CUSTOM_MODELS_KEY, []),
  activeCustomId: null,
  trainerCategory: 'brilliant',
  availableEngines: [],
  installedEngineModels: [],
  gameoverDismissed: false,
  gameSavedForCurrentId: false,
  gameId: `g-${Date.now()}`,
  autoLiveEval: true,
  lastArchivedGameId: null,
  lastArchivedSource: null,
  lastArchivedModels: { w: null, b: null },
  recordedPersonalBrilliants: 0,
  recordedArenaBrilliants: { w: 0, b: 0 },
  archiveTab: 'games',
  arena: {
    running: false,
    paused: false,
    whiteModel: 'trickieless',
    blackModel: 'gambitless',
    baseWhiteModel: 'trickieless',
    baseBlackModel: 'gambitless',
    depth: 12,
    delayMs: 500,
    useBook: true,
    antiDraw: true,
    contemptLevel: 1,
    adjudicate: true,
    adjudicationStreak: { side: null, plies: 0, drawPlies: 0, deadDrawPlies: 0 },
    startPack: 'tcec_battle',
    currentStartName: '',
    seriesTotal: 4,
    seriesPlayed: 0,
    seriesScore: { aWins: 0, bWins: 0, draws: 0 },
    whiteEngine: '',
    blackEngine: '',
    tournamentQueue: null,
    inTournament: false,
    tournament: null,
    activeMatchId: null,
    tournamentTab: 'setup',
    parallelMode: false,
    viewMode: 'grid',
    focusedSlotIndex: 0,
    slots: [],
    tournamentConfig: {
      format: 'swiss',
      rounds: 4,
      doubleRound: false,
      focusId: 'dirtyless',
      kothGames: 8,
      parallelBoards: 4,
      participants: ['pure', 'dirtyless', 'trickieless', 'gambitless', 'checkless', 'aggressive', 'crazy', 'brilliant']
    },
    abortController: null,
    timerId: null,
    runToken: 0
  }
};

export const boardCells = [];

export const el = {
  workspace: document.querySelector('.workspace'),
  boardStage: document.querySelector('.board-stage'),
  arenaFocusStrip: document.getElementById('arena-focus-strip'),
  arenaMultiboard: document.getElementById('arena-multiboard'),
  multiboardTitle: document.getElementById('multiboard-title'),
  multiboardGrid: document.getElementById('multiboard-grid'),
  btnMultiboardStandings: document.getElementById('btn-multiboard-standings'),
  btnMultiboardFocus: document.getElementById('btn-multiboard-focus'),
  tabPlay: document.getElementById('tab-play'),
  tabAnalyze: document.getElementById('tab-analyze'),
  tabPure: document.getElementById('tab-pure'),
  tabArena: document.getElementById('tab-arena'),
  tabTrainer: document.getElementById('tab-trainer'),
  btnOpenArchive: document.getElementById('btn-open-archive'),
  btnOpenSettings: document.getElementById('btn-open-settings'),
  btnSettingsSummaryOpen: document.getElementById('btn-settings-summary-open'),
  btnCloseSettings: document.getElementById('btn-close-settings'),
  settingsModal: document.getElementById('settings-modal'),
  settingsSummaryText: document.getElementById('settings-summary-text'),
  settingCompactArrows: document.getElementById('setting-compact-arrows'),
  settingEstWdl: document.getElementById('setting-est-wdl'),
  settingAutoQueen: document.getElementById('setting-auto-queen'),
  settingAutoLiveEval: document.getElementById('setting-auto-live-eval'),
  selectPieceSet: document.getElementById('select-piece-set'),
  selectReviewSpeed: document.getElementById('select-review-speed'),
  btnChess960: document.getElementById('btn-chess960'),
  bookExplorer: document.getElementById('book-explorer'),
  bookExplorerMoves: document.getElementById('book-explorer-moves'),
  gameoverOverlay: document.getElementById('gameover-overlay'),
  gameoverTitle: document.getElementById('gameover-title'),
  gameoverSub: document.getElementById('gameover-sub'),
  gameoverLiveNote: document.getElementById('gameover-live-note'),
  gameoverStats: document.getElementById('gameover-stats'),
  btnGameoverRematch: document.getElementById('btn-gameover-rematch'),
  btnGameoverReview: document.getElementById('btn-gameover-review'),
  btnGameoverClose: document.getElementById('btn-gameover-close'),
  arenaControls: document.getElementById('arena-controls'),
  arenaWhiteModel: document.getElementById('arena-white-model'),
  arenaBlackModel: document.getElementById('arena-black-model'),
  btnArenaSwap: document.getElementById('btn-arena-swap'),
  arenaStartPack: document.getElementById('arena-start-pack'),
  arenaSeriesTotal: document.getElementById('arena-series-total'),
  arenaDepth: document.getElementById('arena-depth'),
  arenaDelay: document.getElementById('arena-delay'),
  arenaUseBook: document.getElementById('arena-use-book'),
  arenaAntiDraw: document.getElementById('arena-anti-draw'),
  arenaContempt: document.getElementById('arena-contempt'),
  arenaAdjudicate: document.getElementById('arena-adjudicate'),
  arenaEnginesRow: document.getElementById('arena-engines-row'),
  arenaWhiteEngine: document.getElementById('arena-white-engine'),
  arenaBlackEngine: document.getElementById('arena-black-engine'),
  arenaScoreboard: document.getElementById('arena-scoreboard'),
  arenaTournamentMini: document.getElementById('arena-tournament-mini'),
  btnArenaStart: document.getElementById('btn-arena-start'),
  btnArenaTournament: document.getElementById('btn-arena-tournament'),
  btnArenaTournamentStandings: document.getElementById('btn-arena-tournament-standings'),
  btnArenaViewToggle: document.getElementById('btn-arena-view-toggle'),
  btnArenaPause: document.getElementById('btn-arena-pause'),
  btnArenaStop: document.getElementById('btn-arena-stop'),
  btnArenaReview: document.getElementById('btn-arena-review'),
  btnArenaLeaderboard: document.getElementById('btn-arena-leaderboard'),
  arenaStatus: document.getElementById('arena-status'),
  pureControls: document.getElementById('pure-controls'),
  pureEngineBadge: document.getElementById('pure-engine-badge'),
  btnSwitchReckless: document.getElementById('btn-switch-reckless'),
  pureTelDepth: document.getElementById('pure-tel-depth'),
  pureTelNodes: document.getElementById('pure-tel-nodes'),
  pureTelNps: document.getElementById('pure-tel-nps'),
  pureTelHash: document.getElementById('pure-tel-hash'),
  pureHashFill: document.getElementById('pure-hash-fill'),
  pureTelTime: document.getElementById('pure-tel-time'),
  pureTelTbhits: document.getElementById('pure-tel-tbhits'),
  btnPureMaxHw: document.getElementById('btn-pure-max-hw'),
  btnPureToggle: document.getElementById('btn-pure-toggle'),
  btnPureClearHash: document.getElementById('btn-pure-clear-hash'),
  btnPureApply: document.getElementById('btn-pure-apply'),
  pureTargetBtns: [...document.querySelectorAll('.pure-target-btn')],
  purePvBtns: [...document.querySelectorAll('.pure-pv-btn')],
  purePvBox: document.getElementById('pure-pv-box'),
  purePvLine: document.getElementById('pure-pv-line'),
  pureFenInput: document.getElementById('pure-fen-input'),
  btnPureLoadFen: document.getElementById('btn-pure-load-fen'),
  selectTheme: document.getElementById('select-theme'),
  btnSound: document.getElementById('btn-sound'),
  statusPill: document.getElementById('status-pill'),
  statusLabel: document.getElementById('status-label'),
  engineBanner: document.getElementById('engine-banner'),
  engineBannerText: document.getElementById('engine-banner-text'),
  capturedTop: document.getElementById('captured-top'),
  capturedBottom: document.getElementById('captured-bottom'),
  openingBadge: document.getElementById('opening-badge'),
  clockTop: document.getElementById('clock-top'),
  clockBottom: document.getElementById('clock-bottom'),
  evalBar: document.getElementById('eval-bar'),
  evalBarWhite: document.getElementById('eval-bar-white'),
  evalLabelTop: document.getElementById('eval-label-top'),
  evalLabelBottom: document.getElementById('eval-label-bottom'),
  board: document.getElementById('chessboard'),
  overlayUserHighlights: document.getElementById('overlay-user-highlights'),
  overlayArrows: document.getElementById('overlay-arrows'),
  overlayUserArrows: document.getElementById('overlay-user-arrows'),
  overlayLabels: document.getElementById('overlay-labels'),
  overlayBadges: document.getElementById('overlay-badges'),
  turnSwatch: document.getElementById('turn-swatch'),
  turnText: document.getElementById('turn-text'),
  btnToggleArrows: document.getElementById('btn-toggle-arrows'),
  btnToggleHints: document.getElementById('btn-toggle-hints'),
  btnThreat: document.getElementById('btn-threat'),
  btnArchitect: document.getElementById('btn-architect'),
  btnNewGame: document.getElementById('btn-new-game'),
  btnUndo: document.getElementById('btn-undo'),
  btnFlip: document.getElementById('btn-flip'),
  verdictPanel: document.getElementById('verdict-panel'),
  verdictMode: document.getElementById('verdict-mode'),
  verdictMotif: document.getElementById('verdict-motif'),
  verdictVerified: document.getElementById('verdict-verified'),
  verdictNps: document.getElementById('verdict-nps'),
  verdictDepth: document.getElementById('verdict-depth'),
  verdictScore: document.getElementById('verdict-score'),
  verdictMove: document.getElementById('verdict-move'),
  verdictBadge: document.getElementById('verdict-badge'),
  verdictSetupBadge: document.getElementById('verdict-setup-badge'),
  verdictReason: document.getElementById('verdict-reason'),
  verdictReasons: document.getElementById('verdict-reasons'),
  architectPlan: document.getElementById('architect-plan'),
  architectTitle: document.getElementById('architect-title'),
  architectLossChip: document.getElementById('architect-loss-chip'),
  architectHorizonChip: document.getElementById('architect-horizon-chip'),
  architectGoals: document.getElementById('architect-goals'),
  architectRoadmap: document.getElementById('architect-roadmap'),
  btnPauseAnalysis: document.getElementById('btn-pause-analysis'),
  btnSaveBrilliant: document.getElementById('btn-save-brilliant'),
  btnApplyBest: document.getElementById('btn-apply-best'),
  wdlBarWrap: document.getElementById('wdl-bar-wrap'),
  wdlWin: document.getElementById('wdl-win'),
  wdlDraw: document.getElementById('wdl-draw'),
  wdlLoss: document.getElementById('wdl-loss'),
  wdlWinTxt: document.getElementById('wdl-win-txt'),
  wdlDrawTxt: document.getElementById('wdl-draw-txt'),
  wdlLossTxt: document.getElementById('wdl-loss-txt'),
  modePickerPanel: document.getElementById('mode-picker-panel'),
  modePills: [...document.querySelectorAll('.mode-pill')],
  modeDesc: document.getElementById('mode-desc'),
  modeLimitChip: document.getElementById('mode-limit-chip'),
  playControls: document.getElementById('play-controls'),
  btnToggleEnginePlay: document.getElementById('btn-toggle-engine-play'),
  sidePickerWrap: document.getElementById('side-picker-wrap'),
  btnSideWhite: document.getElementById('btn-side-white'),
  btnSideBlack: document.getElementById('btn-side-black'),
  selectClock: document.getElementById('select-clock'),
  btnEngineMove: document.getElementById('btn-engine-move'),
  eloWrap: document.getElementById('elo-wrap'),
  settingElo: document.getElementById('setting-elo'),
  valElo: document.getElementById('val-elo'),
  analyzeControls: document.getElementById('analyze-controls'),
  subtabReview: document.getElementById('subtab-review'),
  subtabAnalysis: document.getElementById('subtab-analysis'),
  analyzeToolsPane: document.getElementById('analyze-tools-pane'),
  analyzeReviewPane: document.getElementById('analyze-review-pane'),
  coachCard: document.getElementById('coach-card'),
  coachBadge: document.getElementById('coach-badge'),
  coachHeadline: document.getElementById('coach-headline'),
  coachText: document.getElementById('coach-text'),
  coachActions: document.getElementById('coach-actions'),
  btnCoachShow: document.getElementById('btn-coach-show'),
  btnCoachRetry: document.getElementById('btn-coach-retry'),
  btnCoachNext: document.getElementById('btn-coach-next'),
  showMovesBar: document.getElementById('show-moves-bar'),
  btnShowPrev: document.getElementById('btn-show-prev'),
  btnShowNext: document.getElementById('btn-show-next'),
  showMovesStep: document.getElementById('show-moves-step'),
  btnShowExit: document.getElementById('btn-show-moves-exit'),
  retryBar: document.getElementById('retry-bar'),
  retryStatus: document.getElementById('retry-status'),
  btnRetryHint: document.getElementById('btn-retry-hint'),
  btnRetrySolution: document.getElementById('btn-retry-solution'),
  btnRetryCancel: document.getElementById('btn-retry-cancel'),
  btnOnlineImport: document.getElementById('btn-online-import'),
  onlineImportPanel: document.getElementById('online-import-panel'),
  importPlatform: document.getElementById('import-platform'),
  importUsername: document.getElementById('import-username'),
  btnFetchGames: document.getElementById('btn-fetch-games'),
  importStatus: document.getElementById('import-status'),
  importedGamesList: document.getElementById('imported-games-list'),
  btnBoardEditor: document.getElementById('btn-board-editor'),
  btnGameReview: document.getElementById('btn-game-review'),
  editorPanel: document.getElementById('editor-panel'),
  editorPalette: document.getElementById('editor-palette'),
  editorTurn: document.getElementById('editor-turn'),
  editorCk: document.getElementById('editor-ck'),
  editorCq: document.getElementById('editor-cq'),
  editorBk: document.getElementById('editor-bk'),
  editorBq: document.getElementById('editor-bq'),
  editorStatus: document.getElementById('editor-status'),
  btnEditorStart: document.getElementById('btn-editor-start'),
  btnEditorKings: document.getElementById('btn-editor-kings'),
  btnEditorClear: document.getElementById('btn-editor-clear'),
  btnEditorCancel: document.getElementById('btn-editor-cancel'),
  btnEditorApply: document.getElementById('btn-editor-apply'),
  presetGrid: document.getElementById('preset-grid'),
  fenInput: document.getElementById('fen-input'),
  btnLoadFen: document.getElementById('btn-load-fen'),
  btnAnalyze: document.getElementById('btn-analyze'),
  reviewSummary: document.getElementById('review-summary'),
  reviewProgressWrap: document.getElementById('review-progress-wrap'),
  reviewProgressBar: document.getElementById('review-progress-bar'),
  reviewProgressText: document.getElementById('review-progress-text'),
  reviewResults: document.getElementById('review-results'),
  accWhiteVal: document.getElementById('acc-white-val'),
  accBlackVal: document.getElementById('acc-black-val'),
  ratingWhiteVal: document.getElementById('rating-white-val'),
  ratingBlackVal: document.getElementById('rating-black-val'),
  reviewPhases: document.getElementById('review-phases'),
  reviewCounts: document.getElementById('review-counts'),
  btnStartGuided: document.getElementById('btn-start-guided-review'),
  reviewMoments: document.getElementById('review-moments'),
  trainerControls: document.getElementById('trainer-controls'),
  trainerProgress: document.getElementById('trainer-progress'),
  trainerStreak: document.getElementById('trainer-streak'),
  trainerTitle: document.getElementById('trainer-title'),
  trainerSub: document.getElementById('trainer-sub'),
  trainerFeedback: document.getElementById('trainer-feedback'),
  btnTrainerHint1: document.getElementById('btn-trainer-hint1'),
  btnTrainerHint2: document.getElementById('btn-trainer-hint2'),
  btnTrainerSolution: document.getElementById('btn-trainer-solution'),
  btnTrainerReset: document.getElementById('btn-trainer-reset'),
  btnTrainerPrev: document.getElementById('btn-trainer-prev'),
  btnTrainerNext: document.getElementById('btn-trainer-next'),
  multipvPanel: document.getElementById('multipv-panel'),
  multipvCount: document.getElementById('multipv-count'),
  multipvList: document.getElementById('multipv-list'),
  historyPanel: document.getElementById('history-panel'),
  evalChart: document.getElementById('eval-chart'),
  evalChartTooltip: document.getElementById('eval-chart-tooltip'),
  btnNavStart: document.getElementById('btn-nav-start'),
  btnNavPrev: document.getElementById('btn-nav-prev'),
  btnNavNext: document.getElementById('btn-nav-next'),
  btnNavEnd: document.getElementById('btn-nav-end'),
  navPlyLabel: document.getElementById('nav-ply-label'),
  variationBar: document.getElementById('variation-bar'),
  moveList: document.getElementById('move-list'),
  btnCopyFen: document.getElementById('btn-copy-fen'),
  btnCopyPgn: document.getElementById('btn-copy-pgn'),
  btnToggleIo: document.getElementById('btn-toggle-io'),
  ioDrawer: document.getElementById('io-drawer'),
  pgnInput: document.getElementById('pgn-input'),
  btnImportData: document.getElementById('btn-import-data'),
  settingDepth: document.getElementById('setting-depth'),
  settingMultiPV: document.getElementById('setting-multipv'),
  settingTolerance: document.getElementById('setting-tolerance'),
  settingOpeningBook: document.getElementById('setting-opening-book'),
  settingSacrificeProbe: document.getElementById('setting-sacrifice-probe'),
  settingBrilliantHunt: document.getElementById('setting-brilliant-hunt'),
  settingDeepVerify: document.getElementById('setting-deep-verify'),
  settingThreads: document.getElementById('setting-threads'),
  settingHash: document.getElementById('setting-hash'),
  settingSyzygy: document.getElementById('setting-syzygy'),
  selectEngine: document.getElementById('select-engine'),
  hwHint: document.getElementById('hw-hint'),
  btnApplyHw: document.getElementById('btn-apply-hw'),
  strengthBtns: [...document.querySelectorAll('.strength-btn')],
  valDepth: document.getElementById('val-depth'),
  valMultiPV: document.getElementById('val-multipv'),
  valTolerance: document.getElementById('val-tolerance'),
  btnOpenModels: document.getElementById('btn-open-models'),
  btnOpenEngineStore: document.getElementById('btn-open-engine-store'),
  btnOpenCustomModel: document.getElementById('btn-open-custom-model'),
  modePillsCustomWrap: document.getElementById('mode-pills-custom-wrap'),
  modePillsCustom: document.getElementById('mode-pills-custom'),
  btnArenaModels: document.getElementById('btn-arena-models'),
  modelsModal: document.getElementById('models-modal'),
  btnCloseModels: document.getElementById('btn-close-models'),
  modelsModalBody: document.getElementById('models-modal-body'),
  archiveModal: document.getElementById('archive-modal'),
  btnCloseArchive: document.getElementById('btn-close-archive'),
  archiveTabGames: document.getElementById('archive-tab-games'),
  archiveTabStats: document.getElementById('archive-tab-stats'),
  archiveModalBody: document.getElementById('archive-modal-body'),
  customModelModal: document.getElementById('custom-model-modal'),
  btnCloseCustomModel: document.getElementById('btn-close-custom-model'),
  customModelForm: document.getElementById('custom-model-form'),
  customModelList: document.getElementById('custom-model-list'),
  tournamentModal: document.getElementById('tournament-modal'),
  btnCloseTournament: document.getElementById('btn-close-tournament'),
  tournamentTabSetup: document.getElementById('tournament-tab-setup'),
  tournamentTabStandings: document.getElementById('tournament-tab-standings'),
  tournamentSetupPane: document.getElementById('tournament-setup-pane'),
  tournamentStandingsPane: document.getElementById('tournament-standings-pane'),
  tournFormat: document.getElementById('tourn-format'),
  tournFormatDesc: document.getElementById('tourn-format-desc'),
  tournOptRoundsWrap: document.getElementById('tourn-opt-rounds-wrap'),
  tournRounds: document.getElementById('tourn-rounds'),
  tournOptDoubleWrap: document.getElementById('tourn-opt-double-wrap'),
  tournDouble: document.getElementById('tourn-double'),
  tournOptFocusWrap: document.getElementById('tourn-opt-focus-wrap'),
  tournFocus: document.getElementById('tourn-focus'),
  tournOptKothWrap: document.getElementById('tourn-opt-koth-wrap'),
  tournKothGames: document.getElementById('tourn-koth-games'),
  tournParallel: document.getElementById('tourn-parallel'),
  tournRosterGrid: document.getElementById('tourn-roster-grid'),
  tournRosterCount: document.getElementById('tourn-roster-count'),
  btnTournLaunch: document.getElementById('btn-tourn-launch'),
  tournamentStandingsBody: document.getElementById('tournament-standings-body'),
  btnCoachToPuzzle: document.getElementById('btn-coach-to-puzzle'),
  btnDownloadPgn: document.getElementById('btn-download-pgn'),
  trainerCatBtns: [...document.querySelectorAll('.trainer-cat-btn')],
  btnTrainerPlayEndgame: document.getElementById('btn-trainer-play-endgame'),
  arenaWhiteDesc: document.getElementById('arena-white-desc'),
  arenaBlackDesc: document.getElementById('arena-black-desc'),
  promoModal: document.getElementById('promotion-modal'),
  promoGrid: document.getElementById('promo-grid'),
  btnPromoCancel: document.getElementById('btn-promo-cancel'),
  // v7.0 Refs
  btnOpenCommand: document.getElementById('btn-open-command'),
  btnOpenShortcuts: document.getElementById('btn-open-shortcuts'),
  btnNavAutoplay: document.getElementById('btn-nav-autoplay'),
  selectAutoplaySpeed: document.getElementById('select-autoplay-speed'),
  btnRunBenchmark: document.getElementById('btn-run-benchmark'),
  benchResult: document.getElementById('bench-result'),
  archiveTabTournaments: document.getElementById('archive-tab-tournaments'),
  cmEditId: document.getElementById('cm-edit-id'),
  btnCmCancelEdit: document.getElementById('btn-cm-cancel-edit'),
  commandModal: document.getElementById('command-modal'),
  cmdInput: document.getElementById('cmd-input'),
  cmdList: document.getElementById('cmd-list'),
  btnCloseCommand: document.getElementById('btn-close-command'),
  shortcutsModal: document.getElementById('shortcuts-modal'),
  btnCloseShortcuts: document.getElementById('btn-close-shortcuts'),
  btnOpenLichess: document.getElementById('btn-open-lichess'),
  // v9.0 Refs
  btnOpenWeakness: document.getElementById('btn-open-weakness'),
  btnBlindfold: document.getElementById('btn-blindfold'),
  btnBlindfoldPeek: document.getElementById('btn-blindfold-peek'),
  btnHandBrain: document.getElementById('btn-hand-brain'),
  selectHandicap: document.getElementById('select-handicap'),
  brainBanner: document.getElementById('brain-banner'),
  brainPieceText: document.getElementById('brain-piece-text'),
  btnScanImportedWeakness: document.getElementById('btn-scan-imported-weakness'),
  btnDailyChallenge: document.getElementById('btn-daily-challenge'),
  dailyChallengeStatus: document.getElementById('daily-challenge-status'),
  engineManagerList: document.getElementById('engine-manager-list'),
  btnRescanEngines: document.getElementById('btn-rescan-engines'),
  engineDownloadList: document.getElementById('engine-download-list'),
  weaknessModal: document.getElementById('weakness-modal'),
  btnCloseWeakness: document.getElementById('btn-close-weakness'),
  weaknessUsername: document.getElementById('weakness-username'),
  btnScanArchiveWeakness: document.getElementById('btn-scan-archive-weakness'),
  btnScanOnlineWeakness: document.getElementById('btn-scan-online-weakness'),
  btnResetWeakness: document.getElementById('btn-reset-weakness'),
  weaknessSummary: document.getElementById('weakness-summary'),
  weaknessBars: document.getElementById('weakness-bars'),
  weaknessOpenings: document.getElementById('weakness-openings'),
  weaknessTips: document.getElementById('weakness-tips'),
  btnPlayNemesis: document.getElementById('btn-play-nemesis'),
  btnExportWeaknessPuzzles: document.getElementById('btn-export-weakness-puzzles'),
  toast: document.getElementById('toast')
};

let toastTimer = null;
export function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 2400);
}

export function getActiveCustomProfile(id = state.activeCustomId) {
  if (!id || !Array.isArray(state.customModels)) return null;
  return state.customModels.find((m) => m.id === id) || null;
}

export function getAllPuzzles() {
  if (state.trainerCategory === 'endgame') return ENDGAME_DRILLS;
  if (state.trainerCategory === 'opening') return OPENING_DRILLS;
  return [...BRILLIANT_PUZZLES, ...state.savedBrilliants];
}

export function getCurrentPuzzle() {
  const list = getAllPuzzles();
  if (list.length === 0) return null;
  const idx = ((state.trainerIdx % list.length) + list.length) % list.length;
  state.trainerIdx = idx;
  return list[idx];
}

export function isHumanTurn() {
  if (state.mode === 'analyze' || state.mode === 'pure' || state.mode === 'trainer' || !state.engineAutoPlay) return true;
  return state.chess.turn() === state.playerColor;
}

export function getLastViewedMove() {
  if (state.viewPly <= 0 || state.viewPly > state.moves.length) return null;
  return state.moves[state.viewPly - 1];
}

export function getSearchSettings() {
  if (state.mode === 'pure') {
    const pureInf = Boolean(state.pureInfinite);
    return {
      depth: pureInf ? 40 : (Math.max(6, Math.min(50, Number(state.pureDepth) || 32))),
      multiPV: Math.max(1, Math.min(3, Number(state.pureMultiPV) || 1)),
      brilliantToleranceCp: 0,
      brilliantHunt: false,
      deepVerify: false,
      useOpeningBook: false,
      sacrificeProbe: false,
      brilliantLookahead: false,
      infinite: pureInf,
      architectMode: false,
      pureMode: true,
      style: 'pure',
      elo: state.elo
    };
  }
  if (state.style === 'pure') {
    return {
      depth: parseInt(el.settingDepth.value, 10) || 20,
      multiPV: 1,
      brilliantToleranceCp: 0,
      brilliantHunt: false,
      deepVerify: false,
      useOpeningBook: false,
      sacrificeProbe: false,
      brilliantLookahead: false,
      infinite: Boolean(state.infiniteMode),
      architectMode: false,
      pureMode: true,
      style: 'pure',
      elo: state.elo
    };
  }
  const probeEnabled = Boolean(el.settingSacrificeProbe?.checked ?? true);
  const customProfile = state.style === 'custom' ? getActiveCustomProfile() : null;
  const weaknessProfile = state.style === 'nemesis' && state.weaknessProfile ? state.weaknessProfile : null;
  return {
    depth: parseInt(el.settingDepth.value, 10) || 20,
    multiPV: parseInt(el.settingMultiPV.value, 10) || 6,
    brilliantToleranceCp: Number.isFinite(parseInt(el.settingTolerance.value, 10))
      ? parseInt(el.settingTolerance.value, 10)
      : 35,
    brilliantHunt: Boolean(el.settingBrilliantHunt?.checked),
    deepVerify: Boolean(el.settingDeepVerify?.checked),
    useOpeningBook: Boolean(el.settingOpeningBook?.checked),
    sacrificeProbe: probeEnabled,
    brilliantLookahead: probeEnabled,
    infinite: Boolean(state.infiniteMode),
    architectMode: Boolean(state.architectMode),
    pureMode: false,
    style: state.style,
    ...(customProfile ? { customProfile } : {}),
    ...(weaknessProfile ? { weaknessProfile } : {}),
    elo: state.elo
  };
}

export function makeAnalysisCacheKey(fen, s) {
  let wpHash = '';
  if (s.style === 'nemesis' && s.weaknessProfile?.weights) {
    const w = s.weaknessProfile.weights;
    wpHash = `|wp:${w.kingAttack ?? 0},${w.forks ?? 0},${w.pins ?? 0},${w.endgame ?? 0},${w.queenPress ?? 0},${w.chaos ?? 0}`;
  }
  return `${fen}|${s.multiPV}|${s.brilliantToleranceCp}|${s.brilliantHunt ? 1 : 0}|${s.deepVerify ? 1 : 0}|${s.architectMode ? 1 : 0}|${s.sacrificeProbe ? 1 : 0}|${s.style || 'brilliant'}|${s.pureMode ? 1 : 0}${wpHash}`;
}

export function getCachedAnalysis(key, minDepth = 0) {
  const entry = state.analysisCache.get(key);
  if (!entry) return null;
  if ((entry.depth || 0) < minDepth) return null;
  return entry;
}

export function setCachedAnalysis(key, result) {
  if (!result) return;
  const prev = state.analysisCache.get(key);
  if (prev && (prev.depth || 0) > (result.depth || 0) && !result.verified) return;
  state.analysisCache.delete(key);
  state.analysisCache.set(key, result);
  while (state.analysisCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = state.analysisCache.keys().next().value;
    state.analysisCache.delete(oldestKey);
  }
}

export function clearAnalysisCache() {
  state.analysisCache.clear();
}

export function persistGameState() {
  if (state.mode === 'trainer' || state.editorActive) return;
  try {
    saveJsonStorage(GAME_STORAGE_KEY, {
      baseFen: state.baseFen,
      moves: state.moves,
      viewPly: state.viewPly,
      orientation: state.orientation,
      playerColor: state.playerColor,
      variations: state.variations.map((v) => ({
        id: v.id,
        label: v.label,
        startPly: v.startPly,
        baseFen: v.baseFen,
        moves: v.moves
      }))
    });
  } catch {
    // ignore
  }
}

export function restoreGameState() {
  const g = loadJsonStorage(GAME_STORAGE_KEY, null);
  if (!g || !Array.isArray(g.moves) || !g.baseFen) return false;
  try {
    const c = new Chess(g.baseFen);
    for (const mv of g.moves) {
      const m = c.move({ from: mv.from, to: mv.to, ...(mv.promotion ? { promotion: mv.promotion } : {}) });
      if (!m) return false;
    }
    state.baseFen = g.baseFen;
    state.moves = g.moves;
    state.viewPly = Math.max(0, Math.min(g.moves.length, Number(g.viewPly) || g.moves.length));
    state.orientation = (g.moves.length === 0 && !state.engineAutoPlay) ? 'w' : (g.orientation === 'b' ? 'b' : 'w');
    state.playerColor = g.playerColor === 'b' ? 'b' : 'w';
    state.variations = Array.isArray(g.variations) ? g.variations : [];
    const viewChess = new Chess(state.baseFen);
    for (let i = 0; i < state.viewPly; i++) {
      const mv = state.moves[i];
      viewChess.move({ from: mv.from, to: mv.to, ...(mv.promotion ? { promotion: mv.promotion } : {}) });
    }
    state.chess = viewChess;
    return true;
  } catch {
    return false;
  }
}
