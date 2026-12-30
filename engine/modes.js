import { Chess } from 'chess.js';
import {
  PIECE_VALUES,
  compareCandidates,
  fenCorePrefix,
  findKingSquareOnBoard,
  isDeadMinorEndgame,
  manhattanDist,
  parseUciMove
} from './utils.js';
import {
  candidateMoverWinProb,
  formsBatteryTowardKing,
  isQueenTradeMove,
  kingZonePressure
} from './setup.js';
import {
  buildRecentFenCounts,
  evaluateBishoplessCandidate,
  evaluateCenterlessCandidate,
  evaluateChecklessCandidate,
  evaluateCustomCandidate,
  evaluateDirtylessCandidate,
  evaluateDrawlessCandidate,
  evaluateEndgamelessCandidate,
  evaluateEngineLegendCandidate,
  evaluateFortresslessCandidate,
  evaluateGambitlessCandidate,
  evaluateKinglessCandidate,
  evaluateKnightlessCandidate,
  evaluateLoselessCandidate,
  evaluateNemesisCandidate,
  evaluatePawnlessCandidate,
  evaluateQueenlessCandidate,
  evaluateSpeedlessCandidate,
  evaluateTradelessCandidate,
  evaluateTrickielessCandidate
} from './recklessModels.js';

export {
  buildRecentFenCounts,
  evaluateBishoplessCandidate,
  evaluateCenterlessCandidate,
  evaluateChecklessCandidate,
  evaluateCustomCandidate,
  evaluateDirtylessCandidate,
  evaluateDrawlessCandidate,
  evaluateEndgamelessCandidate,
  evaluateEngineLegendCandidate,
  evaluateFortresslessCandidate,
  evaluateGambitlessCandidate,
  evaluateKinglessCandidate,
  evaluateKnightlessCandidate,
  evaluateLoselessCandidate,
  evaluateNemesisCandidate,
  evaluatePawnlessCandidate,
  evaluateQueenlessCandidate,
  evaluateSpeedlessCandidate,
  evaluateTradelessCandidate,
  evaluateTrickielessCandidate
};

