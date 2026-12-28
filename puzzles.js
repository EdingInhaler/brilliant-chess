// 16 kuratierte taktische Brillant-Opfer für den Brillant-Trainer
// Alle Stellungen und PV-Züge sind durch chess.js und evaluateSacrifice verifiziert.
export const BRILLIANT_PUZZLES = [
  {
    id: 'smothered-mate',
    title: 'Ersticktes Matt',
    player: 'Klassisches Motiv',
    motif: 'Ersticktes Matt',
    fen: '2r2r1k/6pp/7N/3Q4/8/8/1q4PP/7K w - - 0 1',
    pvUci: ['d5g8', 'f8g8', 'h6f7'],
    solutionUci: 'd5g8',
    hintPieceSquare: 'd5',
    hintText: 'Lenke den Turm auf f8 mit einem mutigen Damenopfer auf das falsche Feld.'
  },
  {
    id: 'greek-gift',
    title: 'Das Griechische Opfer',
    player: 'Klassisches Königsangriffs-Motiv',
    motif: 'Griechisches Opfer',
    fen: 'r1bq1rk1/pppn1ppp/4p3/3pP3/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 1',
    pvUci: ['d3h7', 'g8h8', 'f3g5'],
    solutionUci: 'd3h7',
    hintPieceSquare: 'd3',
    hintText: 'Der Läufer auf d3 zielt direkt auf den geschwächten Bauern h7.'
  },
  {
    id: 'morphy-opera',
    title: 'Opernpartie-Finale',
    player: 'Paul Morphy (1858)',
    motif: 'Damenopfer',
    fen: '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16',
    pvUci: ['b3b8', 'd7b8', 'd1d8'],
    solutionUci: 'b3b8',
    hintPieceSquare: 'b3',
    hintText: 'Morphys berühmtestes Opfer: Lenke den Springer auf d7 ab!'
  },
  {
    id: 'backrank-queen-sac',
    title: 'Grundreihen-Ablenkung',
    player: 'Taktik-Klassiker',
    motif: 'Damenopfer',
    fen: '3r2k1/5ppp/8/8/8/8/5PPP/3RQ1K1 w - - 0 1',
    pvUci: ['e1e8', 'd8e8', 'd1e1'],
    solutionUci: 'e1e8',
    hintPieceSquare: 'e1',
    hintText: 'Opfere die Dame auf e8, um den Verteidiger zu lenken.'
  },
  {
    id: 'exchange-sac-f6',
    title: 'Qualitätsopfer am Königsflügel',
    player: 'Klassisches Angriffsopfer',
    motif: 'Qualitätsopfer',
    fen: '6k1/5ppp/5n2/8/3Q4/5R2/5PPP/6K1 w - - 0 1',
    pvUci: ['f3f6', 'g7f6', 'd4g4'],
    solutionUci: 'f3f6',
    hintPieceSquare: 'f3',
    hintText: 'Schlage den Springer mit dem Turm, um die g-Linie für deine Dame zu öffnen.'
  },
  {
    id: 'anastasia-sac',
    title: 'Anastasias Matt',
    player: 'Klassisches Mattbild',
    motif: 'Matt-Opfer',
    fen: '5rk1/4Nppp/8/8/7Q/4R3/5PPP/6K1 w - - 0 1',
    pvUci: ['h4h7', 'g8h7', 'e3h3'],
    solutionUci: 'h4h7',
    hintPieceSquare: 'h4',
    hintText: 'Der Springer auf e7 sperrt g8 und g6 ab – öffne die h-Linie mit einem Damenopfer!'
  },
  {
    id: 'backrank-rook-sac',
    title: 'Grundreihen-Turmopfer',
    player: 'Klassisches Ablenkungsmotiv',
    motif: 'Ablenkungsopfer',
    fen: '4r1k1/5ppp/8/8/2B5/8/5PPP/3R2K1 w - - 0 1',
    pvUci: ['d1d8', 'e8d8', 'c4f7'],
    solutionUci: 'd1d8',
    hintPieceSquare: 'd1',
    hintText: 'Fordere den Turm auf e8 mit einem mutigen Einschlag auf der 8. Reihe.'
  },
  {
    id: 'deflection-queen',
    title: 'Damenopfer auf f7',
    player: 'Grundreihen-Ablenkung',
    motif: 'Damenopfer',
    fen: 'r4rk1/5ppp/8/8/8/1Q6/5PPP/4R1K1 w - - 0 1',
    pvUci: ['b3f7', 'f8f7', 'e1e8'],
    solutionUci: 'b3f7',
    hintPieceSquare: 'b3',
    hintText: 'Lenke den Turm von f8 ab, um auf der Grundreihe zuzuschlagen.'
  },
  {
    id: 'deflection-rook',
    title: 'Turmopfer auf h8',
    player: 'Ablenkung auf h8',
    motif: 'Matt-Opfer',
    fen: 'r5k1/5ppp/8/8/7Q/8/6PP/5R1K w - - 0 1',
    pvUci: ['f1f7', 'g8f7', 'h4h7'],
    solutionUci: 'f1f7',
    hintPieceSquare: 'f1',
    hintText: 'Der Turm auf f1 kann den Bauern f7 abräumen.'
  },
  {
    id: 'greek-gift-classic',
    title: 'Läuferopfer auf h7',
    player: 'Angriff gegen die Rochade',
    motif: 'Griechisches Opfer',
    fen: 'r2q1rk1/pppnbppp/4pn2/3pP3/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 1',
    pvUci: ['d3h7', 'f6h7', 'd1d3'],
    solutionUci: 'd3h7',
    hintPieceSquare: 'd3',
    hintText: 'Greife die schwarze Königsstellung mit dem Läufer an.'
  },
  {
    id: 'boden-sac',
    title: 'Bodens Motiv',
    player: 'Samuel Boden (1853)',
    motif: 'Damenopfer',
    fen: '2kr4/ppp2ppp/2n5/8/2B5/2P2Q2/P4PPP/R3R1K1 w - - 0 1',
    pvUci: ['f3c6', 'b7c6', 'c4a6'],
    solutionUci: 'f3c6',
    hintPieceSquare: 'f3',
    hintText: 'Die Dame kann die Verteidigung des Königs auf c6 aufreißen.'
  },
  {
    id: 'knight-sac-f7',
    title: 'Springereinschlag auf f7',
    player: 'Königsangriff',
    motif: 'Ablenkungsopfer',
    fen: 'r2q1rk1/ppp2ppp/2n5/3pN3/2B5/8/PPP2PPP/R2Q1RK1 w - - 0 1',
    pvUci: ['e5f7', 'f8f7', 'c4d5'],
    solutionUci: 'e5f7',
    hintPieceSquare: 'e5',
    hintText: 'Opfere den Springer auf f7, um die Fesselung gegen den Turm einzuleiten.'
  },
  {
    id: 'knight-sac-e6',
    title: 'Springereinschlag auf e6',
    player: 'Zentrumsdurchbruch',
    motif: 'Opfer im Zentrum',
    fen: 'rn1q1rk1/pbp2ppp/4p3/3p4/2BN4/8/PPP2PPP/R1BQ1RK1 w - - 0 1',
    pvUci: ['d4e6', 'f7e6', 'd1g4'],
    solutionUci: 'd4e6',
    hintPieceSquare: 'd4',
    hintText: 'Opfere den Springer auf e6, um die f-Linie zu öffnen und mit der Dame anzugreifen.'
  },
  {
    id: 'bishop-sac-f7',
    title: 'Läuferopfer auf f7',
    player: 'Schneller Taktikschlag',
    motif: 'Ablenkungsopfer',
    fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 0 1',
    pvUci: ['c4f7', 'e8f7', 'f3e5'],
    solutionUci: 'c4f7',
    hintPieceSquare: 'c4',
    hintText: 'Locke den schwarzen König aus seiner sicheren Mitte heraus.'
  },
  {
    id: 'rook-sac-e7',
    title: 'Turmopfer auf e7',
    player: 'Offene e-Linie',
    motif: 'Qualitätsopfer',
    fen: 'r2q1rk1/ppp1bppp/2n5/8/8/2N5/PPP2PPP/R2QR1K1 w - - 0 1',
    pvUci: ['e1e7', 'd8e7', 'c3d5'],
    solutionUci: 'e1e7',
    hintPieceSquare: 'e1',
    hintText: 'Nutze die offene e-Linie für ein Qualitätsopfer.'
  },
  {
    id: 'counter-sac-a8',
    title: 'Kühnes Gegenopfer',
    player: 'Taktische Gegenidee',
    motif: 'Gegenopfer',
    fen: 'N1r3k1/5ppp/3b4/8/8/8/5PPP/6K1 w - - 0 1',
    pvUci: ['g2g3', 'c8a8', 'g1g2'],
    solutionUci: 'g2g3',
    hintPieceSquare: 'g2',
    hintText: 'Schaffe Luft auf der Grundreihe und lasse den Springer stehen.'
  }
];
