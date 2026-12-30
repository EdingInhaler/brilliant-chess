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
  {
    id: 'tcec_battle',
    label: '⚔️ TCEC Kampf (Empfohlen)',
    positions: [
      { name: 'Sizilianisch Drachen (Gegen-Rochaden)', fen: fenFromMoves(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be3', 'Bg7', 'f3', 'O-O', 'Qd2', 'Nc6', 'Bc4', 'Bd7', 'O-O-O']) },
      { name: 'Sizilianisch Najdorf (Englischer Angriff)', fen: fenFromMoves(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3', 'e5', 'Nb3', 'Be6', 'f3', 'Be7', 'Qd2', 'O-O', 'O-O-O']) },
      { name: 'Königsindisch Mar del Plata (Flügelsturm)', fen: fenFromMoves(['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2', 'e5', 'O-O', 'Nc6', 'd5', 'Ne7', 'Ne1', 'Nd7', 'Be3', 'f5']) },
      { name: 'Halbslawisch Botwinnik (Taktik-Chaos)', fen: fenFromMoves(['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'e6', 'Bg5', 'dxc4', 'e4', 'b5', 'e5', 'h6', 'Bh4', 'g5', 'Nxg5', 'hxg5', 'Bxg5', 'Nbd7']) },
      { name: 'Französisch Winawer (Giftbauern-Schlacht)', fen: fenFromMoves(['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4', 'e5', 'c5', 'a3', 'Bxc3+', 'bxc3', 'Ne7', 'Qg4', 'Qc7', 'Qxg7', 'Rg8', 'Qxh7', 'cxd4']) },
      { name: 'Spanisch Marshall-Angriff (Opfer-Initiative)', fen: fenFromMoves(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'O-O', 'c3', 'd5', 'exd5', 'Nxd5', 'Nxe5', 'Nxe5', 'Rxe5', 'c6']) },
      { name: 'Sizilianisch Sweschnikow (Dynamik)', fen: fenFromMoves(['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'e5', 'Ndb5', 'd6', 'Bg5', 'a6', 'Na3', 'b5', 'Nd5', 'Be7', 'Bxf6', 'Bxf6']) },
      { name: 'Grünfeld-Indisch Abtausch (Zentrumskampf)', fen: fenFromMoves(['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5', 'cxd5', 'Nxd5', 'e4', 'Nxc3', 'bxc3', 'Bg7', 'Bc4', 'c5', 'Ne2', 'Nc6', 'Be3', 'O-O', 'O-O']) },
      { name: 'Dame vs. 2 Türme (Asymmetrie)', fen: 'r3r1k1/pp2bppp/5n2/3p4/3P4/2PBPN2/PP3PPP/3Q2K1 w - - 0 1' },
      { name: '3 Leichtfiguren vs. Dame (Schlacht)', fen: '4r1k1/pp3ppp/2p2q2/3p4/3P4/2PBBN2/PP3PPP/4R1K1 w - - 0 1' }
    ]
  },
  {
    id: 'extreme_chaos',
    label: '🔥 Extrem-Opfer (Chaos-Gambits)',
    positions: [
      { name: 'Halloween-Gambit (Springer-Opfer!)', fen: fenFromMoves(['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'Nxe5', 'Nxe5', 'd4']) },
      { name: 'Cochrane-Gambit (f7-Opfer!)', fen: fenFromMoves(['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nxf7', 'Kxf7', 'd4']) },
      { name: 'Stafford-Gambit (Giftfalle)', fen: fenFromMoves(['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3', 'Bc5']) },
      { name: 'Muzio-Gambit', fen: fenFromMoves(['e4', 'e5', 'f4', 'exf4', 'Nf3', 'g5', 'Bc4', 'g4', 'O-O', 'gxf3', 'Qxf3']) },
      { name: 'Traxler-Chaos', fen: fenFromMoves(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'Bc5', 'Nxf7', 'Bxf2+', 'Kxf2', 'Nxe4+']) },
      { name: 'Königsgambit Kieseritzky', fen: fenFromMoves(['e4', 'e5', 'f4', 'exf4', 'Nf3', 'g5', 'h4', 'g4', 'Ne5']) }
    ]
  },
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
  {
    id: 'classics_v8',
    label: '🏆 Klassiker & GM-Schlachten (v8.0)',
    positions: [
      { name: 'Sizilianisch Rossolimo (Läufer-Schlacht)', fen: fenFromMoves(['e4', 'c5', 'Nf3', 'Nc6', 'Bb5', 'g6', 'O-O', 'Bg7', 'Re1', 'e5', 'b4']) },
      { name: 'Max-Lange-Angriff (Sturm)', fen: fenFromMoves(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd4', 'exd4', 'O-O', 'Bc5', 'e5', 'd5']) },
      { name: 'Königsindisch Sämisch (Zentrum)', fen: fenFromMoves(['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'f3', 'O-O', 'Be3', 'e5', 'd5']) },
      { name: 'Holländisch Leningrad (Asymmetrie)', fen: fenFromMoves(['d4', 'f5', 'g3', 'Nf6', 'Bg2', 'g6', 'Nf3', 'Bg7', 'O-O', 'O-O', 'c4', 'd6']) },
      { name: 'Englisch Igel-System (Spannung)', fen: fenFromMoves(['c4', 'c5', 'Nf3', 'Nf6', 'g3', 'b6', 'Bg2', 'Bb7', 'O-O', 'e6', 'Nc3', 'Be7', 'd4', 'cxd4', 'Qxd4']) },
      { name: 'Blackmar-Diemer-Gambit (Blitz)', fen: fenFromMoves(['d4', 'd5', 'e4', 'dxe4', 'Nc3', 'Nf6', 'f3', 'exf3', 'Nxf3']) }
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