export const PLAY_MODES = {
  pure: {
    id: 'pure',
    group: 'reckless',
    label: 'Reckless Max',
    shortLabel: 'Reckless Max',
    badge: '⚡ Max Power',
    accent: '#ff7a18',
    limitLabel: '0 cp · 100% Raw',
    maxLossCp: 0,
    maxWinDropPct: 0,
    minEvalCp: null,
    minMultiPV: 1,
    pureEngine: true,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: '100% reine Engine-Stärke (MultiPV 1, kein Opfer-Overhead, kein Abbruch, volle Hardware).'
  },
  trickieless: {
    id: 'trickieless',
    group: 'reckless',
    label: 'Trickieless',
    shortLabel: 'Trickieless',
    badge: '🎭 Trickieless',
    accent: '#ff4d94',
    limitLabel: '≤ 28 cp',
    maxLossCp: 28,
    maxWinDropPct: 2.8,
    minEvalCp: -60,
    minMultiPV: 8,
    sacrificeProbe: true,
    brilliantLookahead: true,
    brilliantHunt: true,
    architectMode: false,
    description: 'Giftige, hinterhältige Taktik-Züge, Doppelangriffe & versteckte Fallen (≤ 28 cp).'
  },
  dirtyless: {
    id: 'dirtyless',
    group: 'reckless',
    label: 'Dirtyless',
    shortLabel: 'Dirtyless',
    badge: '☠️ Dirtyless',
    accent: '#cddc39',
    limitLabel: '≤ 55 cp',
    maxLossCp: 55,
    maxWinDropPct: 5.5,
    minEvalCp: -90,
    minMultiPV: 10,
    sacrificeProbe: true,
    brilliantLookahead: true,
    brilliantHunt: true,
    architectMode: false,
    description: 'Richtig dreckiges Straßen-Schach: Giftköder, Scheinopfer, Fesselungen, Abzugsschachs, Damen-Belästigung & Swindle-Chaos (≤ 55 cp).'
  },
  drawless: {
    id: 'drawless',
    group: 'reckless',
    label: 'Drawless',
    shortLabel: 'Drawless',
    badge: '⚖️ Drawless',
    accent: '#7c9cb0',
    limitLabel: 'Ziel 0.00',
    maxLossCp: null,
    maxWinDropPct: null,
    minEvalCp: -35,
    minMultiPV: 8,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Gleichgewichts-Meister: hält die Bewertung aktiv nahe 0.00 (Equal), vereinfacht & vermeidet Patzer.'
  },
  endgameless: {
    id: 'endgameless',
    group: 'reckless',
    label: 'Endgameless',
    shortLabel: 'Endgameless',
    badge: '♟️ Endgameless',
    accent: '#4db6ac',
    limitLabel: '≤ 15 cp',
    maxLossCp: 15,
    maxWinDropPct: 1.5,
    minEvalCp: -60,
    minMultiPV: 6,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Endspiel-Techniker: forciert Damentausch, Freibauern & Königszentralisierung (≤ 15 cp).'
  },
  gambitless: {
    id: 'gambitless',
    group: 'reckless',
    label: 'Gambitless',
    shortLabel: 'Gambitless',
    badge: '🔥 Gambitless',
    accent: '#ff9800',
    limitLabel: '≤ 35 cp',
    maxLossCp: 35,
    maxWinDropPct: 3.8,
    minEvalCp: -60,
    minMultiPV: 8,
    sacrificeProbe: true,
    brilliantLookahead: true,
    brilliantHunt: true,
    architectMode: false,
    description: 'Romantischer Initiative-Gambler: sucht aktive Bauern- & Figurenopfer und Tempo-Druck (≤ 35 cp).'
  },
  fortressless: {
    id: 'fortressless',
    group: 'reckless',
    label: 'Fortressless',
    shortLabel: 'Fortressless',
    badge: '🏰 Fortressless',
    accent: '#90a4ae',
    limitLabel: '≤ 12 cp',
    maxLossCp: 12,
    maxWinDropPct: 1.2,
    minEvalCp: -60,
    minMultiPV: 6,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Unbezwingbare Festung & Prophylaxe: maximale Königssicherheit & solide Struktur (≤ 12 cp).'
  },
  checkless: {
    id: 'checkless',
    group: 'reckless',
    label: 'Checkless',
    shortLabel: 'Checkless',
    badge: '⚡ Checkless',
    accent: '#ff6e40',
    limitLabel: '≤ 60 cp',
    maxLossCp: 60,
    maxWinDropPct: 6.0,
    minEvalCp: -100,
    minMultiPV: 8,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: true,
    architectMode: false,
    description: 'Schach-Jäger: sucht Schachgebote, Doppelschachs & forcierende Züge (≤ 60 cp).'
  },
  pawnless: {
    id: 'pawnless',
    group: 'reckless',
    label: 'Pawnless',
    shortLabel: 'Pawnless',
    badge: '🏃 Pawnless',
    accent: '#66bb6a',
    limitLabel: '≤ 35 cp',
    maxLossCp: 35,
    maxWinDropPct: 3.5,
    minEvalCp: -60,
    minMultiPV: 8,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Bauernsturm-Spezialist: treibt Freibauern, Vorstöße & Verwandlungen voran (≤ 35 cp).'
  },
  tradeless: {
    id: 'tradeless',
    group: 'reckless',
    label: 'Tradeless',
    shortLabel: 'Tradeless',
    badge: '⚔️ Tradeless',
    accent: '#ab47bc',
    limitLabel: '≤ 30 cp',
    maxLossCp: 30,
    maxWinDropPct: 3.0,
    minEvalCp: -60,
    minMultiPV: 8,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Abtausch-Hasser: hält Damen & Figuren auf dem Brett und maximiert Spannung (≤ 30 cp).'
  },
  knightless: {
    id: 'knightless',
    group: 'reckless',
    label: 'Knightless',
    shortLabel: 'Knightless',
    badge: '🐴 Knightless',
    accent: '#f06292',
    limitLabel: '≤ 30 cp',
    maxLossCp: 30,
    maxWinDropPct: 3.0,
    minEvalCp: -60,
    minMultiPV: 8,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Springer-Künstler: liebt Vorposten, Springer-Gabeln, geschlossene Manöver & das Springerpaar (≤ 30 cp).'
  },
  bishopless: {
    id: 'bishopless',
    group: 'reckless',
    label: 'Bishopless',
    shortLabel: 'Bishopless',
    badge: '💎 Bishopless',
    accent: '#26c6da',
    limitLabel: '≤ 25 cp',
    maxLossCp: 25,
    maxWinDropPct: 2.5,
    minEvalCp: -60,
    minMultiPV: 8,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Läuferpaar-Meister: bewahrt das Läuferpaar, öffnet Diagonalen & baut Fianchetto-Batterien (≤ 25 cp).'
  },
  speedless: {
    id: 'speedless',
    group: 'reckless',
    label: 'Speedless',
    shortLabel: 'Speedless',
    badge: '🚀 Speedless',
    accent: '#ffab00',
    limitLabel: '≤ 25 cp',
    maxLossCp: 25,
    maxWinDropPct: 2.5,
    minEvalCp: -60,
    minMultiPV: 8,
    sacrificeProbe: true,
    brilliantLookahead: false,
    brilliantHunt: true,
    architectMode: false,
    description: 'Blitz-Mattjäger: maximiert Tempo, Entwicklung, schnelle Rochade & forcierende Schachs (≤ 25 cp).'
  },
  centerless: {
    id: 'centerless',
    group: 'reckless',
    label: 'Centerless',
    shortLabel: 'Centerless',
    badge: '🎯 Centerless',
    accent: '#9ccc65',
    limitLabel: '≤ 20 cp',
    maxLossCp: 20,
    maxWinDropPct: 2.0,
    minEvalCp: -50,
    minMultiPV: 6,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Zentrums-Diktator: dominiert d4/e4/d5/e5, stabile Bauernketten & zentrale Harmonie (≤ 20 cp).'
  },
  loseless: {
    id: 'loseless',
    group: 'fun',
    label: 'Loseless',
    shortLabel: 'Loseless',
    badge: '💀 Loseless',
    accent: '#e53935',
    limitLabel: 'Schlechtester Zug',
    maxLossCp: null,
    maxWinDropPct: null,
    minEvalCp: null,
    minMultiPV: 20,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Anti-Chess / Worstfish: sucht aktiv den objektiv schlechtesten legalen Zug.'
  },
  kingless: {
    id: 'kingless',
    group: 'fun',
    label: 'Kingless',
    shortLabel: 'Kingless',
    badge: '👑 Kingless',
    accent: '#ffd54f',
    limitLabel: 'Königsmarsch',
    maxLossCp: 220,
    maxWinDropPct: 20,
    minEvalCp: -250,
    minMultiPV: 10,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Bongcloud-Königsmarsch: schickt den eigenen König mutig vor ins Zentrum.'
  },
  randomless: {
    id: 'randomless',
    group: 'fun',
    label: 'Randomless',
    shortLabel: 'Randomless',
    badge: '🎲 Randomless',
    accent: '#29b6f6',
    limitLabel: 'Zufall ≤ 120 cp',
    maxLossCp: 120,
    maxWinDropPct: 12,
    minEvalCp: -150,
    minMultiPV: 10,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Unberechenbar: spielt einen gewichteten Zufallszug aus den soliden Kandidaten (≤ 120 cp).'
  },
  queenless: {
    id: 'queenless',
    group: 'fun',
    label: 'Queenless',
    shortLabel: 'Queenless',
    badge: '👸 Queenless',
    accent: '#ec407a',
    limitLabel: '≤ 50 cp',
    maxLossCp: 50,
    maxWinDropPct: 5.0,
    minEvalCp: -90,
    minMultiPV: 8,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Damen-Jäger: aktiviert die Dame früh, jagt die gegnerische Dame & dominiert im Zentrum (≤ 50 cp).'
  },
  brilliant: {
    id: 'brilliant',
    group: 'classic',
    label: 'Brillant',
    shortLabel: 'Brillant',
    badge: '!! Brillant',
    accent: '#1baca6',
    limitLabel: '≤ 25 cp',
    maxLossCp: 25,
    maxWinDropPct: 2.0,
    minEvalCp: -60,
    minMultiPV: 6,
    sacrificeProbe: true,
    brilliantLookahead: true,
    brilliantHunt: true,
    architectMode: false,
    description: 'Maximiert echte !!-Opfer & Opfer-Aufbau bei ≤ 25 cp Verlust.'
  },
  crazy: {
    id: 'crazy',
    group: 'classic',
    label: 'Crazy / Chaos',
    shortLabel: 'Crazy',
    badge: '⚡ Crazy',
    accent: '#b366ff',
    limitLabel: '≤ 25 cp',
    maxLossCp: 25,
    maxWinDropPct: 2.5,
    minEvalCp: -60,
    minMultiPV: 8,
    sacrificeProbe: true,
    brilliantLookahead: true,
    brilliantHunt: true,
    architectMode: false,
    description: 'Sucht maximale taktische Schärfe, Spannung & Komplikationen (≤ 25 cp, keine Patzer).'
  },
  aggressive: {
    id: 'aggressive',
    group: 'classic',
    label: 'Aggressiv',
    shortLabel: 'Aggressiv',
    badge: '🔥 Aggressiv',
    accent: '#ef5350',
    limitLabel: '≤ 18 cp',
    maxLossCp: 18,
    maxWinDropPct: 1.8,
    minEvalCp: -60,
    minMultiPV: 6,
    sacrificeProbe: true,
    brilliantLookahead: true,
    brilliantHunt: true,
    architectMode: false,
    description: 'Maximiert direkten Königsangriff, Batterien & Linienöffnung (≤ 18 cp).'
  },
  architect: {
    id: 'architect',
    group: 'classic',
    label: '10-Zug-Architekt',
    shortLabel: 'Architekt',
    badge: '📐 Architekt',
    accent: '#26c2ba',
    limitLabel: '≤ 10 cp',
    maxLossCp: 10,
    maxWinDropPct: 1.0,
    minEvalCp: -60,
    minMultiPV: 8,
    sacrificeProbe: true,
    brilliantLookahead: true,
    brilliantHunt: true,
    architectMode: true,
    description: 'Plant 10–12 Züge auf zukünftige Opfer mit Null-Verlust-Garantie (≤ 10 cp).'
  },
  trap: {
    id: 'trap',
    group: 'classic',
    label: 'Taktik-Falle',
    shortLabel: 'Falle',
    badge: '🎯 Falle',
    accent: '#f7c631',
    limitLabel: '≤ 40 cp',
    maxLossCp: 40,
    maxWinDropPct: 4.5,
    minEvalCp: -60,
    minMultiPV: 6,
    sacrificeProbe: true,
    brilliantLookahead: true,
    brilliantHunt: true,
    architectMode: false,
    description: 'Erzwingende Schachs, taktische Fallen & scharfe Drohungen (≤ 40 cp).'
  },
  nemesis: {
    id: 'nemesis',
    group: 'reckless',
    label: 'Nemesis',
    shortLabel: 'Nemesis',
    badge: '🎯 Nemesis',
    accent: '#ff1744',
    limitLabel: '≤ 35 cp · Anti-Du',
    maxLossCp: 35,
    maxWinDropPct: 3.5,
    minEvalCp: -90,
    minMultiPV: 8,
    sacrificeProbe: true,
    brilliantLookahead: false,
    brilliantHunt: true,
    architectMode: false,
    description: 'Analysiert dein persönliches Schwachstellen-Profil und steuert gezielt deine schwächsten Eröffnungen und Taktik-Lücken an (≤ 35 cp).'
  },
  sf19: {
    id: 'sf19',
    group: 'engines',
    label: 'Stockfish 19',
    shortLabel: 'SF 19',
    badge: '🐟 SF 19',
    accent: '#4caf50',
    limitLabel: '0 cp · SFNNv16',
    maxLossCp: 0,
    maxWinDropPct: 0.5,
    minEvalCp: null,
    minMultiPV: 3,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Neueste Stockfish-Generation (0 cp Präzision / echte Binary automatisch bei Installation).'
  },
  sf18: {
    id: 'sf18',
    group: 'engines',
    label: 'Stockfish 18',
    shortLabel: 'SF 18',
    badge: '🐟 SF 18',
    accent: '#66bb6a',
    limitLabel: '≤ 5 cp · Corr.',
    maxLossCp: 5,
    maxWinDropPct: 0.8,
    minEvalCp: -40,
    minMultiPV: 4,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Stockfish 18 Stil: Correction-History-Kontrolle, starke Festungs- & Patt-Erkennung (≤ 5 cp).'
  },
  sf17: {
    id: 'sf17',
    group: 'engines',
    label: 'Stockfish 17.1',
    shortLabel: 'SF 17',
    badge: '🐟 SF 17',
    accent: '#81c784',
    limitLabel: '≤ 8 cp · Dual',
    maxLossCp: 8,
    maxWinDropPct: 1.0,
    minEvalCp: -45,
    minMultiPV: 4,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Stockfish 17.1 Dual-NNUE Stil: blitzschnelle Taktik, Zentrum & Sicherheit (≤ 8 cp).'
  },
  sf16: {
    id: 'sf16',
    group: 'engines',
    label: 'Stockfish 16.1',
    shortLabel: 'SF 16',
    badge: '🐟 SF 16',
    accent: '#26a69a',
    limitLabel: '≤ 12 cp · WDL',
    maxLossCp: 12,
    maxWinDropPct: 1.3,
    minEvalCp: -50,
    minMultiPV: 5,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Stockfish 16.1 Ära: reine NNUE-Initiative & dynamische Schlagzüge (≤ 12 cp).'
  },
  sf15: {
    id: 'sf15',
    group: 'engines',
    label: 'Stockfish 15.1',
    shortLabel: 'SF 15',
    badge: '🐟 SF 15',
    accent: '#00897b',
    limitLabel: '≤ 16 cp · Hybrid',
    maxLossCp: 16,
    maxWinDropPct: 1.8,
    minEvalCp: -60,
    minMultiPV: 5,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: true,
    architectMode: false,
    description: 'Stockfish 15.1 Hybrid-Klassiker: scharfer Königsangriff & Linienöffnung (≤ 16 cp).'
  },
  leela: {
    id: 'leela',
    group: 'engines',
    label: 'Leela (Lc0)',
    shortLabel: 'Leela',
    badge: '🦁 Lc0',
    accent: '#42a5f5',
    limitLabel: '≤ 22 cp · MCTS',
    maxLossCp: 22,
    maxWinDropPct: 2.2,
    minEvalCp: -70,
    minMultiPV: 6,
    sacrificeProbe: true,
    brilliantLookahead: false,
    brilliantHunt: true,
    architectMode: false,
    description: 'Neuronales MCTS-Positionsspiel: Raumvorteil, Läuferpaar, Prophylaxe & Positionsopfer (≤ 22 cp).'
  },
  alphazero: {
    id: 'alphazero',
    group: 'engines',
    label: 'AlphaZero',
    shortLabel: 'AlphaZero',
    badge: '🌌 AZ',
    accent: '#9575cd',
    limitLabel: '≤ 26 cp · Legende',
    maxLossCp: 26,
    maxWinDropPct: 2.6,
    minEvalCp: -80,
    minMultiPV: 6,
    sacrificeProbe: true,
    brilliantLookahead: false,
    brilliantHunt: true,
    architectMode: false,
    description: 'DeepMind-Legende: Flügelbauernstürme (a/h), Raum-Quetschung & dynamische Opfer (≤ 26 cp).'
  },
  maia: {
    id: 'maia',
    group: 'engines',
    label: 'Maia (Human-NN)',
    shortLabel: 'Maia',
    badge: '🧠 Maia',
    accent: '#ffb74d',
    limitLabel: '≤ 45 cp · Human',
    maxLossCp: 45,
    maxWinDropPct: 4.5,
    minEvalCp: -100,
    minMultiPV: 8,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Menschliches neuronales Netz: natürliche Entwicklung, frühe Rochade & naheliegende Züge (≤ 45 cp).'
  },
  torch: {
    id: 'torch',
    group: 'engines',
    label: 'Torch',
    shortLabel: 'Torch',
    badge: '🔥 Torch',
    accent: '#ff5722',
    limitLabel: '≤ 14 cp · TCEC',
    maxLossCp: 14,
    maxWinDropPct: 1.5,
    minEvalCp: -55,
    minMultiPV: 6,
    sacrificeProbe: true,
    brilliantLookahead: false,
    brilliantHunt: true,
    architectMode: false,
    description: 'Chess.com TCEC-Stil: kompromisslose Taktik, direkter Königsangriff & Initiative (≤ 14 cp).'
  },
  dragon: {
    id: 'dragon',
    group: 'engines',
    label: 'Komodo Dragon',
    shortLabel: 'Dragon',
    badge: '🐉 Dragon',
    accent: '#a1887f',
    limitLabel: '≤ 16 cp · Pos.',
    maxLossCp: 16,
    maxWinDropPct: 1.6,
    minEvalCp: -50,
    minMultiPV: 5,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Komodo Dragon Stil: gesunde Struktur, Freibauern, Prophylaxe & Zermürbung (≤ 16 cp).'
  },
  obsidian: {
    id: 'obsidian',
    group: 'engines',
    label: 'Obsidian',
    shortLabel: 'Obsidian',
    badge: '🪨 Obsidian',
    accent: '#7e57c2',
    limitLabel: '≤ 14 cp · NNUE',
    maxLossCp: 14,
    maxWinDropPct: 1.5,
    minEvalCp: -50,
    minMultiPV: 5,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Lc0-trainierte NNUE-Spitzen-Engine: vereint Diagonalen-/Raumdruck mit Schärfe (≤ 14 cp).'
  },
  berserk: {
    id: 'berserk',
    group: 'engines',
    label: 'Berserk',
    shortLabel: 'Berserk',
    badge: '⚡ Berserk',
    accent: '#ef5350',
    limitLabel: '≤ 18 cp · Tempo',
    maxLossCp: 18,
    maxWinDropPct: 1.8,
    minEvalCp: -60,
    minMultiPV: 6,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: true,
    architectMode: false,
    description: 'Aggressives UCI-Schach: Tempo, offene Linien & direkter Königsangriff (≤ 18 cp).'
  },
  gm: {
    id: 'gm',
    group: 'classic',
    label: 'Präzise / GM',
    shortLabel: 'Präzise',
    badge: '★ Präzise',
    accent: '#81b64c',
    limitLabel: '≤ 10 cp',
    maxLossCp: 0,
    brilliantMaxLossCp: 25,
    maxWinDropPct: 1.0,
    minEvalCp: -40,
    minMultiPV: 3,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Objektiv stärkster Großmeister-Zug; weicht nur bei gleichwertigen Opfern ab.'
  },
  human: {
    id: 'human',
    group: 'classic',
    label: 'Mensch (Elo)',
    shortLabel: 'Mensch',
    badge: '👤 Mensch',
    accent: '#5c8bb0',
    limitLabel: 'Elo',
    maxLossCp: null,
    maxWinDropPct: null,
    minEvalCp: null,
    minMultiPV: 4,
    sacrificeProbe: false,
    brilliantLookahead: false,
    brilliantHunt: false,
    architectMode: false,
    description: 'Menschlicher Trainingspartner mit wählbarer Elo-Stärke (800–2600).'
  }
};

