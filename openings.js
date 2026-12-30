// Kompaktes deutsches ECO-Eröffnungsbuch (Standard-SAN-Folgen von chess.js)
export const OPENING_BOOK = [
  // A — Flankeneröffnungen & Unregelmäßige
  { eco: 'A00', name: 'Polnische Eröffnung (Orang-Utan)', moves: 'b4' },
  { eco: 'A01', name: 'Larsen-Eröffnung', moves: 'b3' },
  { eco: 'A02', name: 'Bird-Eröffnung', moves: 'f4' },
  { eco: 'A04', name: 'Réti-Eröffnung', moves: 'Nf3' },
  { eco: 'A05', name: 'Réti: Königsindischer Aufbau', moves: 'Nf3 Nf6' },
  { eco: 'A06', name: 'Zukertort-Eröffnung', moves: 'Nf3 d5' },
  { eco: 'A07', name: 'Königsindischer Angriff', moves: 'Nf3 d5 g3' },
  { eco: 'A10', name: 'Englische Eröffnung', moves: 'c4' },
  { eco: 'A15', name: 'Englisch: Anglo-Indisch', moves: 'c4 Nf6' },
  { eco: 'A20', name: 'Englisch: Sizilianisch im Anzug', moves: 'c4 e5' },
  { eco: 'A22', name: 'Englisch: Bremen-System', moves: 'c4 e5 Nc3 Nf6' },
  { eco: 'A30', name: 'Englisch: Symmetrisch', moves: 'c4 c5' },
  { eco: 'A40', name: 'Damenbauernspiel', moves: 'd4' },
  { eco: 'A43', name: 'Alte Benoni-Verteidigung', moves: 'd4 c5' },
  { eco: 'A45', name: 'Trompowsky-Angriff', moves: 'd4 Nf6 Bg5' },
  { eco: 'A46', name: 'Torre-Angriff', moves: 'd4 Nf6 Nf3' },
  { eco: 'A48', name: 'Ostindisch / London gegen Nf6', moves: 'd4 Nf6 Nf3 g6' },
  { eco: 'A51', name: 'Budapester Gambit', moves: 'd4 Nf6 c4 e5' },
  { eco: 'A56', name: 'Benoni-Verteidigung', moves: 'd4 Nf6 c4 c5' },
  { eco: 'A57', name: 'Wolga-/Benkö-Gambit', moves: 'd4 Nf6 c4 c5 d5 b5' },
  { eco: 'A60', name: 'Moderne Benoni-Verteidigung', moves: 'd4 Nf6 c4 c5 d5 e6' },
  { eco: 'A80', name: 'Holländische Verteidigung', moves: 'd4 f5' },
  { eco: 'A84', name: 'Holländisch: Klassisch', moves: 'd4 f5 c4 Nf6' },

  // B — Halboffene Spiele
  { eco: 'B00', name: 'Unregelmäßige Königsbauernspiele', moves: 'e4' },
  { eco: 'B01', name: 'Skandinavische Verteidigung', moves: 'e4 d5' },
  { eco: 'B01', name: 'Skandinavisch: Hauptvariante', moves: 'e4 d5 exd5 Qxd5 Nc3' },
  { eco: 'B02', name: 'Aljechin-Verteidigung', moves: 'e4 Nf6' },
  { eco: 'B06', name: 'Moderne Verteidigung', moves: 'e4 g6' },
  { eco: 'B07', name: 'Pirc-Verteidigung', moves: 'e4 d6 d4 Nf6 Nc3' },
  { eco: 'B10', name: 'Caro-Kann-Verteidigung', moves: 'e4 c6' },
  { eco: 'B12', name: 'Caro-Kann: Vorstoßvariante', moves: 'e4 c6 d4 d5 e5' },
  { eco: 'B13', name: 'Caro-Kann: Abtauschvariante', moves: 'e4 c6 d4 d5 exd5 cxd5' },
  { eco: 'B14', name: 'Caro-Kann: Panow-Angriff', moves: 'e4 c6 d4 d5 exd5 cxd5 c4' },
  { eco: 'B18', name: 'Caro-Kann: Klassische Variante', moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5' },
  { eco: 'B20', name: 'Sizilianische Verteidigung', moves: 'e4 c5' },
  { eco: 'B21', name: 'Sizilianisch: Smith-Morra-Gambit', moves: 'e4 c5 d4 cxd4 c3' },
  { eco: 'B22', name: 'Sizilianisch: Alapin-Variante', moves: 'e4 c5 c3' },
  { eco: 'B23', name: 'Sizilianisch: Geschlossen', moves: 'e4 c5 Nc3' },
  { eco: 'B30', name: 'Sizilianisch: Rossolimo-Vorstufe', moves: 'e4 c5 Nf3 Nc6' },
  { eco: 'B31', name: 'Sizilianisch: Rossolimo-Variante', moves: 'e4 c5 Nf3 Nc6 Bb5' },
  { eco: 'B40', name: 'Sizilianisch: Französische Variante', moves: 'e4 c5 Nf3 e6' },
  { eco: 'B50', name: 'Sizilianisch: Offener Aufbau', moves: 'e4 c5 Nf3 d6' },
  { eco: 'B52', name: 'Sizilianisch: Moskauer Variante', moves: 'e4 c5 Nf3 d6 Bb5+' },
  { eco: 'B54', name: 'Sizilianisch: Offen', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4' },
  { eco: 'B70', name: 'Sizilianisch: Drachenvariante', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6' },
  { eco: 'B76', name: 'Sizilianisch: Drachen (Jugoslawischer Angriff)', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3' },
  { eco: 'B80', name: 'Sizilianisch: Scheveningen-Variante', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6' },
  { eco: 'B90', name: 'Sizilianisch: Najdorf-Variante', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6' },

  // C — Offene Spiele & Französisch
  { eco: 'C00', name: 'Französische Verteidigung', moves: 'e4 e6' },
  { eco: 'C01', name: 'Französisch: Abtauschvariante', moves: 'e4 e6 d4 d5 exd5 exd5' },
  { eco: 'C02', name: 'Französisch: Vorstoßvariante', moves: 'e4 e6 d4 d5 e5' },
  { eco: 'C03', name: 'Französisch: Tarrasch-Variante', moves: 'e4 e6 d4 d5 Nd2' },
  { eco: 'C10', name: 'Französisch: Klassisch/Rubinstein', moves: 'e4 e6 d4 d5 Nc3' },
  { eco: 'C11', name: 'Französisch: Hauptvariante', moves: 'e4 e6 d4 d5 Nc3 Nf6' },
  { eco: 'C15', name: 'Französisch: Winawer-Variante', moves: 'e4 e6 d4 d5 Nc3 Bb4' },
  { eco: 'C20', name: 'Offene Spiele', moves: 'e4 e5' },
  { eco: 'C21', name: 'Mittelgambit / Nordisches Gambit', moves: 'e4 e5 d4 exd4' },
  { eco: 'C23', name: 'Läuferspiel', moves: 'e4 e5 Bc4' },
  { eco: 'C25', name: 'Wiener Partie', moves: 'e4 e5 Nc3' },
  { eco: 'C29', name: 'Wiener Gambit', moves: 'e4 e5 Nc3 Nf6 f4' },
  { eco: 'C30', name: 'Königsgambit', moves: 'e4 e5 f4' },
  { eco: 'C33', name: 'Angenommenes Königsgambit', moves: 'e4 e5 f4 exf4' },
  { eco: 'C40', name: 'Königsspringerspiel', moves: 'e4 e5 Nf3' },
  { eco: 'C41', name: 'Philidor-Verteidigung', moves: 'e4 e5 Nf3 d6' },
  { eco: 'C42', name: 'Russische Verteidigung (Petrow)', moves: 'e4 e5 Nf3 Nf6' },
  { eco: 'C44', name: 'Schottische Vorstufe', moves: 'e4 e5 Nf3 Nc6' },
  { eco: 'C45', name: 'Schottische Partie', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4' },
  { eco: 'C46', name: 'Dreispringerspiel', moves: 'e4 e5 Nf3 Nc6 Nc3' },
  { eco: 'C47', name: 'Vierspringerspiel', moves: 'e4 e5 Nf3 Nc6 Nc3 Nf6' },
  { eco: 'C48', name: 'Spanisches Vierspringerspiel', moves: 'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5' },
  { eco: 'C50', name: 'Italienische Partie', moves: 'e4 e5 Nf3 Nc6 Bc4' },
  { eco: 'C51', name: 'Evans-Gambit', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4' },
  { eco: 'C53', name: 'Italienisch: Giuoco Piano', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5' },
  { eco: 'C55', name: 'Zweispringerspiel im Nachzug', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6' },
  { eco: 'C57', name: 'Zweispringerspiel: Fried-Liver-Angriff', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5' },
  { eco: 'C60', name: 'Spanische Partie (Ruy López)', moves: 'e4 e5 Nf3 Nc6 Bb5' },
  { eco: 'C65', name: 'Spanisch: Berliner Verteidigung', moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6' },
  { eco: 'C70', name: 'Spanisch: Morphy-Verteidigung', moves: 'e4 e5 Nf3 Nc6 Bb5 a6' },
  { eco: 'C78', name: 'Spanisch: Geschlossene Morphy-Variante', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6' },
  { eco: 'C84', name: 'Spanisch: Geschlossene Verteidigung', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7' },
  { eco: 'C89', name: 'Spanisch: Marshall-Angriff', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5' },

  // D — Geschlossene Spiele
  { eco: 'D00', name: 'Damenbauernspiel (d4 d5)', moves: 'd4 d5' },
  { eco: 'D01', name: 'Richter-Veresov-Angriff', moves: 'd4 d5 Nc3 Nf6 Bg5' },
  { eco: 'D02', name: 'Londoner System', moves: 'd4 d5 Bf4' },
  { eco: 'D02', name: 'Londoner System', moves: 'd4 d5 Nf3 Nf6 Bf4' },
  { eco: 'D05', name: 'Colle-System', moves: 'd4 d5 Nf3 Nf6 e3' },
  { eco: 'D06', name: 'Damengambit', moves: 'd4 d5 c4' },
  { eco: 'D10', name: 'Slawische Verteidigung', moves: 'd4 d5 c4 c6' },
  { eco: 'D15', name: 'Slawisch: Hauptvariante', moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3' },
  { eco: 'D20', name: 'Angenommenes Damengambit', moves: 'd4 d5 c4 dxc4' },
  { eco: 'D30', name: 'Abgelehntes Damengambit', moves: 'd4 d5 c4 e6' },
  { eco: 'D32', name: 'Tarrasch-Verteidigung', moves: 'd4 d5 c4 e6 Nc3 c5' },
  { eco: 'D35', name: 'Abgelehntes Damengambit: Abtauschvariante', moves: 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5' },
  { eco: 'D43', name: 'Halbslawische Verteidigung', moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6' },
  { eco: 'D80', name: 'Grünfeld-Indische Verteidigung', moves: 'd4 Nf6 c4 g6 Nc3 d5' },
  { eco: 'D85', name: 'Grünfeld: Abtauschvariante', moves: 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4' },

  // E — Indische Verteidigungen
  { eco: 'E00', name: 'Katalanische Eröffnung', moves: 'd4 Nf6 c4 e6 g3' },
  { eco: 'E11', name: 'Bogo-Indische Verteidigung', moves: 'd4 Nf6 c4 e6 Nf3 Bb4+' },
  { eco: 'E12', name: 'Damenindische Verteidigung', moves: 'd4 Nf6 c4 e6 Nf3 b6' },
  { eco: 'E20', name: 'Nimzo-Indische Verteidigung', moves: 'd4 Nf6 c4 e6 Nc3 Bb4' },
  { eco: 'E60', name: 'Königsindische Verteidigung', moves: 'd4 Nf6 c4 g6' },
  { eco: 'E61', name: 'Königsindisch: Klassisch', moves: 'd4 Nf6 c4 g6 Nc3 Bg7' },
  { eco: 'E70', name: 'Königsindisch: Vierbauern-/Hauptsystem', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6' }
];

// Scharfe taktische Angriffs- und Gambit-Linien für die Engine (Tal-/Taktik-Falle-Stile)
export const SHARP_BOOK_LINES = [
  { eco: 'C51', name: 'Evans-Gambit (Hauptvariante)', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4 exd4 O-O', sharp: true, weight: 14 },
  { eco: 'C57', name: 'Fried-Liver-Angriff', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7', sharp: true, weight: 14 },
  { eco: 'C33', name: 'Königsgambit (Kieseritzky)', moves: 'e4 e5 f4 exf4 Nf3 g5 h4 g4 Ne5', sharp: true, weight: 12 },
  { eco: 'C29', name: 'Wiener Gambit', moves: 'e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4', sharp: true, weight: 12 },
  { eco: 'C44', name: 'Schottisches Gambit', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Bc4', sharp: true, weight: 12 },
  { eco: 'B21', name: 'Smith-Morra-Gambit', moves: 'e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3', sharp: true, weight: 12 },
  { eco: 'B76', name: 'Sizilianisch Drachen (Jugoslawischer Angriff)', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6 Bc4', sharp: true, weight: 14 },
  { eco: 'B90', name: 'Sizilianisch Najdorf (Englischer Angriff)', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3', sharp: true, weight: 13 },
  { eco: 'B96', name: 'Sizilianisch Najdorf (Bg5)', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4', sharp: true, weight: 13 },
  { eco: 'C89', name: 'Spanisch Marshall-Angriff', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5 exd5 Nxd5', sharp: true, weight: 13 },
  { eco: 'A57', name: 'Wolga-/Benkö-Gambit', moves: 'd4 Nf6 c4 c5 d5 b5 cxb5 a6 bxa6', sharp: true, weight: 11 },
  { eco: 'A52', name: 'Budapester Gambit', moves: 'd4 Nf6 c4 e5 dxe5 Ng4', sharp: true, weight: 11 },
  { eco: 'C18', name: 'Französisch Winawer (scharf)', moves: 'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7 Qg4', sharp: true, weight: 12 },
  { eco: 'B14', name: 'Caro-Kann Panow-Angriff', moves: 'e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6 Nf3', sharp: true, weight: 10 },
  { eco: 'D85', name: 'Grünfeld Abtauschvariante', moves: 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Bc4 c5 Ne2', sharp: true, weight: 12 },
  { eco: 'E76', name: 'Königsindisch Vierbauernangriff', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f4 O-O Nf3', sharp: true, weight: 11 },
  { eco: 'C21', name: 'Nordisches Gambit', moves: 'e4 e5 d4 exd4 c3 dxc3 Bc4', sharp: true, weight: 12 },
  { eco: 'B89', name: 'Sizilianisch Velimirović-Angriff', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6 Bc4 e6 Be3 Be7 Qe2 O-O O-O-O', sharp: true, weight: 13 },
  { eco: 'B33', name: 'Sizilianisch Sveshnikov-Variante', moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6 Bg5 a6 Na3 b5 Nd5 Be7', sharp: true, weight: 12 },
  { eco: 'B67', name: 'Sizilianisch Richter-Rauzer', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6 Bg5 e6 Qd2 a6 O-O-O Bd7 f4', sharp: true, weight: 12 },
  { eco: 'E97', name: 'Königsindisch Bajonettangriff', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7 b4', sharp: true, weight: 12 },
  { eco: 'D44', name: 'Halbslawisch Botwinnik-System', moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6 Bg5 dxc4 e4 b5 e5 h6 Bh4 g5 Nxg5', sharp: true, weight: 13 },
  { eco: 'C13', name: 'Französisch Aljechin-Chatard-Angriff', moves: 'e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7 h4', sharp: true, weight: 12 },
  { eco: 'B12', name: 'Caro-Kann Tal-Variante', moves: 'e4 c6 d4 d5 e5 Bf5 h4 h5 Bd3 Bxd3 Qxd3', sharp: true, weight: 11 },
  { eco: 'C58', name: 'Italienisch Polerio-Verteidigung', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 Bb5+ c6 dxc6 bxc6 Be2', sharp: true, weight: 11 },
  { eco: 'C80', name: 'Spanisch Offene Verteidigung', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4 d4 b5 Bb3 d5 dxe5 Be6', sharp: true, weight: 11 },
  { eco: 'A26', name: 'Englisch Botwinnik-Angriff', moves: 'c4 e5 Nc3 Nc6 g3 g6 Bg2 Bg7 e4 d6 Nge2 f5 d3 Nf6', sharp: true, weight: 10 },
  { eco: 'C42', name: 'Stafford-Gambit (Giftfalle)', moves: 'e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6', sharp: true, dirty: true, weight: 13 },
  { eco: 'C57', name: 'Traxler-Gegenangriff (Giftfalle)', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 Bc5 Nxf7 Bxf2+', sharp: true, dirty: true, weight: 13 },
  { eco: 'D08', name: 'Albin-Gegengambit (Lasker-Falle)', moves: 'd4 d5 c4 e5 dxe5 d4 Nf3 Nc6', sharp: true, dirty: true, weight: 12 },
  { eco: 'C40', name: 'Elefanten-Gambit (Dreckig)', moves: 'e4 e5 Nf3 d5 exd5 Bd6', sharp: true, dirty: true, weight: 10 },
  { eco: 'C44', name: 'Göring-Gambit', moves: 'e4 e5 Nf3 Nc6 d4 exd4 c3 dxc3 Bc4', sharp: true, weight: 12 },
  { eco: 'D00', name: 'Blackmar-Diemer-Gambit', moves: 'd4 d5 e4 dxe4 Nc3 Nf6 f3 exf3 Nxf3', sharp: true, weight: 11 },
  { eco: 'C51', name: 'Evans-Gambit (Abgelehnt)', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bb6', sharp: true, weight: 10 },
  { eco: 'B32', name: 'Sizilianisch Löwenthal', moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 e5', sharp: true, weight: 11 },
  { eco: 'C56', name: 'Max-Lange-Angriff', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 d4 exd4 O-O Bc5 e5', sharp: true, weight: 13 },
  { eco: 'A87', name: 'Holländisch Leningrad', moves: 'd4 f5 g3 Nf6 Bg2 g6 Nf3 Bg7 O-O', sharp: true, weight: 10 },
  { eco: 'E81', name: 'Königsindisch Sämisch', moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 O-O Be3', sharp: true, weight: 11 },
  { eco: 'A30', name: 'Englisch Igel-System', moves: 'c4 c5 Nf3 Nf6 g3 b6 Bg2 Bb7 O-O e6', sharp: false, weight: 9 }
];

const PARSED_BOOK = OPENING_BOOK.map((entry) => ({
  ...entry,
  tokens: entry.moves.trim().split(/\s+/)
}));

const ALL_BOOK_TOKENS = [
  ...PARSED_BOOK.map((e) => e.tokens),
  ...SHARP_BOOK_LINES.map((e) => e.moves.trim().split(/\s+/))
];

/**
 * Findet die tiefste passende Eröffnung anhand einer SAN-Zughistorie.
 */
export function detectOpening(sanHistory) {
  if (!Array.isArray(sanHistory) || sanHistory.length === 0) return null;

  let best = null;
  for (const entry of PARSED_BOOK) {
    if (entry.tokens.length > sanHistory.length) continue;
    let matches = true;
    for (let i = 0; i < entry.tokens.length; i++) {
      if (sanHistory[i] !== entry.tokens[i]) {
        matches = false;
        break;
      }
    }
    if (matches && (!best || entry.tokens.length >= best.matchedPlies)) {
      best = {
        eco: entry.eco,
        name: entry.name,
        matchedPlies: entry.tokens.length
      };
    }
  }
  return best;
}

/**
 * Prüft, ob die gespielte SAN-Folge ein exaktes Präfix einer bekannten Buchvariante ist.
 */
export function isBookPosition(sanHistory) {
  if (!Array.isArray(sanHistory) || sanHistory.length === 0) return false;
  for (const tokens of ALL_BOOK_TOKENS) {
    if (sanHistory.length > tokens.length) continue;
    let matches = true;
    for (let i = 0; i < sanHistory.length; i++) {
      if (sanHistory[i] !== tokens[i]) {
        matches = false;
        break;
      }
    }
    if (matches) return true;
  }
  return false;
}
