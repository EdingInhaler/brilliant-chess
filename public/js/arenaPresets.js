import { Chess } from '/vendor/chess.js';
import { generateChess960Fen } from '/chess960.js';
import { START_FEN } from './state.js';

function fenFromMoves(sanMoves) {
  const c = new Chess(START_FEN);
  for (const s of sanMoves) {
    c.move(s);
  }
  return c.fen();
}

export const ARENA_START_PACKS = [
  { id: 'current', label: 'Aktuelle Stellung', positions: [] },
  { id: 'standard', label: 'Grundstellung', positions: [{ name: 'Startstellung', fen: START_FEN }] },
  {
    id: 'gambits',
    label: 'Scharfe Gambits',
    positions: [
      { name: 'Königsgambit', fen: fenFromMoves(['e4', 'e5', 'f4', 'exf4', 'Nf3']) },
      { name: 'Evans-Gambit', fen: fenFromMoves(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4', 'Bxb4', 'c3']) },
      { name: 'Smith-Morra-Gambit', fen: fenFromMoves(['e4', 'c5', 'd4', 'cxd4', 'c3', 'dxc3', 'Nxc3']) },
      { name: 'Dänisches Gambit', fen: fenFromMoves(['e4', 'e5', 'd4', 'exd4', 'c3', 'dxc3', 'Bc4', 'cxb2', 'Bxb2']) },
      { name: 'Fried Liver Vorstufe', fen: fenFromMoves(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5']) },
      { name: 'Benko-Gambit', fen: fenFromMoves(['d4', 'Nf6', 'c4', 'c5', 'd5', 'b5', 'cxb5', 'a6']) }
    ]
  },
  {
    id: 'unbalanced',
    label: 'Unbalanciert (Kampf)',
    positions: [
      { name: 'Sizilianisch Drachen (Yugoslav)', fen: fenFromMoves(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be3', 'Bg7', 'f3', 'O-O', 'Qd2']) },
      { name: 'Königsindisch Angriff', fen: fenFromMoves(['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2', 'e5', 'O-O', 'Nc6']) },
      { name: 'Französisch Winawer', fen: fenFromMoves(['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4', 'e5', 'c5', 'a3', 'Bxc3+', 'bxc3', 'Ne7', 'Qg4']) },
      { name: 'Aljechin-Vierbauern', fen: fenFromMoves(['e4', 'Nf6', 'e5', 'Nd5', 'd4', 'd6', 'c4', 'Nb6', 'f4', 'dxe5', 'fxe5']) },
      { name: 'Griechisches Opfer (+)', fen: 'r1bq1rk1/pppn1ppp/4p3/3pP3/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 1' },
      { name: 'Englischer Angriff Najdorf', fen: fenFromMoves(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3', 'e5', 'Nb3', 'Be6', 'f3']) }
    ]
  },
  {
    id: 'endgames',
    label: 'Kampf-Endspiele',
    positions: [
      { name: 'Turm-Aktivitäts-Endspiel', fen: '4r1k1/p4ppp/8/2P5/8/5P2/P5PP/3R2K1 w - - 0 1' },
      { name: 'Gegenläufer + Damen', fen: '6k1/5p1p/4p1p1/2q5/2B5/4Q3/5PPP/6K1 w - - 0 1' },
      { name: 'Springer vs. Läufer', fen: '8/5pk1/4p1p1/3nP3/3P4/5B2/5PP1/6K1 w - - 0 1' },
      { name: 'Freibauern-Rennen', fen: '8/1p3k2/p7/P7/6P1/5K2/7P/8 w - - 0 1' }
    ]
  },
  { id: 'chess960', label: 'Chess960 (Zufall)', positions: [] }
];

export function pickArenaStartPosition(packId, index = 0, currentFen = START_FEN) {
  if (packId === 'current') {
    return { name: 'Aktuelle Stellung', fen: currentFen || START_FEN };
  }
  if (packId === 'chess960') {
    const pos = generateChess960Fen();
    return { name: `Chess960 #${pos.id}`, fen: pos.fen };
  }
  const pack = ARENA_START_PACKS.find((p) => p.id === packId);
  if (!pack || !pack.positions || pack.positions.length === 0) {
    return { name: 'Startstellung', fen: START_FEN };
  }
  const entry = pack.positions[((index % pack.positions.length) + pack.positions.length) % pack.positions.length];
  return { name: entry.name, fen: entry.fen };
}