export function normalizeModeId(raw) {
  if (typeof raw !== 'string') return null;
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if (lower === 'chaos') return 'crazy';
  if (lower === 'reckless' || lower === 'max' || lower === 'raw') return 'pure';
  if (lower === 'tricky' || lower === 'trickyless') return 'trickieless';
  if (['dirty', 'dirtyless', 'dreckig', 'fies', 'toxic', 'nasty', 'swindle', 'filthy', 'rat', 'rattig'].includes(lower)) return 'dirtyless';
  if (lower === 'equal' || lower === 'equalless' || lower === 'balance') return 'drawless';
  if (lower === 'grind' || lower === 'endgame' || lower === 'karpov') return 'endgameless';
  if (lower === 'gambit' || lower === 'sacless' || lower === 'romantic') return 'gambitless';
  if (lower === 'fortress' || lower === 'solid' || lower === 'petrosian' || lower === 'iron') return 'fortressless';
  if (lower === 'lose' || lower === 'worst' || lower === 'worstfish' || lower === 'blunder' || lower === 'blunderless' || lower === 'throw') return 'loseless';
  if (lower === 'king' || lower === 'bongcloud' || lower === 'kingwalk') return 'kingless';
  if (lower === 'check' || lower === 'checks' || lower === 'checking' || lower === 'forcing') return 'checkless';
  if (lower === 'pawn' || lower === 'pawns' || lower === 'storm' || lower === 'push' || lower === 'pushless') return 'pawnless';
  if (lower === 'notrade' || lower === 'keep' || lower === 'complex' || lower === 'tension') return 'tradeless';
  if (lower === 'random' || lower === 'rng' || lower === 'wild' || lower === 'dice' || lower === 'chaosless') return 'randomless';
  if (['knight', 'knights', 'springer', 'outpost', 'forkless'].includes(lower)) return 'knightless';
  if (['bishop', 'bishops', 'laeufer', 'läufer', 'fianchetto', 'diagonal'].includes(lower)) return 'bishopless';
  if (['speed', 'fast', 'blitz', 'tempo', 'matehunter', 'sprint'].includes(lower)) return 'speedless';
  if (['center', 'centre', 'zentrum', 'classical', 'steinitz'].includes(lower)) return 'centerless';
  if (['queen', 'queens', 'dame', 'damen', 'queenrush'].includes(lower)) return 'queenless';
  if (['nemesis', 'weakness', 'weaknessless', 'counter', 'hunter', 'rival', 'schwachstelle', 'anti', 'antidu'].includes(lower)) return 'nemesis';
  if (['sf19', 'stockfish19', 'stockfish-19', 'sf_19', 'stockfish_19'].includes(lower)) return 'sf19';
  if (['sf18', 'stockfish18', 'stockfish-18', 'sf_18', 'stockfish_18'].includes(lower)) return 'sf18';
  if (['sf17', 'sf17.1', 'stockfish17', 'stockfish-17', 'sf_17', 'stockfish17.1'].includes(lower)) return 'sf17';
  if (['sf16', 'sf16.1', 'stockfish16', 'stockfish-16', 'sf_16', 'stockfish16.1'].includes(lower)) return 'sf16';
  if (['sf15', 'sf15.1', 'stockfish15', 'stockfish-15', 'sf_15', 'stockfish15.1'].includes(lower)) return 'sf15';
  if (['leela', 'lc0', 'lczero', 'leelachesszero', 'leelaless'].includes(lower)) return 'leela';
  if (['alphazero', 'az', 'alpha0'].includes(lower)) return 'alphazero';
  if (['maia', 'maia1500', 'maia1900', 'maiachess'].includes(lower)) return 'maia';
  if (['torch', 'torch2', 'torchchess'].includes(lower)) return 'torch';
  if (['dragon', 'komodo', 'komododragon', 'dragon3'].includes(lower)) return 'dragon';
  if (['obsidian', 'obsidian16'].includes(lower)) return 'obsidian';
  if (['berserk', 'berserk14'].includes(lower)) return 'berserk';
  if (lower === 'custom') return 'custom';
  if (lower === 'tal' || lower === 'precise' || Object.prototype.hasOwnProperty.call(PLAY_MODES, lower)) {
    return lower;
  }
  return null;
}

export function getModeConfig(modeId, customProfile = null) {
  const norm = normalizeModeId(modeId);
  if (norm === 'tal') return PLAY_MODES.brilliant;
  if (norm === 'precise') {
    return { ...PLAY_MODES.gm, id: 'precise', brilliantMaxLossCp: 10 };
  }
  if (norm === 'custom') {
    const rawMax = Number(customProfile?.maxLossCp);
    const maxLossCp = Number.isFinite(rawMax) ? Math.max(0, Math.min(250, Math.round(rawMax))) : 35;
    const name = typeof customProfile?.name === 'string' && customProfile.name.trim()
      ? customProfile.name.trim().slice(0, 32)
      : 'Eigenes Modell';
    return {
      id: 'custom',
      group: 'custom',
      label: name,
      shortLabel: name,
      badge: '🛠 Custom',
      accent: typeof customProfile?.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(customProfile.accent)
        ? customProfile.accent
        : '#ec407a',
      limitLabel: `≤ ${maxLossCp} cp`,
      maxLossCp,
      maxWinDropPct: Math.max(1.5, maxLossCp / 10),
      minEvalCp: -120,
      minMultiPV: 8,
      brilliantHunt: Number(customProfile?.weights?.sacrifice || 0) > 20,
      sacrificeProbe: false,
      brilliantLookahead: false,
      architectMode: false,
      description: 'Benutzerdefiniertes Modell.'
    };
  }
  return (norm && PLAY_MODES[norm]) || PLAY_MODES.brilliant;
}

export function listPlayModes() {
  return Object.values(PLAY_MODES);
}

function formatLossTag(evalLossCp) {
  const loss = Math.max(0, Number(evalLossCp) || 0);
  return loss <= 0 ? '±0.00' : `-${(loss / 100).toFixed(2)}`;
}

function getEvalLossCp(best, cand) {
  if (best?.scoreType === 'cp' && cand?.scoreType === 'cp') {
    return Math.max(0, (best.cp ?? best.score ?? 0) - (cand.cp ?? cand.score ?? 0));
  }
  return 0;
}

function filterNearPerfectPool(candidates, { maxLossCp, maxWinDropPct, minEvalCp = -60, onlyMoveGapCp = 45 }) {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  const best = candidates[0];
  const second = candidates[1] || null;
  const bestWinProb = candidateMoverWinProb(best);

  // Regel 1: Gewinn-Matt niemals gegen langsameres Matt eintauschen
  if (best.scoreType === 'mate' && best.mateIn > 0) {
    return candidates.filter((c) => c.scoreType === 'mate' && c.mateIn > 0 && c.mateIn <= best.mateIn);
  }
  // Regel 2: Verlust-Matt zähest verteidigen
  if (best.scoreType === 'mate' && best.mateIn < 0) {
    return [best];
  }
  // Regel 3: Kritischer Only-Move
  if (
    second &&
    best.scoreType === 'cp' &&
    second.scoreType === 'cp' &&
    ((best.cp ?? best.score ?? 0) - (second.cp ?? second.score ?? 0)) >= onlyMoveGapCp
  ) {
    return [best];
  }
  // Regel 4: Enges Top-Fenster
  if (best.scoreType === 'cp') {
    const bestCp = best.cp ?? best.score ?? 0;
    return candidates.filter((c) => {
      if (c === best) return true;
      if (c.scoreType !== 'cp') return false;
      const cCp = c.cp ?? c.score ?? 0;
      const lossCp = bestCp - cCp;
      const winDrop = Math.max(0, bestWinProb - candidateMoverWinProb(c));
      return lossCp <= maxLossCp && winDrop <= maxWinDropPct && cCp >= minEvalCp;
    });
  }
  return [best];
}

function countQueensOnBoard(chess) {
  let myQueen = false;
  let oppQueen = false;
  const myColor = chess.turn();
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type !== 'q') continue;
      if (sq.color === myColor) myQueen = true;
      else oppQueen = true;
    }
  }
  return { myQueen, oppQueen, both: myQueen && oppQueen };
}

function countMutualTension(chess) {
  if (typeof chess.attackers !== 'function') return 0;
  let tension = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type === 'k') continue;
      const attackerColor = sq.color === 'w' ? 'b' : 'w';
      if (chess.attackers(sq.square, attackerColor).length > 0) {
        tension += 1;
      }
    }
  }
  return tension;
}

function getPlannedSac(cand) {
  return cand?.architect?.plannedSacrifice || cand?.setup?.plannedSacrifice || cand?.lookaheadSacrifice || null;
}

export function evaluateCrazyCandidate(fen, cand, best) {
  const empty = { rawScore: 0, netScore: 0, evalLossCp: 0, reasons: [] };
  if (!cand?.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const startEnemyKingSq = findKingSquareOnBoard(chessStart, oppColor);
  const startAttack = kingZonePressure(chessStart, startEnemyKingSq, myColor);
  const startQueens = countQueensOnBoard(chessStart);

  const immediateSac = Boolean(
    cand.isBrilliantCandidate || (cand.sacrifice?.isSacrifice && !cand.sacrifice?._suppressedByFilter)
  );
  const plannedSac = getPlannedSac(cand);
  const reasons = [];
  let rawScore = 0;

  if (immediateSac) {
    rawScore += 90;
    reasons.push('Scharfes Opfer');
  } else if (plannedSac) {
    rawScore += Math.max(28, 68 - plannedSac.inMoves * 10);
    reasons.push(`Plant ${plannedSac.san}!! in ${plannedSac.inMoves}Z`);
  }

  const queenTrade = isQueenTradeMove(fen, pv);
  if (startQueens.both) {
    if (!queenTrade) {
      rawScore += 26;
      reasons.push('Damen bleiben für Komplikationen');
    } else if (!immediateSac && !plannedSac) {
      rawScore -= 44;
    }
  }

  const mutualTension = countMutualTension(chessAfter);
  if (mutualTension >= 3) {
    rawScore += 18;
    reasons.push('Maximale taktische Spannung');
  } else if (mutualTension === 2) {
    rawScore += 10;
    reasons.push('Hohe Figurenspannung');
  }

  if (chessAfter.isCheck()) {
    rawScore += 14;
    reasons.push('Scharfes Schach');
  }

  const rankTo = parseInt(moveObj.to[1], 10);
  const inEnemyHalf = myColor === 'w' ? rankTo >= 5 : rankTo <= 4;
  const afterEnemyKingSq = findKingSquareOnBoard(chessAfter, oppColor);
  if (
    moveObj.piece !== 'k' &&
    inEnemyHalf &&
    afterEnemyKingSq &&
    manhattanDist(moveObj.to, afterEnemyKingSq) <= 3
  ) {
    rawScore += 14;
    reasons.push('Tiefer Vorstoß');
  }

  const replay = new Chess(chessAfter.fen());
  let peakAttack = kingZonePressure(replay, afterEnemyKingSq, myColor);
  let oppositeWings = false;
  const checkWings = (ch) => {
    const mk = findKingSquareOnBoard(ch, myColor);
    const ek = findKingSquareOnBoard(ch, oppColor);
    if (mk && ek) {
      const mf = mk.charCodeAt(0) - 97;
      const ef = ek.charCodeAt(0) - 97;
      if ((mf >= 5 && ef <= 2) || (mf <= 2 && ef >= 5)) {
        oppositeWings = true;
      }
    }
  };
  checkWings(replay);

  const maxPlies = Math.min(pv.length, 6);
  for (let i = 1; i < maxPlies; i++) {
    const parsed = parseUciMove(pv[i]);
    if (!parsed) break;
    try {
      const mv = replay.move(parsed);
      if (!mv) break;
    } catch {
      break;
    }
    const curOppK = findKingSquareOnBoard(replay, oppColor);
    const att = kingZonePressure(replay, curOppK, myColor);
    if (att > peakAttack) peakAttack = att;
    checkWings(replay);
    if (replay.isGameOver()) break;
  }

  let piecesLeft = 0;
  for (const row of replay.board()) {
    for (const sq of row) {
      if (sq && sq.type !== 'p' && sq.type !== 'k') piecesLeft += 1;
    }
  }
  if (piecesLeft >= 10) {
    rawScore += 14;
    reasons.push('Volles Brett');
  } else if (piecesLeft < 6 && !immediateSac) {
    rawScore -= 20;
  }

  if (oppositeWings) {
    rawScore += 22;
    reasons.push('Entgegengesetzte Flügel');
  }

  const attackGain = Math.max(peakAttack - startAttack, 0);
  if (attackGain >= 1.2) {
    rawScore += Math.min(28, Math.round(attackGain * 8));
    reasons.push('Wilder Königsangriff');
  }

  const evalLossCp = getEvalLossCp(best, cand);
  const netScore = Math.round((rawScore - evalLossCp * 1.1) * 10) / 10;
  return { rawScore, netScore, evalLossCp, reasons };
}

export function evaluateAggressiveCandidate(fen, cand, best, baselineOwnDanger = null) {
  const empty = { rawScore: 0, netScore: 0, evalLossCp: 0, ownDangerIncrease: 0, kingSafe: true, reasons: [] };
  if (!cand?.move) return empty;
  const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
  const parsedFirst = parseUciMove(cand.move);
  if (!parsedFirst) return empty;

  let chessStart;
  let chessAfter;
  let moveObj;
  try {
    chessStart = new Chess(fen);
    chessAfter = new Chess(fen);
    moveObj = chessAfter.move(parsedFirst);
  } catch {
    return empty;
  }
  if (!moveObj) return empty;

  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const startEnemyKingSq = findKingSquareOnBoard(chessStart, oppColor);
  const startMyKingSq = findKingSquareOnBoard(chessStart, myColor);
  const startAttack = kingZonePressure(chessStart, startEnemyKingSq, myColor);
  const startOwnDanger = kingZonePressure(chessStart, startMyKingSq, oppColor);

  const afterEnemyKingSq = findKingSquareOnBoard(chessAfter, oppColor);
  const afterAttack = kingZonePressure(chessAfter, afterEnemyKingSq, myColor);
  let peakAttack = afterAttack;
  let peakOwnDanger = kingZonePressure(chessAfter, findKingSquareOnBoard(chessAfter, myColor), oppColor);

  const replay = new Chess(chessAfter.fen());
  const maxPlies = Math.min(pv.length, 6);
  for (let i = 1; i < maxPlies; i++) {
    const parsed = parseUciMove(pv[i]);
    if (!parsed) break;
    try {
      const mv = replay.move(parsed);
      if (!mv) break;
    } catch {
      break;
    }
    const att = kingZonePressure(replay, findKingSquareOnBoard(replay, oppColor), myColor);
    const ownD = kingZonePressure(replay, findKingSquareOnBoard(replay, myColor), oppColor);
    if (att > peakAttack) peakAttack = att;
    if (ownD > peakOwnDanger) peakOwnDanger = ownD;
    if (replay.isGameOver()) break;
  }

  const ownDangerIncrease = Math.max(0, peakOwnDanger - startOwnDanger);
  const immediateSac = Boolean(
    cand.isBrilliantCandidate || (cand.sacrifice?.isSacrifice && !cand.sacrifice?._suppressedByFilter)
  );
  const plannedSac = getPlannedSac(cand);
  const reasons = [];
  let rawScore = 0;

  if (immediateSac) {
    rawScore += 85;
    reasons.push('Angriffsopfer');
  } else if (plannedSac) {
    rawScore += Math.max(24, 60 - plannedSac.inMoves * 8);
    reasons.push(`Opfer-Aufbau ${plannedSac.san}!!`);
  }

  const attackGain = Math.max(peakAttack - startAttack, (afterAttack - startAttack) * 1.15);
  if (attackGain >= 1.0) {
    rawScore += Math.min(50, Math.round(attackGain * 14));
    reasons.push(`Königsangriff +${attackGain.toFixed(1)}`);
  }

  if (formsBatteryTowardKing(chessAfter, moveObj, myColor, afterEnemyKingSq)) {
    rawScore += 22;
    reasons.push('Angriffsbatterie auf König');
  }

  if (['r', 'q'].includes(moveObj.piece) && afterEnemyKingSq) {
    const fileIdx = moveObj.to.charCodeAt(0) - 97;
    const enemyFileIdx = afterEnemyKingSq.charCodeAt(0) - 97;
    if (Math.abs(fileIdx - enemyFileIdx) <= 1) {
      let hasOwnPawn = false;
      for (const row of chessAfter.board()) {
        const sq = row[fileIdx];
        if (sq && sq.color === myColor && sq.type === 'p') {
          hasOwnPawn = true;
          break;
        }
      }
      if (!hasOwnPawn) {
        rawScore += 18;
        reasons.push('Offene Angriffslinie');
      }
    }
  }

  const rankTo = parseInt(moveObj.to[1], 10);
  const inEnemyHalf = myColor === 'w' ? rankTo >= 5 : rankTo <= 4;
  if (moveObj.piece === 'p' && afterEnemyKingSq) {
    const fileDist = Math.abs(moveObj.to.charCodeAt(0) - afterEnemyKingSq.charCodeAt(0));
    const stormRank = myColor === 'w' ? (rankTo >= 4 && rankTo <= 6) : (rankTo <= 5 && rankTo >= 3);
    if (fileDist <= 1 && stormRank) {
      rawScore += 18;
      reasons.push('Bauernsturm am König');
    }
  }

  if (['q', 'r', 'b', 'n'].includes(moveObj.piece) && afterEnemyKingSq) {
    const dBefore = manhattanDist(moveObj.from, startEnemyKingSq);
    const dAfter = manhattanDist(moveObj.to, afterEnemyKingSq);
    if (dAfter < dBefore && inEnemyHalf && dAfter <= 3) {
      rawScore += 16;
      reasons.push('Figuren in Königszone');
    }
  }

  if (chessAfter.isCheck()) {
    rawScore += 14;
    reasons.push('Zwingendes Schach');
  }

  const queenTrade = isQueenTradeMove(fen, pv);
  if (queenTrade && !immediateSac && !plannedSac) {
    rawScore -= 42;
  }

  const kingSafe = baselineOwnDanger === null || immediateSac || chessAfter.isCheck()
    ? true
    : ownDangerIncrease <= baselineOwnDanger + 3.0;
  if (!kingSafe) {
    rawScore -= 40;
  }

  const evalLossCp = getEvalLossCp(best, cand);
  const netScore = Math.round((rawScore - evalLossCp * 1.3) * 10) / 10;
  return { rawScore, netScore, evalLossCp, ownDangerIncrease, kingSafe, reasons };
}

function buildModeResult(result, chosen, cfg, reasonOverride = null, overrides = {}) {
  const isBrilliant = overrides.isBrilliant !== undefined
    ? Boolean(overrides.isBrilliant)
    : Boolean(chosen.isBrilliantCandidate);
  const plannedSacrifice = overrides.plannedSacrifice !== undefined
    ? overrides.plannedSacrifice
    : getPlannedSac(chosen);
  const isBrilliantSetup = overrides.isBrilliantSetup !== undefined
    ? Boolean(overrides.isBrilliantSetup)
    : false;
  return {
    ...result,
    move: chosen.move,
    san: chosen.san,
    from: chosen.from,
    to: chosen.to,
    promotion: chosen.promotion,
    isBrilliant,
    isBrilliantSetup,
    plannedSacrifice,
    setupReasons: overrides.setupReasons ?? (isBrilliantSetup ? (chosen.setup?.reasons || []) : []),
    score: chosen.score,
    scoreType: chosen.scoreType,
    cp: chosen.cp,
    mateIn: chosen.mateIn,
    scoreWhite: chosen.scoreWhite,
    mateWhite: chosen.mateWhite,
    wdlWhite: chosen.wdlWhite ?? null,
    depth: chosen.depth,
    pv: chosen.pv,
    pvSan: chosen.pvSan,
    motif: chosen.sacrifice?.motif || plannedSacrifice?.motif || null,
    sacrifice: chosen.sacrifice,
    reason: reasonOverride || (isBrilliant ? chosen.sacrifice?.reason : result.reason),
    mode: cfg.id,
    modeLabel: cfg.label,
    modeAccent: cfg.accent,
    modeReasons: overrides.modeReasons || []
  };
}

/**
 * Zero-Overhead-Formatter für den puren Reckless-Max-Modus (ohne Opfer-/Setup-Heuristiken).
 */
export function buildPureEngineResult(fen, rawCandidates, { telemetry = null, isProgress = false } = {}) {
  if (!Array.isArray(rawCandidates) || rawCandidates.length === 0) return null;
  let chessBase;
  try {
    chessBase = new Chess(fen);
  } catch {
    return null;
  }
  const turn = chessBase.turn();
  const sign = turn === 'w' ? 1 : -1;
  const sorted = [...rawCandidates].sort(compareCandidates);

  const candidates = [];
  for (const cand of sorted) {
    if (!cand?.move) continue;
    const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
    const parsedFirst = parseUciMove(cand.move);
    if (!parsedFirst) continue;

    let firstMoveObj = null;
    const pvSan = [];
    const replay = new Chess(fen);
    const maxPlies = Math.min(24, pv.length);
    for (let i = 0; i < maxPlies; i++) {
      const p = parseUciMove(pv[i]);
      if (!p) break;
      try {
        const mv = replay.move(p);
        if (!mv) break;
        if (i === 0) firstMoveObj = mv;
        pvSan.push(mv.san);
      } catch {
        break;
      }
    }
    if (!firstMoveObj) continue;

    const scoreWhite = cand.scoreType === 'cp' ? ((cand.cp ?? cand.score ?? 0) * sign) : null;
    const mateWhite = cand.scoreType === 'mate' ? ((cand.mateIn ?? 0) * sign) : null;
    const wdlWhite = cand.wdl
      ? (turn === 'w'
          ? { win: cand.wdl.win, draw: cand.wdl.draw, loss: cand.wdl.loss }
          : { win: cand.wdl.loss, draw: cand.wdl.draw, loss: cand.wdl.win })
      : null;

    candidates.push({
      pvIdx: cand.pvIdx || (candidates.length + 1),
      depth: cand.depth || 0,
      move: cand.move,
      san: firstMoveObj.san,
      from: firstMoveObj.from,
      to: firstMoveObj.to,
      promotion: firstMoveObj.promotion || null,
      score: cand.score,
      scoreType: cand.scoreType,
      cp: cand.cp ?? null,
      mateIn: cand.mateIn ?? null,
      scoreWhite,
      mateWhite,
      wdl: cand.wdl || null,
      wdlWhite,
      pv,
      pvSan,
      isBrilliantCandidate: false,
      sacrifice: { isSacrifice: false },
      setup: null,
      architect: null
    });
  }

  if (candidates.length === 0) return null;
  const top = candidates[0];
  const cfg = PLAY_MODES.pure;
  const selPart = telemetry && Number.isFinite(telemetry.seldepth) && telemetry.seldepth > 0
    ? ` / sel ${telemetry.seldepth}`
    : '';
  const reason = `Reckless Max (Tiefe ${top.depth || 0}${selPart}, 100% reine Engine-Stärke, 0 cp Abweichung)`;

  return {
    move: top.move,
    san: top.san,
    from: top.from,
    to: top.to,
    promotion: top.promotion,
    isBrilliant: false,
    isBrilliantSetup: false,
    pureMode: true,
    plannedSacrifice: null,
    setupReasons: [],
    score: top.score,
    scoreType: top.scoreType,
    cp: top.cp,
    mateIn: top.mateIn,
    scoreWhite: top.scoreWhite,
    mateWhite: top.mateWhite,
    wdlWhite: top.wdlWhite,
    depth: top.depth,
    pv: top.pv,
    pvSan: top.pvSan,
    motif: null,
    sacrifice: { isSacrifice: false },
    bestMove: top.move,
    candidates,
    mode: cfg.id,
    modeLabel: cfg.label,
    modeAccent: cfg.accent,
    modeReasons: ['100% Raw Engine'],
    reason,
    isProgress: Boolean(isProgress)
  };
}

function countNonPawnPiecesLocal(chess) {
  let count = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq && sq.type !== 'p' && sq.type !== 'k') count += 1;
    }
  }
  return count;
}

function isOppositeBishopsLocal(chess) {
  const bishops = { w: [], b: [] };
  let other = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type === 'k' || sq.type === 'p') continue;
      if (sq.type === 'b') {
        const file = sq.square.charCodeAt(0) - 97;
        const rank = parseInt(sq.square[1], 10);
        bishops[sq.color].push((file + rank) % 2);
      } else {
        other += 1;
      }
    }
  }
  return other === 0 && bishops.w.length === 1 && bishops.b.length === 1 && bishops.w[0] !== bishops.b[0];
}

function getFenHalfmoveClock(fen) {
  const parts = String(fen || '').trim().split(/\s+/);
  const n = parseInt(parts[4], 10);
  return Number.isFinite(n) ? n : 0;
}

function filterAntiRepetitionCandidates(fen, candidates, { baseFen, uciMoves, maxLossCp = 45, contemptLevel = 0, isPure = false } = {}) {
  if (!Array.isArray(candidates) || candidates.length < 2) return { candidates, avoided: false };
  if (getFenHalfmoveClock(fen) >= 40) return { candidates, avoided: false };
  try {
    const startChess = new Chess(fen);
    if (isDeadMinorEndgame(startChess)) return { candidates, avoided: false };
  } catch { /* ignore */ }
  const recentFens = buildRecentFenCounts(baseFen, uciMoves);
  if (recentFens.size === 0) return { candidates, avoided: false };
  const best = candidates[0];
  const minBestCp = isPure
    ? -15
    : (contemptLevel >= 2 ? -150 : contemptLevel >= 1 ? -75 : -60);
  if (!best || best.scoreType === 'mate' || (best.cp ?? best.score ?? 0) < minBestCp) {
    return { candidates, avoided: false };
  }
  const bestCp = best.cp ?? best.score ?? 0;
  const escapeLoss = isPure
    ? (contemptLevel >= 2 ? 25 : 15)
    : (contemptLevel >= 2
        ? Math.max(150, maxLossCp + 80)
        : contemptLevel >= 1
          ? Math.max(70, maxLossCp + 25)
          : Math.max(45, maxLossCp));
  const minFloor = isPure
    ? (contemptLevel >= 2 ? -35 : -20)
    : (contemptLevel >= 2 ? -160 : contemptLevel >= 1 ? -80 : -45);
  const pvDepth = contemptLevel >= 1 ? 4 : 1;

  const repeats = new Set();
  const nonRepeating = [];
  for (const c of candidates) {
    if (c.scoreType === 'mate' && c.mateIn < 0) continue;
    let isRep = false;
    try {
      const p = parseUciMove(c.move);
      if (p) {
        const probe = new Chess(fen);
        const mv = probe.move(p);
        if (mv) {
          isRep = Boolean(
            probe.isThreefoldRepetition() ||
            probe.isDraw() ||
            (recentFens.get(fenCorePrefix(probe.fen())) || 0) >= 1
          );
          if (!isRep && pvDepth > 1 && Array.isArray(c.pv) && c.pv.length > 1) {
            for (let step = 1; step < Math.min(pvDepth, c.pv.length); step++) {
              const pNext = parseUciMove(c.pv[step]);
              if (!pNext) break;
              const mNext = probe.move(pNext);
              if (!mNext) break;
              if (
                probe.isThreefoldRepetition() ||
                probe.isDraw() ||
                (recentFens.get(fenCorePrefix(probe.fen())) || 0) >= 1
              ) {
                isRep = true;
                break;
              }
            }
          }
        }
      }
    } catch {
      isRep = false;
    }
    if (isRep) {
      repeats.add(c);
    } else if (c.scoreType === 'cp') {
      const cCp = c.cp ?? c.score ?? 0;
      const loss = bestCp - cCp;
      if (loss <= escapeLoss && cCp >= minFloor) {
        nonRepeating.push(c);
      }
    }
  }
  if (repeats.size > 0 && nonRepeating.length > 0) {
    return { candidates: nonRepeating, avoided: repeats.has(best) };
  }
  return { candidates, avoided: false };
}

function applyContemptFightingOrder(fen, candidates, { contemptLevel = 0, normStyle, cfg, rng = Math.random } = {}) {
  if (contemptLevel < 1 || !Array.isArray(candidates) || candidates.length < 2) {
    return { candidates, contemptPicked: false, reasonTag: null };
  }
  if (normStyle === 'drawless' || normStyle === 'loseless') {
    return { candidates, contemptPicked: false, reasonTag: null };
  }
  if (normStyle === 'pure' && contemptLevel < 2) {
    return { candidates, contemptPicked: false, reasonTag: null };
  }
  if (getFenHalfmoveClock(fen) >= 40) {
    return { candidates, contemptPicked: false, reasonTag: null };
  }
  const best = candidates[0];
  if (!best || best.scoreType !== 'cp') {
    return { candidates, contemptPicked: false, reasonTag: null };
  }
  const bestCp = best.cp ?? best.score ?? 0;
  const drawZone = normStyle === 'pure' ? 35 : (contemptLevel >= 2 ? 120 : 65);
  if (Math.abs(bestCp) > drawZone) {
    return { candidates, contemptPicked: false, reasonTag: null };
  }

  const windowCp = normStyle === 'pure'
    ? 12
    : (contemptLevel >= 2 ? Math.max(115, (cfg.maxLossCp ?? 45) + 65) : Math.max(55, (cfg.maxLossCp ?? 35) + 25));
  const pool = candidates.filter((c) => {
    if (c.scoreType === 'mate' && c.mateIn < 0) return false;
    if (c.scoreType !== 'cp') return false;
    const cCp = c.cp ?? c.score ?? 0;
    return (bestCp - cCp) <= windowCp;
  });
  if (pool.length < 2) {
    return { candidates, contemptPicked: false, reasonTag: null };
  }

  let chessStart;
  try {
    chessStart = new Chess(fen);
  } catch {
    return { candidates, contemptPicked: false, reasonTag: null };
  }
  if (isDeadMinorEndgame(chessStart)) {
    return { candidates, contemptPicked: false, reasonTag: null };
  }
  const myColor = chessStart.turn();
  const oppColor = myColor === 'w' ? 'b' : 'w';
  const startQueens = countQueensOnBoard(chessStart);
  const tensionStart = countMutualTension(chessStart);
  const startOppDanger = kingZonePressure(chessStart, findKingSquareOnBoard(chessStart, oppColor), myColor);
  const lossWeight = contemptLevel >= 2 ? 0.35 : 0.65;

  const scored = pool.map((cand) => {
    let score = 0;
    const pv = Array.isArray(cand.pv) && cand.pv.length > 0 ? cand.pv : [cand.move];
    const evalLossCp = Math.max(0, bestCp - (cand.cp ?? cand.score ?? 0));
    const isSac = Boolean(cand.isBrilliantCandidate || (cand.sacrifice?.isSacrifice && !cand.sacrifice?._suppressedByFilter));
    try {
      const p = parseUciMove(cand.move);
      if (p) {
        const probe = new Chess(fen);
        const mv = probe.move(p);
        if (mv) {
          if (normStyle !== 'endgameless' && !isSac) {
            if (startQueens.both && isQueenTradeMove(fen, pv)) {
              score -= contemptLevel >= 2 ? 55 : 38;
            } else if (mv.captured && mv.captured !== 'p' && !probe.isCheck()) {
              score -= contemptLevel >= 2 ? 26 : 16;
            }
          }
          if (countNonPawnPiecesLocal(probe) <= 2 || isOppositeBishopsLocal(probe)) {
            score -= 34;
          }
          if (isSac) score += 30;
          if (probe.isCheck()) score += 14;
          if (countMutualTension(probe) > tensionStart) score += 16;
          const afterOppDanger = kingZonePressure(probe, findKingSquareOnBoard(probe, oppColor), myColor);
          if (afterOppDanger > startOppDanger) score += 16;
          const toRank = parseInt(mv.to[1], 10);
          if (mv.piece === 'p' && (myColor === 'w' ? toRank >= 4 : toRank <= 5)) {
            score += 10;
          }
        }
      }
    } catch { /* ignore */ }
    score += normStyle === 'pure' ? 0 : (rng() - 0.5) * (contemptLevel * 8);
    score -= evalLossCp * lossWeight;
    return { cand, score };
  });

  const bestEntry = scored.find((s) => s.cand === best) || scored[0];
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  if (top && top.cand !== best && (top.score - bestEntry.score) >= 10) {
    const rest = candidates.filter((c) => c !== top.cand);
    return {
      candidates: [top.cand, ...rest],
      contemptPicked: true,
      reasonTag: contemptLevel >= 2 ? 'Blutbad-Modus' : 'Kampf-Contempt'
    };
  }
  return { candidates, contemptPicked: false, reasonTag: null };
}

/**
 * Zentrale Modus-Auswahl: jeder starke Modus prägt einen eigenen Stil innerhalb enger Qualitätsgrenzen.
 */
export function selectMoveByMode(
  fen,
  result,
  {
    style = 'tal',
    elo = 1600,
    rng = Math.random,
    nativeEloActive = false,
    baseFen = null,
    uciMoves = null,
    avoidRepetition = false,
    contemptLevel = 0,
    customProfile = null,
    weaknessProfile = null
  } = {}
) {
  if (!result || !Array.isArray(result.candidates) || result.candidates.length === 0) {
    return result;
  }

  const normStyle = normalizeModeId(style) || 'brilliant';
  const effContempt = Math.max(0, Math.min(2, parseInt(contemptLevel, 10) || 0));
  const rawCfg = getModeConfig(normStyle, customProfile);
  const cfg = (effContempt >= 2 && normStyle !== 'drawless' && normStyle !== 'loseless' && normStyle !== 'pure' && rawCfg.maxLossCp !== null)
    ? { ...rawCfg, maxLossCp: rawCfg.maxLossCp + 45 }
    : rawCfg;
  let candidates = result.candidates;
  let avoidedRepetition = false;
  let contemptTag = null;

  if ((avoidRepetition || effContempt >= 1) && normStyle !== 'drawless' && normStyle !== 'loseless') {
    const filtered = filterAntiRepetitionCandidates(fen, candidates, {
      baseFen,
      uciMoves,
      maxLossCp: Math.max(45, cfg.maxLossCp ?? 45),
      contemptLevel: effContempt,
      isPure: normStyle === 'pure'
    });
    candidates = filtered.candidates;
    avoidedRepetition = filtered.avoided;
  }
  if (effContempt >= 1 && normStyle !== 'drawless' && normStyle !== 'loseless') {
    const fighting = applyContemptFightingOrder(fen, candidates, {
      contemptLevel: effContempt,
      normStyle,
      cfg,
      rng
    });
    if (fighting.contemptPicked) {
      candidates = fighting.candidates;
      contemptTag = fighting.reasonTag;
    }
  }
  const best = candidates[0];
  const withAntiDrawTag = (res) => {
    if ((!avoidedRepetition && !contemptTag) || !res) return res;
    const prevReasons = Array.isArray(res.modeReasons) ? res.modeReasons : [];
    const extra = [];
    if (avoidedRepetition && !prevReasons.includes('Anti-Remis')) extra.push('Anti-Remis');
    if (contemptTag && !prevReasons.includes(contemptTag)) extra.push(contemptTag);
    return {
      ...res,
      modeReasons: [...extra, ...prevReasons]
    };
  };

  const pickResult = () => {
    if (normStyle === 'pure') {
      const reason = contemptTag
        ? `Reckless Max (${contemptTag}): sucht Kampf statt Remis`
        : avoidedRepetition
          ? 'Reckless Max (Anti-Remis): vermeidet Zugwiederholung'
          : 'Reckless Max (100% reine Engine-Stärke, 0 cp Abweichung)';
      return {
        ...buildModeResult(
        result,
        best,
        cfg,
        reason,
        {
          isBrilliant: false,
          isBrilliantSetup: false,
          plannedSacrifice: null,
          modeReasons: [
            ...(contemptTag ? [contemptTag] : []),
            ...(avoidedRepetition ? ['Anti-Remis'] : []),
            ...((!contemptTag && !avoidedRepetition) ? ['100% Raw Engine'] : [])
          ]
        }
      ),
      pureMode: true
    };
  }

  if (normStyle === 'nemesis') {
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: cfg.maxLossCp,
      maxWinDropPct: cfg.maxWinDropPct,
      minEvalCp: cfg.minEvalCp,
      onlyMoveGapCp: 50
    });
    const scored = pool.map((c) => ({ cand: c, eval: evaluateNemesisCandidate(fen, c, best, weaknessProfile) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.eval.netScore - bestEntry.eval.netScore) >= 8
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Nemesis (${lossTag}): ${topReasons || 'Nutzt dein Schwachstellen-Profil'}`,
      {
        isBrilliantSetup: false,
        modeReasons: picked.eval.reasons.length ? picked.eval.reasons : ['Anti-Du Zielsetzung']
      }
    );
  }

  const ENGINE_LEGEND_STYLES = new Set([
    'sf19', 'sf18', 'sf17', 'sf16', 'sf15',
    'leela', 'alphazero', 'maia', 'torch', 'dragon', 'obsidian', 'berserk'
  ]);
  if (ENGINE_LEGEND_STYLES.has(normStyle)) {
    if (normStyle === 'sf19' || cfg.maxLossCp === 0) {
      return buildModeResult(result, best, cfg, `${cfg.label} (0 cp · Stil-Profil): SFNNv16 Präzision`, {
        isBrilliant: false,
        isBrilliantSetup: false,
        modeReasons: ['SFNNv16 Präzision']
      });
    }
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: cfg.maxLossCp,
      maxWinDropPct: cfg.maxWinDropPct,
      minEvalCp: cfg.minEvalCp,
      onlyMoveGapCp: Math.max(45, (cfg.maxLossCp || 15) + 18)
    });
    const scored = pool.map((c) => ({ cand: c, eval: evaluateEngineLegendCandidate(fen, c, best, normStyle) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(top && top.cand !== best && (top.eval.netScore - bestEntry.eval.netScore) >= 6);
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    return buildModeResult(result, picked.cand, cfg, `${cfg.label} (${lossTag}): ${topReasons || 'Engine-Stil-Profil'}`, {
      isBrilliantSetup: false,
      modeReasons: picked.eval.reasons.length ? picked.eval.reasons : [cfg.label]
    });
  }

  if (normStyle === 'custom') {
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: cfg.maxLossCp,
      maxWinDropPct: cfg.maxWinDropPct,
      minEvalCp: cfg.minEvalCp,
      onlyMoveGapCp: Math.max(50, cfg.maxLossCp + 20)
    });
    const scored = pool.map((c) => ({ cand: c, eval: evaluateCustomCandidate(fen, c, best, customProfile) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.eval.netScore - bestEntry.eval.netScore) >= 8
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `${cfg.label} (${lossTag}): ${topReasons || 'Benutzerdefiniertes Profil'}`,
      {
        isBrilliantSetup: false,
        modeReasons: picked.eval.reasons.length ? picked.eval.reasons : [cfg.label]
      }
    );
  }

  if (normStyle === 'trickieless') {
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: cfg.maxLossCp,
      maxWinDropPct: cfg.maxWinDropPct,
      minEvalCp: cfg.minEvalCp,
      onlyMoveGapCp: 45
    });
    const scored = pool.map((c) => ({ cand: c, eval: evaluateTrickielessCandidate(fen, c, best) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.cand.isBrilliantCandidate || (top.eval.netScore - bestEntry.eval.netScore) >= 12)
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    const isSetup = picked.cand !== best && !picked.cand.isBrilliantCandidate;
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Trickieless (${lossTag}): ${topReasons || 'Giftigste taktische Variante'}`,
      {
        isBrilliantSetup: isSetup,
        setupReasons: isSetup ? picked.eval.reasons : [],
        modeReasons: picked.eval.reasons
      }
    );
  }

  if (normStyle === 'dirtyless') {
    // Kein Gewinn-Matt wegwerfen
    if (best.scoreType === 'mate' && best.mateIn > 0) {
      return buildModeResult(
        result,
        best,
        cfg,
        'Dirtyless (0 cp): Setzt gnadenlos Matt!',
        { isBrilliantSetup: false, modeReasons: ['Matt-Vollstreckung'] }
      );
    }
    let pool = filterNearPerfectPool(candidates, {
      maxLossCp: cfg.maxLossCp,
      maxWinDropPct: cfg.maxWinDropPct,
      minEvalCp: cfg.minEvalCp,
      onlyMoveGapCp: 75
    });
    // Swindle-Pool bei Nachteil (-90 bis -400 cp): trotzdem eklige Fallen & Chaos suchen
    if (best.scoreType === 'cp') {
      const bestCp = best.cp ?? best.score ?? 0;
      if (bestCp < -90 && bestCp > -400 && pool.length <= 1) {
        const swindlePool = candidates.filter((c) => {
          if (c.scoreType === 'mate' && c.mateIn < 0) return false;
          if (c.scoreType !== 'cp') return false;
          const cCp = c.cp ?? c.score ?? 0;
          return (bestCp - cCp) <= 55;
        });
        if (swindlePool.length > 1) pool = swindlePool;
      }
    }
    const scored = pool.map((c) => ({ cand: c, eval: evaluateDirtylessCandidate(fen, c, best) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.eval.netScore - bestEntry.eval.netScore) >= 8
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    const isSetup = picked.cand !== best && !picked.cand.isBrilliantCandidate;
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Dirtyless (${lossTag}): ${topReasons || 'Dreckiges Chaos'}`,
      {
        isBrilliantSetup: isSetup,
        setupReasons: isSetup ? picked.eval.reasons : [],
        modeReasons: picked.eval.reasons
      }
    );
  }

  if (normStyle === 'drawless') {
    // Sicherheitsregel 1: Verlust-Matt zähest verteidigen
    if (best.scoreType === 'mate' && best.mateIn < 0) {
      return buildModeResult(
        result,
        best,
        cfg,
        'Drawless (Verteidigung): Zäheste Abwehr gegen Matt',
        { isBrilliantSetup: false, modeReasons: ['Matt-Verteidigung'] }
      );
    }
    // Sicherheitsregel 2: Wenn bereits klar schlechter, niemals kampflos aufgeben
    if (best.scoreType === 'cp' && (best.cp ?? best.score ?? 0) < -40) {
      return buildModeResult(
        result,
        best,
        cfg,
        'Drawless (Verteidigung): Hält Stellung zusammen',
        { isBrilliantSetup: false, modeReasons: ['Zäheste Verteidigung'] }
      );
    }
    const recentFens = buildRecentFenCounts(baseFen, uciMoves);
    const safePool = candidates.filter((c) => {
      if (c.scoreType === 'cp' && (c.cp ?? c.score ?? 0) >= (cfg.minEvalCp ?? -35)) {
        return true;
      }
      if (!c?.move) return false;
      try {
        const parsed = parseUciMove(c.move);
        if (!parsed) return false;
        const probe = new Chess(fen);
        const mv = probe.move(parsed);
        if (!mv) return false;
        const seen = recentFens.get(fenCorePrefix(probe.fen())) || 0;
        return Boolean(
          probe.isDraw() ||
          probe.isStalemate() ||
          probe.isThreefoldRepetition() ||
          probe.isInsufficientMaterial() ||
          seen >= 2
        );
      } catch {
        return false;
      }
    });
    const pool = safePool.length > 0 ? safePool : [best];
    const scored = pool.map((c) => ({ cand: c, eval: evaluateDrawlessCandidate(fen, c, best, { recentFens }) }));
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const cpVal = top.cand.scoreType === 'cp' ? ((top.cand.cp ?? top.cand.score ?? 0) / 100) : 0;
    const eqTag = `${cpVal >= 0 ? '+' : ''}${cpVal.toFixed(2)}`;
    const topReasons = top.eval.reasons.slice(0, 2).join(', ');
    return buildModeResult(
      result,
      top.cand,
      cfg,
      `Drawless (Ziel 0.00, ${eqTag}): ${topReasons || 'Hält perfektes Gleichgewicht'}`,
      {
        isBrilliantSetup: false,
        modeReasons: top.eval.reasons
      }
    );
  }

  if (normStyle === 'endgameless') {
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: cfg.maxLossCp,
      maxWinDropPct: cfg.maxWinDropPct,
      minEvalCp: cfg.minEvalCp,
      onlyMoveGapCp: 45
    });
    const scored = pool.map((c) => ({ cand: c, eval: evaluateEndgamelessCandidate(fen, c, best) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.eval.netScore - bestEntry.eval.netScore) >= 10
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Endgameless (${lossTag}): ${topReasons || 'Saubere Endspiel-Technik'}`,
      {
        isBrilliantSetup: false,
        modeReasons: picked.eval.reasons
      }
    );
  }

  if (normStyle === 'gambitless') {
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: cfg.maxLossCp,
      maxWinDropPct: cfg.maxWinDropPct,
      minEvalCp: cfg.minEvalCp,
      onlyMoveGapCp: 45
    });
    const scored = pool.map((c) => ({ cand: c, eval: evaluateGambitlessCandidate(fen, c, best) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.cand.isBrilliantCandidate || top.cand.sacrifice?.isSacrifice || (top.eval.netScore - bestEntry.eval.netScore) >= 12)
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    const isSetup = picked.cand !== best && !picked.cand.isBrilliantCandidate;
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Gambitless (${lossTag}): ${topReasons || 'Maximale Initiative & Gambit-Druck'}`,
      {
        isBrilliantSetup: isSetup,
        setupReasons: isSetup ? picked.eval.reasons : [],
        modeReasons: picked.eval.reasons
      }
    );
  }

  if (normStyle === 'fortressless') {
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: cfg.maxLossCp,
      maxWinDropPct: cfg.maxWinDropPct,
      minEvalCp: cfg.minEvalCp,
      onlyMoveGapCp: 45
    });
    const bestEval = evaluateFortresslessCandidate(fen, best, best, null);
    const scored = pool.map((c) => ({
      cand: c,
      eval: c === best ? bestEval : evaluateFortresslessCandidate(fen, c, best, bestEval.ownDangerIncrease)
    }));
    const safe = scored.filter((s) => s.cand === best || s.eval.kingSafe !== false);
    const bestEntry = safe.find((s) => s.cand === best) || safe[0];
    safe.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = safe[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.eval.netScore - bestEntry.eval.netScore) >= 10
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Fortressless (${lossTag}): ${topReasons || 'Unbezwingbare Festung'}`,
      {
        isBrilliantSetup: false,
        modeReasons: picked.eval.reasons
      }
    );
  }

  if (normStyle === 'loseless') {
    const scored = candidates.map((c) => ({ cand: c, eval: evaluateLoselessCandidate(fen, c, best) }));
    scored.sort((a, b) => b.eval.badness - a.eval.badness);
    const picked = scored[0];
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Loseless (${lossTag}): ${topReasons || 'Schlechtester legaler Zug'}`,
      {
        isBrilliant: false,
        isBrilliantSetup: false,
        plannedSacrifice: null,
        modeReasons: picked.eval.reasons.length ? picked.eval.reasons : ['Schlechtester Zug']
      }
    );
  }

  if (normStyle === 'kingless') {
    const notMateInOne = candidates.filter((c) => !(c.scoreType === 'mate' && c.mateIn === -1));
    const base = notMateInOne.length > 0 ? notMateInOne : candidates;
    const pool = base.filter((c) => {
      if (c === best) return true;
      const loss = getEvalLossCp(best, c);
      if (best.scoreType === 'cp' && c.scoreType === 'cp') {
        if (loss <= 220) return true;
        if (loss <= 280) {
          const ev = evaluateKinglessCandidate(fen, c, best);
          return ev.isKingWalk;
        }
        return false;
      }
      return false;
    });
    const effPool = pool.length > 0 ? pool : [best];
    const scored = effPool.map((c) => ({ cand: c, eval: evaluateKinglessCandidate(fen, c, best) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.eval.isKingWalk || (top.eval.netScore - bestEntry.eval.netScore) >= 8)
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Kingless (${lossTag}): ${topReasons || 'Königsmarsch'}`,
      {
        isBrilliant: false,
        isBrilliantSetup: false,
        modeReasons: picked.eval.reasons
      }
    );
  }

  if (normStyle === 'checkless') {
    const basePool = filterNearPerfectPool(candidates, {
      maxLossCp: 60,
      maxWinDropPct: 6.0,
      minEvalCp: -100,
      onlyMoveGapCp: 70
    });
    const poolSet = new Set(basePool);
    if (best.scoreType !== 'mate') {
      for (const c of candidates) {
        if (poolSet.has(c)) continue;
        const san = c.san || '';
        const isCheckSan = san.includes('+') || san.includes('#');
        const loss = getEvalLossCp(best, c);
        if (isCheckSan && c.scoreType === 'cp' && loss <= 80 && (c.cp ?? c.score ?? 0) >= -120) {
          poolSet.add(c);
        }
      }
    }
    const pool = [...poolSet];
    const scored = pool.map((c) => ({ cand: c, eval: evaluateChecklessCandidate(fen, c, best) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.eval.isCheck || (top.eval.netScore - bestEntry.eval.netScore) >= 10)
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Checkless (${lossTag}): ${topReasons || 'Schach-Druck'}`,
      {
        isBrilliantSetup: false,
        modeReasons: picked.eval.reasons
      }
    );
  }

  if (normStyle === 'pawnless') {
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: 35,
      maxWinDropPct: 3.5,
      minEvalCp: -60,
      onlyMoveGapCp: 50
    });
    const scored = pool.map((c) => ({ cand: c, eval: evaluatePawnlessCandidate(fen, c, best) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.eval.netScore - bestEntry.eval.netScore) >= 10
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Pawnless (${lossTag}): ${topReasons || 'Bauern-Vormarsch'}`,
      {
        isBrilliantSetup: false,
        modeReasons: picked.eval.reasons
      }
    );
  }

  if (normStyle === 'tradeless') {
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: 30,
      maxWinDropPct: 3.0,
      minEvalCp: -60,
      onlyMoveGapCp: 45
    });
    const scored = pool.map((c) => ({ cand: c, eval: evaluateTradelessCandidate(fen, c, best) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.eval.netScore - bestEntry.eval.netScore) >= 10
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Tradeless (${lossTag}): ${topReasons || 'Vermeidet Abtausch'}`,
      {
        isBrilliantSetup: false,
        modeReasons: picked.eval.reasons
      }
    );
  }

  const v8Evaluators = {
    knightless: { fn: evaluateKnightlessCandidate, maxLossCp: 30, maxWinDropPct: 3.0, minEvalCp: -60, onlyMoveGapCp: 45, minGain: 8, fallback: 'Springer-Kunst' },
    bishopless: { fn: evaluateBishoplessCandidate, maxLossCp: 25, maxWinDropPct: 2.5, minEvalCp: -60, onlyMoveGapCp: 40, minGain: 8, fallback: 'Läuferpaar-Strategie' },
    speedless: { fn: evaluateSpeedlessCandidate, maxLossCp: 25, maxWinDropPct: 2.5, minEvalCp: -60, onlyMoveGapCp: 40, minGain: 8, fallback: 'Tempo-Angriff' },
    centerless: { fn: evaluateCenterlessCandidate, maxLossCp: 20, maxWinDropPct: 2.0, minEvalCp: -50, onlyMoveGapCp: 35, minGain: 8, fallback: 'Zentrums-Kontrolle' },
    queenless: { fn: evaluateQueenlessCandidate, maxLossCp: 50, maxWinDropPct: 5.0, minEvalCp: -90, onlyMoveGapCp: 65, minGain: 10, fallback: 'Damen-Druck' }
  };
  if (Object.prototype.hasOwnProperty.call(v8Evaluators, normStyle)) {
    const spec = v8Evaluators[normStyle];
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: spec.maxLossCp,
      maxWinDropPct: spec.maxWinDropPct,
      minEvalCp: spec.minEvalCp,
      onlyMoveGapCp: spec.onlyMoveGapCp
    });
    const scored = pool.map((c) => ({ cand: c, eval: spec.fn(fen, c, best) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.eval.netScore - bestEntry.eval.netScore) >= spec.minGain
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `${cfg.label} (${lossTag}): ${topReasons || spec.fallback}`,
      {
        isBrilliantSetup: false,
        modeReasons: picked.eval.reasons.length ? picked.eval.reasons : [spec.fallback]
      }
    );
  }

  if (normStyle === 'randomless') {
    if (best.scoreType === 'mate' && best.mateIn === 1) {
      return buildModeResult(
        result,
        best,
        cfg,
        'Randomless: Matt in 1 mitgenommen!',
        { isBrilliantSetup: false, modeReasons: ['Matt in 1'] }
      );
    }
    const safePool = candidates.filter((c) => !(c.scoreType === 'mate' && c.mateIn === -1));
    const safe = safePool.length > 0 ? safePool : candidates;
    let pool = safe.filter((c) => c === best || getEvalLossCp(best, c) <= 120);
    if (pool.length < 5) {
      pool = safe.slice(0, Math.min(5, safe.length));
    }
    const weights = pool.map((c) => Math.exp(-Math.min(250, getEvalLossCp(best, c)) / 140));
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    let r = Math.max(0, Math.min(0.999999, rng())) * total;
    let picked = pool[0];
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        picked = pool[i];
        break;
      }
    }
    const pickedRank = candidates.indexOf(picked) + 1;
    const lossTag = formatLossTag(getEvalLossCp(best, picked));
    return buildModeResult(
      result,
      picked,
      cfg,
      `Randomless (${lossTag}): Zufallszug #${pickedRank} aus ${pool.length} Kandidaten`,
      {
        isBrilliantSetup: false,
        modeReasons: [`Zufall #${pickedRank}/${pool.length}`, 'Unberechenbar']
      }
    );
  }

  // Legacy-Kompatibilität für 'tal'
  if (normStyle === 'tal') {
    return {
      ...result,
      mode: 'tal',
      modeLabel: PLAY_MODES.brilliant.label,
      modeAccent: PLAY_MODES.brilliant.accent
    };
  }

  if (normStyle === 'architect') {
    return {
      ...result,
      mode: 'architect',
      modeLabel: PLAY_MODES.architect.label,
      modeAccent: PLAY_MODES.architect.accent
    };
  }

  if (normStyle === 'brilliant') {
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: cfg.maxLossCp,
      maxWinDropPct: cfg.maxWinDropPct,
      minEvalCp: cfg.minEvalCp,
      onlyMoveGapCp: 45
    });
    const brilliantCand = pool.find((c) => c.isBrilliantCandidate);
    if (brilliantCand) {
      const lossTag = formatLossTag(getEvalLossCp(best, brilliantCand));
      return buildModeResult(
        result,
        brilliantCand,
        cfg,
        `Brillant-Modus (${lossTag}): ${brilliantCand.sacrifice?.reason || 'Starkes Opfer'}`,
        { isBrilliantSetup: false, modeReasons: [brilliantCand.sacrifice?.motif || 'Opfer'] }
      );
    }
    const plannedCand = pool.find((c) => Boolean(getPlannedSac(c)));
    if (plannedCand) {
      const ps = getPlannedSac(plannedCand);
      const lossTag = formatLossTag(getEvalLossCp(best, plannedCand));
      const zLabel = ps.inMoves === 1 ? 'Zug' : 'Zügen';
      return buildModeResult(
        result,
        plannedCand,
        cfg,
        `Brillant-Modus (${lossTag}): bereitet Opfer ${ps.san}!! in ${ps.inMoves} ${zLabel} vor`,
        {
          isBrilliantSetup: true,
          plannedSacrifice: ps,
          setupReasons: plannedCand.setup?.reasons || [],
          modeReasons: [`Plan ${ps.san}!! (${ps.inMoves}Z)`]
        }
      );
    }
    const setupCand = result.isBrilliantSetup ? pool.find((c) => c.move === result.move) : null;
    if (setupCand) {
      const lossTag = formatLossTag(getEvalLossCp(best, setupCand));
      return buildModeResult(
        result,
        setupCand,
        cfg,
        `Brillant-Modus (${lossTag}): ${result.reason || 'Brillant-Aufbau'}`,
        {
          isBrilliantSetup: true,
          setupReasons: result.setupReasons || [],
          modeReasons: result.setupReasons || []
        }
      );
    }
    return buildModeResult(
      result,
      best,
      cfg,
      `Brillant-Modus (±0.00): ${result.reason || 'Stärkster Zug'}`,
      { isBrilliantSetup: false }
    );
  }

  if (normStyle === 'crazy') {
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: cfg.maxLossCp,
      maxWinDropPct: cfg.maxWinDropPct,
      minEvalCp: cfg.minEvalCp,
      onlyMoveGapCp: 45
    });
    const scored = pool.map((c) => ({ cand: c, eval: evaluateCrazyCandidate(fen, c, best) }));
    const bestEntry = scored.find((s) => s.cand === best) || scored[0];
    scored.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = scored[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.cand.isBrilliantCandidate || (top.eval.netScore - bestEntry.eval.netScore) >= 14)
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    const isSetup = picked.cand !== best && !picked.cand.isBrilliantCandidate;
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Crazy-Modus (${lossTag}): ${topReasons || 'Schärfste spielbare Variante'}`,
      {
        isBrilliantSetup: isSetup,
        setupReasons: isSetup ? picked.eval.reasons : [],
        modeReasons: picked.eval.reasons
      }
    );
  }

  if (normStyle === 'aggressive') {
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: cfg.maxLossCp,
      maxWinDropPct: cfg.maxWinDropPct,
      minEvalCp: cfg.minEvalCp,
      onlyMoveGapCp: 45
    });
    const bestEval = evaluateAggressiveCandidate(fen, best, best, null);
    const scored = pool.map((c) => ({
      cand: c,
      eval: c === best ? bestEval : evaluateAggressiveCandidate(fen, c, best, bestEval.ownDangerIncrease)
    }));
    const safe = scored.filter((s) => s.cand === best || s.eval.kingSafe !== false);
    const bestEntry = safe.find((s) => s.cand === best) || safe[0];
    safe.sort((a, b) => b.eval.netScore - a.eval.netScore);
    const top = safe[0];
    const shouldSwitch = Boolean(
      top &&
      top.cand !== best &&
      (top.cand.isBrilliantCandidate || (top.eval.netScore - bestEntry.eval.netScore) >= 12)
    );
    const picked = shouldSwitch ? top : bestEntry;
    const lossTag = formatLossTag(picked.eval.evalLossCp);
    const topReasons = picked.eval.reasons.slice(0, 2).join(', ');
    const isSetup = picked.cand !== best && !picked.cand.isBrilliantCandidate;
    return buildModeResult(
      result,
      picked.cand,
      cfg,
      `Aggressiv-Modus (${lossTag}): ${topReasons || 'Maximaler Königsangriff ohne Verlust'}`,
      {
        isBrilliantSetup: isSetup,
        setupReasons: isSetup ? picked.eval.reasons : [],
        modeReasons: picked.eval.reasons
      }
    );
  }

  if (normStyle === 'gm' || normStyle === 'precise') {
    const brilLimit = normStyle === 'precise' ? 10 : 25;
    const brilliant = candidates.find((c) => c.isBrilliantCandidate);
    if (
      brilliant &&
      best.scoreType === 'cp' &&
      brilliant.scoreType === 'cp' &&
      ((best.cp ?? best.score ?? 0) - (brilliant.cp ?? brilliant.score ?? 0)) <= brilLimit
    ) {
      return buildModeResult(
        result,
        brilliant,
        cfg,
        `Großmeister-Opfer: ${brilliant.sacrifice?.reason || ''}`,
        { isBrilliantSetup: false, modeReasons: [brilliant.sacrifice?.motif || 'Opfer'] }
      );
    }
    if (brilliant && best.scoreType === 'mate' && brilliant.scoreType === 'mate' && brilliant.mateIn === best.mateIn) {
      return buildModeResult(
        result,
        brilliant,
        cfg,
        'Großmeister-Matt-Opfer',
        { isBrilliantSetup: false, modeReasons: ['Matt-Opfer'] }
      );
    }
    return buildModeResult(
      result,
      best,
      cfg,
      'Objektiv stärkster Großmeister-Zug',
      { isBrilliantSetup: false, plannedSacrifice: null }
    );
  }

  if (normStyle === 'trap') {
    const pool = filterNearPerfectPool(candidates, {
      maxLossCp: cfg.maxLossCp,
      maxWinDropPct: cfg.maxWinDropPct,
      minEvalCp: cfg.minEvalCp,
      onlyMoveGapCp: 45
    });
    const brilliant = pool.find((c) => c.isBrilliantCandidate);
    if (brilliant) {
      return buildModeResult(result, brilliant, cfg, 'Taktik-Falle mit Opfer', { isBrilliantSetup: false });
    }
    const trapSac = pool.find((c) => c.sacrifice?.isSacrifice && (c.scoreType === 'mate' || (c.cp ?? 0) >= -60));
    if (trapSac) {
      return buildModeResult(result, trapSac, cfg, 'Taktik-Falle mit Opfer', { isBrilliantSetup: false, isBrilliant: true });
    }
    const planned = pool.find((c) => Boolean(getPlannedSac(c)));
    if (planned) {
      const ps = getPlannedSac(planned);
      return buildModeResult(
        result,
        planned,
        cfg,
        `Taktik-Falle: bereitet ${ps.san}!! in ${ps.inMoves} ${ps.inMoves === 1 ? 'Zug' : 'Zügen'} vor`,
        { isBrilliantSetup: true, plannedSacrifice: ps }
      );
    }
    const setupCand = pool.find((c) => c.move === result.move && result.isBrilliantSetup);
    if (setupCand) {
      return buildModeResult(result, setupCand, cfg, result.reason, {
        isBrilliantSetup: true,
        setupReasons: result.setupReasons
      });
    }
    const checking = pool.find((c) => (c.san || '').includes('+') || (c.san || '').includes('#'));
    if (checking) {
      return buildModeResult(result, checking, cfg, 'Taktik-Falle: scharfes Schachgebot', { isBrilliantSetup: false });
    }
    const capturing = pool.find((c) => (c.san || '').includes('x'));
    if (capturing) {
      return buildModeResult(result, capturing, cfg, 'Taktik-Falle: erzwingendes Schlagen', { isBrilliantSetup: false });
    }
    return buildModeResult(result, best, cfg, 'Schärfster Engine-Zug', { isBrilliantSetup: false });
  }

  if (normStyle === 'human') {
    const clampedElo = Math.max(800, Math.min(2600, Number(elo) || 1600));
    if (nativeEloActive) {
      const tag = best.isBrilliantCandidate
        ? `Menschlich (~${clampedElo} Elo, UCI-Elo): geniales Opfer entdeckt!`
        : `Menschlich (~${clampedElo} Elo, UCI-Elo)`;
      return buildModeResult(result, best, cfg, tag, { isBrilliantSetup: false });
    }

    const safePool = candidates.filter(
      (c) => !(c.scoreType === 'mate' && c.mateIn === -1)
    );
    const pool = safePool.length > 0 ? safePool : candidates;
    const temperature = Math.max(8, 300 * Math.exp(-0.0020 * (clampedElo - 800)));

    const maxScore = Math.max(...pool.map((c) => c.score));
    const weights = pool.map((c) => {
      const diff = Math.min(600, Math.max(0, maxScore - c.score));
      return Math.exp(-diff / temperature);
    });
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    let r = Math.max(0, Math.min(0.999999, rng())) * total;
    let picked = pool[0];
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        picked = pool[i];
        break;
      }
    }
    const tag = picked.isBrilliantCandidate
      ? `Menschlich (~${clampedElo} Elo): geniales Opfer entdeckt!`
      : `Menschlich (~${clampedElo} Elo)`;
    return buildModeResult(result, picked, cfg, tag);
  }

    return result;
  };
  return withAntiDrawTag(pickResult());
}
