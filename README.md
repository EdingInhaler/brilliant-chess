# Brilliant Chess v10.0

Lokales Schachstudio und Analyse-Labor auf Basis persistenter UCI-Engines (**Reckless**, **Stockfish 15–19**, **Leela/Lc0**, **Obsidian**, **Berserk** u. a.) — jetzt als **All-Engines & Legends Edition** mit **38 eingebauten KI-Modellen** (neu: **Stockfish 15.1–19**, **Leela (Lc0)**, **AlphaZero**, **Maia**, **Torch**, **Komodo Dragon**, **Obsidian**, **Berserk**!), **1-Klick GitHub Engine-Installer** (`engines/`), **automatischem Native-Routing**, **Schwachstellen-Scanner & Nemesis**, **Multi-Engine-Turnieren**, **Blindschach**, **Hand & Brain**, **Handicap**, **Daily Challenge** und **Command Palette (`Strg+K`)**.

## Installation & Updates über GitHub

```bash
git clone https://github.com/EdingInhaler/brilliant-chess.git
cd brilliant-chess
npm install
```

Lege deine lokale Engine-Binary (z. B. `reckless.exe` oder `stockfish.exe`) direkt in den Projektordner oder nach `engines/` — oder installiere offizielle Releases später per **1-Klick** im **Engine-Manager** (`⚙ Parameter` → `⬇ 1-Klick Install`).

- **Windows:** Doppelklick auf **`start.bat`** *(Updates per **`update.bat`**)*
- **Terminal:** `npm start` (Benchmark: `npm run bench`)

Danach `http://127.0.0.1:3000` öffnen und einmal **`Strg+F5`** drücken.

## Features in v10.0 (All-Engines & Legends Edition)

- **12 neue Engine-Modelle & Legenden (`26 → 38`, `engine/recklessModels.js`, `engine/modes.js`, `engine/book.js`):**
  - **Stockfish-Ära:** **`Stockfish 19`** (`0 cp · SFNNv16`), **`Stockfish 18`** (`≤ 5 cp · Corr.`), **`Stockfish 17.1`** (`≤ 8 cp · Dual`), **`Stockfish 16.1`** (`≤ 12 cp · WDL`), **`Stockfish 15.1`** (`≤ 16 cp · Hybrid`).
  - **Neuronale Netze & Legenden:** **`Leela (Lc0)`** (`≤ 22 cp · MCTS`), **`AlphaZero`** (`≤ 26 cp`), **`Maia (Human-NN)`** (`≤ 45 cp`), **`Torch`** (`≤ 14 cp`), **`Komodo Dragon`** (`≤ 16 cp`), **`Obsidian`** (`≤ 14 cp`), **`Berserk`** (`≤ 18 cp`).
- **Echter 1-Klick GitHub Engine-Installer & 18-Engine-Katalog (`engine/engineCatalog.js`, `server.js`):**
  - `POST /api/engines/install` lädt offizielle GitHub-Releases sicher (HTTPS + Host-Allowlist, 180 MB Limit, Pfad-Traversal-Schutz) für **Stockfish 15.1–19**, **Leela/Lc0** (CPU/OpenBLAS bevorzugt), **Reckless**, **Obsidian**, **PlentyChess**, **Berserk**, **Caissa**, **Viridithas**, **Integral** und **Alexandria** direkt nach `engines/<id>/` (gitignored).
  - *Hinweis:* **Maia**, **Komodo Dragon**, **Torch** und **AlphaZero** sind sofort als **Stil-Profile** spielbar (mit Info-/Download-Links, ohne automatischen Release-Installer).
- **Rekursive Engine-Erkennung & Auto-Routing (`engine/utils.js`, `engine/uci.js`, `server.js`):**
  - Scannt den Projektordner und `engines/` rekursiv (Tiefe ≤ 3); `uci.js` startet Binaries mit eigenem Arbeitsverzeichnis (`cwd`), damit z. B. `engines/leela/` Gewichte/DLLs findet.
  - Sobald eine passende echte Binary für z. B. `sf19`, `sf18` oder `leela` installiert ist, routet der Server Anfragen automatisch zur **echten Binary** (`nativeEngineMatch: true`, `engineSource: 'native'`, `✓` im Verdict-Badge); ohne Binary läuft transparent das jeweilige **Stil-Profil** (`engineSource: 'profile'`).
- **Arena & UI-Updates:** Neue Gruppe **`Engine-Modelle & Legenden`** inkl. **`⬇ Echte Binaries`**-Button, nachgepflegter **`🎯 Nemesis`**-Button, Schnell-Duelle (**`🐟 SF19 vs 🦁 Leela`**, **`🌌 AZ vs 🔥 Torch`**), Turnier-Preset **`🐟 SF 15–19 & Leela`**, Command-Palette-Eintrag und `GET /api/health` Version **`10.0.0`**.

## Features in v9.0 (Nemesis, Multi-Engine & Live-Modes Edition)

- **Persönlicher Schwachstellen- & Eröffnungs-Scanner (`engine/weakness.js`, `public/js/weaknessUi.js`):**
  - Analysiert lokale Archiv-Partien und frisch geladene Chess.com/Lichess-Partien (inkl. **`🎯 Schwächen scannen`**-Button direkt im Online-Import).
  - Berechnet 6 gewichtete Schwachstellen-Dimensionen (*Königssicherheit*, *Gabeln & Springer*, *Fesselungen*, *Endspiel*, *Damen-Druck*, *Taktik-Chaos*), beste/schwächste ECO-Eröffnungen, Phasen-Fehler (`Eröffnung/Mittelspiel/Endspiel`) sowie Coaching-Tipps.
  - **1-Klick-Trainer-Export (`+ Als Trainer-Puzzles`):** Wandelt deine gespeicherten Patzer/Fehler aus dem Archiv direkt in persönliche Brillant-Trainer-Aufgaben um.
- **Neues KI-Modell #26 — `Nemesis` (`≤ 35 cp · Anti-Du`, `engine/recklessModels.js`, `engine/modes.js`, `engine/book.js`):**
  - Nutzt dein Schwachstellen-Profil (oder manuell gesetzte Slider), steuert im Eröffnungsbuch gezielt deine schwächsten ECO-Varianten an (`8×` Gewicht) und bevorzugt auf dem Brett genau die Taktik-, Angriffs- oder Endspiel-Motive, gegen die du am anfälligsten bist.
- **Engine-vs-Engine-Turniere & Engine-Manager (`engine/tournament.js`, `server.js`, `public/js/arena.js`):**
  - Echte Multi-Engine-Turniere über alle 5 Formate & parallele Bretter (jeder Teilnehmer speichert `enginePath` + `modelId`), inkl. Schnellauswahl **`🤖 Engine-vs-Engine`** ab 2 installierten Engines.
  - **Engine-Manager** unter `⚙ Parameter`: zeigt alle lokal erkannten Engines mit Aktiv-Status & Wechsel-Button, **`🔄 Neu scannen`** (`POST /api/engines/rescan`) und offizielle Download-Links für *Reckless*, *Stockfish* & *Berserk* (`GET /api/engines`).
- **Live-Schach-Modi & Varianten (`engine/handicap.js`, `public/app.js`, `public/js/trainer.js`):**
  - **Blindschach (`🙈 Blind` / Taste `B`):** Versteckt Figuren auf dem Brett und beim Ziehen; optional **`👁 Kurz zeigen`** (1,8 Sek.).
  - **Hand & Brain (`🧠 Hand & Brain`):** Engine ruft die zu ziehende Figurart auf und hebt passende Figuren hervor — du entscheidest das Zielfeld.
  - **Figuren-Vorgabe / Handicap:** *Ohne f-Bauer*, *Ohne Springer*, *Ohne Turm*, *Ohne 2 Springer*, *Ohne Dame* oder *Zufalls-Vorgabe* (mit automatischer Rochaderecht-Bereinigung).
  - **Daily Challenge (`📅 Tages-Rätsel`):** Deterministisches tägliches Brillant-Rätsel mit täglicher Lösungs-Serie (`localStorage` + Backup-Export).
- **API & Health:** Neue Endpoints `GET /api/engines` und `POST /api/engines/rescan`, `weaknessProfile`-Unterstützung in `/api/move`, `/api/analyze-stream` & `/api/book`, sowie `GET /api/health` Version **`9.0.0`**.

## Features in v8.0 (Grandmaster & New Models Edition)

- **5 brandneue KI-Modelle (`20 → 25`, `engine/recklessModels.js`, `engine/modes.js`, `engine/book.js`):**
  - **`Knightless` (`≤ 30 cp`):** Springer-Künstler — liebt Vorposten im Zentrum, Springer-Gabeln, geschlossene Strukturen & das Springerpaar.
  - **`Bishopless` (`≤ 25 cp`):** Läuferpaar-Meister — bewahrt das Läuferpaar, öffnet Diagonalen & baut Fianchetto-Batterien.
  - **`Speedless` (`≤ 25 cp`):** Blitz-Mattjäger — maximiert Tempo, Entwicklung, schnelle Rochade & forcierende Schachs.
  - **`Centerless` (`≤ 20 cp`):** Zentrums-Diktator — dominiert `d4/e4/d5/e5`, stabile Bauernketten & zentrale Harmonie.
  - **`Queenless` (`≤ 50 cp`):** Damen-Jäger — aktiviert die Dame früh, jagt die gegnerische Dame & dominiert im Zentrum.
- **Arena-Komfort (`public/js/arena.js`, `arenaPresets.js`):** Neue **Quick-Matchup-Chips** (*🐴 vs 💎*, *🚀 vs 🏰*, *☠️ vs 🎭*, *👸 vs 🎯*), neues Startpaket **`🏆 Klassiker & GM-Schlachten (v8.0)`** (6 Stellungen) sowie die Turnier-Presets **`✨ Neu v8.0`**, **`⭐ All-Stars (12)`** und **`Alle 25`**.
- **Mehr Theorie & Taktik (`openings.js`, `puzzles.js`):** +8 neue Eröffnungs-/Gambit-Linien (*Göring-Gambit*, *Blackmar-Diemer-Gambit*, *Evans abgelehnt*, *Sizilianisch Löwenthal*, *Max-Lange-Angriff*, *Holländisch Leningrad*, *Königsindisch Sämisch*, *Englisch Igel-System*) sowie 4 neue `chess.js`-verifizierte **Brillant-Puzzles (`16 → 20`)** inkl. *Légals Matt*.
- **Studio-Extras:** **`↗ Lichess`**-Button zum direkten Öffnen der aktuellen FEN in der Lichess-Analyse, dezentes **`v8.0`**-Versionsbadge in der Topbar und aktualisierte `GET /api/health`-Version (`8.0.0`).
- **v7.0.1 Bugfixes inklusive:** Benchmark unterbricht laufende `go infinite`-Streams & umgeht Cache (`preempt: true`, `noCache: true`), späte `!!`-Züge paralleler Turnier-Bretter bleiben erhalten (`finishedSlotGames`), korrekte Farbzuschreibung bei Schwarz am Zug (`liveEval.js`), `▶ Weiter` / `Partie auswerten` in der Arena, sauberer Command-Palette-Moduswechsel & Auto-Replay-Stopp bei jeder Navigation.

## Features in v7.0 (Ultimate Studio Edition)

- **Command Palette (`Strg+K` / `⌘K`, `public/js/commandPalette.js`):** Blitzschnelle Fuzzy-Suche über alle 25 eingebauten Modelle, eigene Custom-Modelle, Modi & Schnellaktionen per Tastatur (`↑/↓`, `Enter`, `Esc`).
- **Tastenkürzel-Hilfe (`?`, `#shortcuts-modal`):** Kompakte Übersicht aller Shortcuts inkl. `T` für den Turnier-Manager in der Arena.
- **6-Board-Turniere & Turbo-Tempo (`server.js`, `public/js/arena.js`):** Auf 8+-Kern-CPUs bis zu **6 Bretter / 12 Modelle gleichzeitig** (`Top 12`-Preset, `maxParallelBoards` in `/api/status`), inkl. **Turbo (`40 ms`)** & `120 ms` Zugpause und persistenter Arena-/Turnier-Einstellungen (`localStorage`).
- **Turnier-Analytics (`engine/tournament.js`, `public/js/pgnExport.js`):** **Podium (`🥇🥈🥉`)**, **Highlights** (Entscheidungsquote, `!!`-König, schnellster Sieg, längste Schlacht), interaktive **Kreuztabelle**, **klickbare abgeschlossene Paarungen** (öffnen direkt aus dem Archiv), **Turnier-PGN-Export** (`buildTournamentPgn`) und **`🔄 Erneut starten`**.
- **Archiv 2.0 (`public/js/archive.js`):** Neuer Tab **`🏆 Turniere`** für abgeschlossene Turniere, **`Ø Gen%`** & aufklappbare **Head-to-Head-Bilanz** in der Arena-Tabelle, sowie **JSON-Backup/Import** (`exportAllUserData` / `importAllUserData`) für Partien, Statistiken, Turniere, Custom-Modelle & Trainer-Fortschritt.
- **Auto-Replay & Engine-Benchmark:** Automatische Zugwiedergabe (`0.4s / 0.8s / 1.5s`) direkt in der Navigationsleiste; Live-Benchmark (`POST /api/benchmark`, 3 Stellungen auf Tiefe 12) im Parameter-Modal sowie `GET /api/health`.
- **Custom-Modelle & Trainer-Komfort:** 4 Starter-Vorlagen (*Berserker*, *Beton-Festung*, *Chaos-König*, *Opfer-Wahn*), **Bearbeiten (`✎`)** gespeicherter Custom-Modelle, Fortschritts-Speicherung gelöster Trainer-Aufgaben (`X/Y gelöst`, `✓`).
- **Einheitliches Anti-Remis-Tagging (`engine/modes.js`):** Alle 20 Modi + Custom erhalten sauber deduplizierte Kampf-Contempt-/Anti-Remis-Tags.

## Features in v6.4 (Parallele Multi-Board-Turniere)

- **Bis zu 4 Bretter / 8 Modelle gleichzeitig:** Im Turnier-Manager kann zwischen **1, 2, 3 oder 4 gleichzeitigen Brettern** gewählt werden (neues Preset **`Top 8 (4 Bretter)`**; *King of the Hill* läuft weiterhin sequenziell).
- **Echter paralleler Engine-Worker-Pool (`server.js`):** Eigene Lazy-Worker-Instanzen pro `workerSlot` (`0..3`), `maxParallelBoards: 4` in `/api/status`, automatische Bereinigung bei `/api/config` & `shutdown()`.
- **Sprungfreie 2×2-Live-Ansicht & Fokus-Umschaltung (`public/js/arena.js`):** Alle parallelen Mini-Bretter mit Live-Eval-Balken, `!!`-Badges und Overlay-Ergebnis-Pill laufen ruhig ohne Layout-Sprung. Ein Klick auf ein Brett (oder auf eine laufende Paarung in der Tabelle) öffnet das große Fokus-Brett mit Schnellwechsel-Leiste oben.
- **Disjunkte Turnier-Planung & `!!`-Spalte (`engine/tournament.js`):** `getNextPendingMatches()` vermeidet doppelte Gleichzeitigkeit derselben Modelle wo möglich und füllt freie Bretter bei Liga/Gauntlet auf; kein vorzeitiges Turnierende bei noch laufenden Brettern. Eigene begrenzte Hintergrund-Bewertungsqueue (`public/js/liveEval.js`) für parallele Bretter.

## Features in v6.3 (Schluss mit 100%-Remis in der Arena)

- **Kampf-Contempt (`contemptLevel = 0|1|2`):** Wählbar in der Arena (*Normal*, *⚔️ Kampf* als Standard, *🔥 Blutbad*). Vermeidet Damentausch, ruhige Figurenabtausche & tote Endspiele in der Remis-Zone und belohnt Spannung, Königsangriff, Opfer & Bauernhebel — auch für `Reckless Max` (MultiPV `6`).
- **PV-Wiederholungs-Filter (`engine/modes.js`):** Erkennt bei `contemptLevel ≥ 1` auch Wiederholungen bis zu 4 Halbzüge voraus in der Hauptvariante (`cand.pv`) und weicht mit dynamischer Kampf-Toleranz aus.
- **TCEC-Kampfstellungen & Blutbad-Startpakete (`public/js/arenaPresets.js`):** Neues Standard-Paket **`⚔️ TCEC Kampf`** (8 asymmetrische/scharfe Stellungen inkl. Muzio, Fried Liver, Traxler, Botwinnik, Drachen, Dame vs. 2 Türme, 3 Leichtfiguren vs. Dame, Qualitätsopfer) und **`🔥 Extrem-Opfer & Blutbad`** (6 maximale Chaos-Stellungen inkl. Halloween- & Cochrane-Gambit).
- **TCEC-Gewinnentscheidung (`TCEC-Sieg`):** Beendet Arena-Partien bei ≥ `+6.0` Vorteil (oder Matt) über 6 Halbzüge in Folge automatisch als entscheidenden Sieg.

## Features in v6.2 (Auto-Live-Bewertung & Abschluss-Übersicht)

- **Dedizierter Hintergrund-Worker (`POST /api/classify-move`):** Bewertet **jeden gespielten Zug** (Mensch, Engine & Arena) automatisch im Hintergrund über eine eigene leichte UCI-Engine-Instanz mit FEN-Cache (`bgEvalCache`), ohne die aktive Partie oder Streaming-Analyse zu blockieren. Buchzüge werden in `0 ms` erkannt.
- **Live-Queue (`public/js/liveEval.js`):** Setzt Badges (`!!`, `!`, `★`, `?!`, `?`, `✕`, `??`) in Echtzeit auf Zugliste, Brett und Eval-Graph (abschaltbar unter *⚙ Einstellungen → Auto-Live-Bewertung*).
- **Sofortige Abschluss-Übersicht (`#gameover-overlay`):** Zeigt am Partieende direkt Genauigkeit % sowie die komplette Kategorie-Tabelle mit hervorgehobenen **`!! Brillant`-Zügen** für Weiß und Schwarz.
- **Korrekte Brillant-Statistiken (`public/js/archive.js`):** Zählt `!!`-Züge getrennt und gemeinsam für **Eigene Partien**, **Arena-Partien** & **Archiv**, ergänzt die Spalte **`!!`** im Arena-Leaderboard und aktualisiert Einträge per Delta-Sync nach Abschluss der Hintergrund-Prüfung.

## Features in v6.1 (Dirtyless & Turnier-Manager)

- **Neues Modell `Dirtyless` (`dirty`, `dreckig`, `fies`, `toxic`, `swindle`, `rat`, `≤ 55 cp`):** Richtig dreckiges Straßen-Schach mit Giftködern, Scheinopfern, Fesselungen/Spießen, Abzugs- & Doppelschachs, Damen-Belästigung, Unterverwandlung, Flanken-Vorstößen, Live-Fallen-Probe (`trapProbe`) und **Swindle-Pool** bei Nachteil (`-90` bis `-400 cp`). Inkl. 4 Gift-Eröffnungen im Buch (*Stafford-Gambit*, *Traxler-Gegenangriff*, *Albin-Gegengambit*, *Elefanten-Gambit*).
- **Turnier-Engine & Manager (`engine/tournament.js`, `#tournament-modal`):** 5 vollwertige Turnier-Modi direkt in der Arena mit freier Teilnehmer-Auswahl (alle 20 eingebauten + eigene Custom-Modelle), Live-Tabelle und Paarungsübersicht:
  1. **🇨🇭 Schweizer System:** Gleiche Punktzahl gegeneinander, keine Rückmatches (Backtracking-Paarung), Farbausgleich, Freilos bei ungerader Anzahl sowie **Buchholz**- & **Sonneborn-Berger**-Feinwertung.
  2. **🔄 Jeder gegen Jeden (Liga):** Berger-Kreisverfahren, optional mit Hin- und Rückrunde.
  3. **🥊 K.O.-System:** Ausscheidungsbaum mit Freilosen, Tiebreak-Rematches bei Remis (Farbtausch) und Armageddon-Entscheidung für Schwarz.
  4. **👑 King of the Hill:** Der König bleibt bei Sieg oder Remis auf dem Thron — mit Live-Thronserie & Rekordserie.
  5. **🎯 Gauntlet (1 vs. Alle):** Ein gewähltes Fokus-Modell tritt gegen alle anderen Teilnehmer an.

## Features in v6.0 (Komplett-Ausbau)

- **Arena 2.0 (`public/js/arena.js`, `arenaPresets.js`):** Mehrpartien-Serien (`1/2/4/6/10` mit Farbtausch), **`🏆 Mini-Turnier`** (6-Partien Round-Robin), wählbare Startpakete (*Scharfe Gambits*, *Unbalanciert*, *Endspiele*, *Chess960*), **Anti-Remis (`avoidRepetition`)**, optionales **Engine-vs-Engine** (bei 2+ lokalen Engines) und gespeichertes **Elo-Leaderboard**.
- **Partien-Archiv & Persönliche Statistiken (`public/js/archive.js`):** Automatisches Speichern beendeter Partien (Spielen & Arena) mit Filter, Laden, Auswerten, Löschen sowie Bilanz & `!!`-Statistiken.
- **Custom-Modell-Builder (`evaluateCustomCandidate`):** Eigene Modelle mit Name, Farbe, Verlustgrenze und 7 Gewichtungs-Reglern erstellen, speichern und direkt in Spiel, Analyse & Arena verwenden.
- **Chess960 (`engine/chess960.js`):** Vollständiger Scharnagl-Generator (`0–959`) via **`🎲 960`**-Button und als Arena-Startpaket.
- **Trainer & Review-Integration (`puzzles.js`, `pgnExport.js`):** 6 neue **Endspiel-Drills** (gegen `Reckless Max` ausspielbar), 6 **Eröffnungs-Drills**, **`+ Als Puzzle`** direkt aus dem Game Review sowie kommentierter PGN-Export/Download (`[%eval ...]`, `!!`, `!`, `?!`, `?`, `??`).
- **Brett-Feinschliff (`public/pieces.js`, `board.js`):** **Spielende-Overlay** direkt auf dem Brett, **3 Figuren-Stile** (*Neo*, *Klassik*, *Minimal*), **Auto-Dame** und **Multi-Premove** (bis 4 Züge).
- **Projektseite (`docs/index.html`):** Fertige statische GitHub-Pages-Seite (ideal für `brilliantchess.me`).

## Features in v5.1 (19 Modelle inkl. Anti- & Fun-Modelle)

- **3 neue Reckless-Spezialmodelle:**
  - **Checkless** (`check`, `checks`, `forcing`, `≤ 60 cp`): maximiert Schachgebote, Doppelschachs, Schach-Serien & forcierende Züge.
  - **Pawnless** (`pawn`, `storm`, `push`, `≤ 35 cp`): treibt Bauernstürme, Freibauern & Verwandlungen voran.
  - **Tradeless** (`notrade`, `keep`, `complex`, `≤ 30 cp`): vermeidet Damen-/Figurenabtausch und hält maximale Brettspannung.
- **3 neue Fun- & Anti-Modelle** (eigene Gruppe *Fun & Anti-Modelle*, ohne Eröffnungsbuch für `loseless`/`kingless`/`randomless`):
  - **Loseless** (`lose`, `worst`, `worstfish`, `blunder`, `throw`): Anti-Chess / Worstfish — sucht aktiv den objektiv schlechtesten legalen Zug (bevorzugt `-M1` und massive Patzer; kompakte MultiPV-Ansicht zeigt Top 4, gewählten Zug & Flop 4).
  - **Kingless** (`king`, `bongcloud`, `kingwalk`): schickt den eigenen König mutig vor ins Zentrum.
  - **Randomless** (`random`, `rng`, `wild`, `dice`): spielt gewichtete Zufallszüge aus soliden Kandidaten (`≤ 120 cp`, nie aus Cache).

## Features in v5.0 (Komplett-Upgrade)

- **Modell-Arena (`⚔️ Arena`, [`public/js/arena.js`](public/js/arena.js)):** Lass beliebige der 19 Modelle live gegeneinander antreten (inkl. Farben-Tausch, Tiefe, Zugpause, Buch-Toggle & 1-Klick-`Partie auswerten`).
- **Echte Fallen-Dichte (`Trickieless`):** Stufe 3b in `engine/uci.js` prüft die besten Kandidaten mit einer kurzen Gegner-Probe auf `Only-Move-Zwang` & `losingReplies` (+ statische Antwort-Druck-Heuristik).
- **Proaktive Remis-Kontrolle (`Drawless`):** Erkennt 2-fache & 3-fache Zugwiederholungen sowie tote Remis-Endspiele (ungleichfarbige Läufer / wenig Material) in [`engine/recklessModels.js`](engine/recklessModels.js).
- **Paralleles Game Review (`POST /api/review`):** Tempo-Profile (`Schnell · T12`, `Standard · T16`, `Tief · T20`) und paralleler Multi-Worker-Pool (`workers: 1..4`) mit sequentiellem NDJSON-Streaming.
- **1080p-Layout & Settings-Modal:** Engine-Parameter in `#settings-modal` ausgelagert (`⚙ Parameter` / `⚙ Anpassen`), sodass die Seitenleiste auf Full-HD komplett ohne Scrollen sichtbar ist.
- **Kompakte Pfeile, Premove & WDL-Schätzer:** Saubere Pfeile ohne überlagernde Zug-Labels (umschaltbar), Premove per Klick/Drag während der Engine-Bedenkzeit und geschätzte `~W`/`~R`/`~S`-Leiste ohne natives `UCI_ShowWDL`.
- **Eröffnungs-Explorer (`GET /api/book`):** Zeigt gewichtete Buchzüge mit Prozentanteil & `⚡`-Markierung direkt unter dem Brett.
- **Modularisierung & Tools:** Neue Module `engine/recklessModels.js`, `public/js/arena.js`, `public/js/shortcuts.js`, Windows-Launcher `start.bat` / `update.bat` und `scripts/benchmark.mjs` (`npm run bench`).

## Features in v4.0 (Full-Stack Upgrade)

- **Engine-Präzision (`engine/modes.js`):** Fehlerfreie Königsgabel-Erkennung direkt über `chess.attackers()` auch während Schachgebot (`Royal Fork!`), sowie automatischer Sofort-Remis-/Patt-/Wiederholungs-Bonus im `drawless`-Modus.
- **Coach-Upgrade (`engine/review.js`):** Korrekte deutsche Grammatik („eine Ungenauigkeit“) und direkte Erklärung verpasster freier Figuren-/Qualitätsgewinne (`Rxa8`, ungedeckte Figuren).
- **HTTP-Server (`server.js`):** `ETag`/`304`-Caching, `HEAD`-Support, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, sicheres URL-Parsing (`400` bei fehlerhafter URL) und 15s-SSE-Keepalive-Heartbeat.
- **UI & Ergonomie (`public/`):** Modus-Begründungs-Chips (`#verdict-reasons`), Hervorhebung gewählter Nicht-`#1`-Linien in der MultiPV-Liste inkl. `Enter`/`Leertaste`-Bedienung, klickbare Zähler in der 10-Kategorien-Review-Tabelle, `Escape`-Schließen & Modifier-Shortcut-Schutz (`Ctrl`/`Alt`/`Meta`), sowie vollständiges NDJSON-Tail-Flushing beim Game Review.

## Features in v3.9 (Reckless-Modelle)

Im Modus-Picker stehen neben den klassischen Stilen nun **6 Reckless-Modelle** in einer eigenen Gruppe bereit (insgesamt **13 Modi**), jeweils mit eigener Bewertungs-Heuristik, Eröffnungsbuch-Gewichtung und Server-MultiPV-Steuerung:

| Modell | Aliase | Limit | Spielstil |
| :--- | :--- | :--- | :--- |
| **Reckless Max** (`pure`) | `reckless`, `max`, `raw` | `0 cp · 100% Raw` | 100% reine Engine-Stärke (`MultiPV 1`, kein Opfer-Overhead, volle Hardware). |
| **Trickieless** (`trickieless`) | `tricky`, `trickyless` | `≤ 28 cp` | Giftige, hinterhältige Taktik-Züge, Doppelangriffe/Gabeln, stille Fallen & Springer-Vorstöße. |
| **Drawless** (`drawless`) | `equal`, `equalless`, `balance` | `Ziel 0.00` | Gleichgewichts-Meister: hält die Bewertung aktiv nahe `0.00` (Equal), vereinfacht & vermeidet Patzer. |
| **Endgameless** (`endgameless`) | `grind`, `endgame`, `karpov` | `≤ 15 cp` | Endspiel-Techniker: forciert Damentausch, Freibauern, Vereinfachung & Königszentralisierung. |
| **Gambitless** (`gambitless`) | `gambit`, `sacless`, `romantic` | `≤ 35 cp` | Romantischer Initiative-Gambler: sucht aktive Bauern-/Figurenopfer, Bauernhebel & Tempo-Druck. |
| **Fortressless** (`fortressless`) | `fortress`, `solid`, `petrosian`, `iron` | `≤ 12 cp` | Unbezwingbare Festung & Prophylaxe: Rochade, maximale Königssicherheit & solide Struktur. |

## Features in v3.8 (Chess.com-Style Game Review & Coach)

- **10 vollständige Zugkategorien (`engine/review.js`):** `Brillant (!!)`, `Großartig (!)`, `Bester Zug (★)`, `Exzellent (✓)`, `Gut (○)`, `Buchzug (📖)`, `Ungenauigkeit (?!)`, `Fehler (?)`, `Verpasste Chance (✕)` und `Patzer (??)` — WDL-primär mit CP-Fallback.
- **Bericht-Dashboard (`Bericht / Review` & `Analyse` Sub-Tabs):**
  - Genauigkeitskarten mit **geschätztem Game Rating (`~400–3000`)** für Weiß und Schwarz.
  - **Phasen-Bewertung** für *Eröffnung*, *Mittelspiel* und *Endspiel* mit Symbol & Prozentwert.
  - **Zweispaltige 10-Kategorien-Tabelle** mit runden farbigen Badges sowie automatisch erkannten **Schlüsselmomenten**.
- **Interaktiver Coach & 3 Aktionen:**
  - Deutsche **Coach-Sprechblase** erklärt jeden Zug verständlich (hängende Figur, verpasstes/erlaubtes Matt, Only-Move, Opfermotiv, besserer Zug).
  - **`Züge zeigen`**: spielt die beste Variante bzw. Widerlegung Schritt für Schritt direkt auf dem Brett ab, ohne die Hauptpartie zu verändern.
  - **`Erneut versuchen`**: blendet Lösungen aus und lässt dich Fehler/Patzer selbst auf dem Brett korrigieren (mit Tipp & Auflösung).
  - **`Weiter →` / `Schlüsselmomente durchgehen`**: führt flüssig durch die Partie.
- **Brett-Badges & Hover-Graph:** Runde Badges auf Zielfeld und Zugliste, gestrichelter grüner *Bester Zug*-Pfeil bei `?!`/`?`/`✕`/`??` und interaktiver Hover-Tooltip auf dem Bewertungsgraphen.

## Features in v3.7 (Reckless Max — Pure Engine-Power)

- **Dedizierter `⚡ Reckless Max`-Tab (Taste `R`) & `pure`-Modus (Aliase `reckless`, `max`, `raw`):**
  - **100% reine Engine-Stärke:** Schaltet `MultiPV 1` (optional `2–3 PV`), umgeht Opfer-Radar, 2-Zug-Lookahead, Setup-Heuristiken, `deepVerify`, `smartStop`, Forced-Mate-Early-Stop, `fastForcedMove` und das Eröffnungsbuch — null Overhead, 0 cp Abweichung.
  - **Volle Hardware-Auslastung (`getMaxHardware()`):** 1-Klick-Button **`⚡ Max Hardware`** weist alle logischen CPU-Kerne (bis 128 Threads) und bis zu 45 % RAM als Hash (bis 8192 MB, manuell bis 16384 MB) zu; bei mehreren lokalen Engines bietet `#btn-switch-reckless` den direkten 1-Klick-Wechsel zur Reckless-Binary.
  - **Live-Telemetrie-Dashboard & Heartbeat:** Zeigt Tiefe/SelDepth, Knoten, NPS, Hash-Füllung (inkl. Fortschrittsbalken), Suchzeit und Syzygy-TB-Treffer; `engine/uci.js` sendet alle 180 ms Telemetrie-Updates auch bei langen Tiefenschritten.
  - **Hash-Reset (`POST /api/clear-hash`):** Leert Transposition Table (`Clear Hash` bzw. `ucinewgame`) und Analyse-Cache mit einem Klick.
  - **Zero-Overhead-Formatter (`buildPureEngineResult()`):** Berechnet bis zu 24 Halbzüge SAN-Hauptvariante mit minimalem JS-Overhead; im `pure`-Tab direkt hoverbar für Brett-Vorschau und klickbar zum Ausführen.

## Features in v3.6 (Near-Perfect Modi mit eigenem Stil)

- **7 direkt wählbare Modi (`#mode-picker-panel` in *Spielen* und *Analyse-Labor*, gespeichert in `localStorage`):**
  - **Brillant (`brilliant`, Alias `tal`):** `≤ 25 cp` / `≤ 2.0%` WDL — maximiert echte `!!`-Opfer und Brillant-Aufbauzüge.
  - **Crazy / Chaos (`crazy`, Alias `chaos`):** `≤ 25 cp` / `≤ 2.5%` WDL — maximiert Spannung, Komplikationen, Damen auf dem Brett, entgegengesetzte Flügel und scharfe Angriffe.
  - **Aggressiv (`aggressive`):** `≤ 18 cp` / `≤ 1.8%` WDL — maximiert Königsangriff, Batterien, offene Linien und Bauernstürme mit Schutz der eigenen Königssicherheit.
  - **10-Zug-Architekt (`architect`):** `≤ 10 cp` / `≤ 1.0%` WDL — Null-Verlust-Langzeitplaner (10–12 Vollzüge) auf kommende Opfer.
  - **Taktik-Falle (`trap`):** `≤ 40 cp` / `≤ 4.5%` WDL — forzierende Schachs, taktische Motive und Opfer.
  - **Präzise / GM (`gm` / `precise`):** `≤ 10 cp` (`gm`) bzw. `0 cp` (`precise`) — objektiv stärkster Zug; Brillanz-Ausnahme nur innerhalb von `25 cp` (`gm`) bzw. `10 cp` (`precise`).
  - **Mensch (`human`):** optionaler Elo-begrenzter Trainingsmodus (800–2600 Elo); in Live-Analyse-Streams wird `style` automatisch entfernt, damit Hinweise nie absichtlich schwächer werden.
- **Einheitliche Sicherheitsgarantien (`engine/modes.js`):** Keine Blunder, keine langsameren Matts, strikter Only-Move-Schutz und `deepVerify` auf jeder Abweichung vom objektiv besten Zug `#1`.
- **Stilprofilierte Eröffnungsbuch-Auswahl (`engine/book.js`):** `pickBookMove()` gewichtet Eröffnungszüge passend zum gewählten Modus (`crazy`, `aggressive`, `architect`, `brilliant`/`trap`, `gm`/`precise`).
- **Sichtbarer Modus-Indikator & API:** Aktiver Modus-Chip (`#verdict-mode`) im Ergebnis-Panel, getrennte Analyse-Cache-Schlüssel pro Modus (`|st:<style>`) und `playModes`-Metadaten in `GET /api/status`.

## Features in v3.5 (Mehr Züge, Opfer-Radar & mehr Brilliants)

- **Opfer-Radar (`#setting-sacrifice-probe`, `searchmoves`):**
  - Scannt taktische Opfer- und Gegenopfer-Züge auch **außerhalb der Top-MultiPV** gezielt über `findTacticalSacrificeMoves()` + `go depth ... searchmoves ...` nach und hebt gefundene Linien mit dem `Radar`-Badge hervor.
- **2-Zug-Lookahead für versteckte Brillant-Aufbauzüge:**
  - Prüft aussichtsreiche Top-Züge aktiv einen Vollzug tiefer auf kommende echte `!!`-Opfer oder geplante Opfer (bis zu 6 Züge im normalen *Brillant-Aufbau* und bis zu 12 Züge im *10-Zug-Plan*).
- **Präzisere Opfer-Erkennung (mehr echte `!!`):**
  - **Gewinn- & Rettungsopfer:** Erkennt jetzt auch Gewinn-Opfer (`> +4.50`), sofern keine ruhige Alternative bereits ähnlich klar gewinnt, sowie Only-Move-Rettungsopfer bis `-95 cp`.
  - **Spite-Sacrifice- & Matt-Fix:** Verzweiflungs-Zwischenopfer des Gegners (z. B. `1. Qxh7+!! Kxh7 2. Rh3+ Qh4 3. Rxh4+`) sowie verzögerte PV-Annahmen auf Halbzug 4 verfälschen den 5-Halbzug-Filter nicht mehr.
- **Breitere Suche & schärferes Repertoire:**
  - Neue Defaults: `MultiPV 6` (`8` im *Brillant-Architekt*-Modus bzw. *Brillant-Jagd*-Preset), Toleranz `35 cp` (`45 cp` im *Taktik-Falle*-Stil), Slider bis **Tiefe 32 / MultiPV 16** (API bis 35/20), Live-Zähler für geprüfte Züge (`N Züge`) und **10 neue scharfe Eröffnungslinien** in `openings.js`.
  - Neue Aufbau-Heuristiken für **Angriffsbatterien**, **Springer-Vorposten am König** und **Turm-Angriffslinien/Turmschwenks**.

## Features in v3.4 (10-Zug-Brillant-Planer, Null-Verlust)

- **10-Zug-Plan (`#btn-architect`, Taste `L`, Spielstil *Brillant-Architekt*):**
  - Scannt bis zu **10–12 Vollzüge** in die PV nach kommenden echten Opfern und bewertet langfristige Angriffsstrukturen (Damen behalten, Königsangriff, offene Linien, entgegengesetzte Rochaden, Figurenspannung).
  - **Null-Verlust-Garantie:** Weicht vom objektiv stärksten Zug `#1` nur ab bei `<= 10 cp` Bewertungsdifferenz, `<= 1.0%` WDL-Verlust und sicherem eigenen König (`kingSafe`).
  - **Interaktive Roadmap & Vorschau:** Zeigt Verlust-Chip (`±0.00 Verlust`), Horizont, Ziel-Pills und Zugfolge inkl. hervorgehobenem `!!`-Opfer; beim Drüberfahren zeichnet das Brett bis zu 6 Züge plus einen gestrichelten Ziel-Pfeil auf das spätere Opfer.
  - **Solides scharfes Eröffnungsbuch:** Bevorzugt im *Brillant-Architekt*-Stil druckvolle, aber korrekte Eröffnungen (z. B. Sizilianisch Drachen/Najdorf, Marshall, Evans, Grünfeld) gegenüber zweifelhaften Gambits.
- **Speed-Upgrade aus v3.3 (3×–8× schneller, kein Effizienzverlust):**
  - **Server- & Client-Analyse-Cache (`⚡ Cache`):** LRU-Cache (200 Positionen) in `engine/uci.js` für sofortige Ergebnisse beim Zurückspringen im Zugverlauf; wird bei `configure()`/`switchEngine()` automatisch geleert.
  - **Fast-SEE & Opfer-Memoisierung (`engine/sacrifice.js`):** `chess.attackers()` Fast-Path überspringt unangegriffene Figuren, und eine 512-Einträge-LRU-Memoisierung eliminiert redundante Opfer-Berechnungen über Tiefen 4–20.
  - **Smart-Stop, Early-Stop & `fastForcedMove` (`engine/uci.js`, `server.js`):** Sofortiger Zug bei nur 1 legalem Zug (`depth <= 8`), früher Abbruch bei erzwungenem Matt (≤ 5) oder stabiler Top-Linie (`smartStop`), schlankeres `deepVerify` (+2/+3 auf warmer TT), 30-ms-Progress-Throttling und opportunistisches Background-`prefetchPosition`.
  - **Schnelleres Game Review & flüssige UI (`server.js`, `public/js/engineClient.js`, `public/app.js`):** Server-Game-Review nutzt standardmäßig `multiPV: 2` (UI: `multiPV: 3`) ohne Setup-Heuristiken (`skipSetup` / `skipSetupVerify`), SSE-Progress-Events werden per `requestAnimationFrame` gebündelt (`renderProgress()`), und `getRecommendedHardware()` nutzt `CPU - 1` Threads (ab 4 Kernen).
- **Chess.com & Lichess 1-Klick-Import** (`engine/gameImport.js`, `public/js/onlineImport.js`):
  - Im **Analyse-Labor** auf **Chess.com / Lichess** klicken, Benutzernamen eingeben und **Partien laden** drücken.
  - Jede Standard-Partie lässt sich direkt mit **Laden** öffnen oder mit **Auswerten** automatisch auf deine Farbe ausrichten und per Game Review analysieren (inkl. Buchzug-Erkennung).
- **Modulare Engine-Architektur (`engine/`):**
  - `engine/utils.js` — Hardware-Empfehlung (`getRecommendedHardware`), strenge Engine-Erkennung (`discoverLocalEngines`), UCI-Parser inkl. `wdl` und Live-Telemetrie, `buildPositionCommand` (`position startpos/fen ... moves ...`).
  - `engine/sacrifice.js` — Rekursives SEE, PV-verifizierte Opferprüfung mit 3- und 5-Halbzug-Scheinopfer-Filter sowie differenzierte Taktik-Motive (*Ersticktes Matt*, *Matt-Opfer*, *Griechisches Opfer*, *Gabel-Opfer*, *Räumungsopfer*, *Fesselungsopfer*, *Linienöffnungsopfer*, *Qualitätsopfer*, *Damenopfer*, *Gegenopfer*, *Abgelehntes Opfer*).
  - `engine/setup.js` — 10-Zug-PV-Scanner (`findPlannedSacrificeInPv`), Langzeit-Planer (`evaluateLongHorizonPlan`), Null-Verlust `architectMode` und klassischer `Brillant-Aufbau`.
  - `engine/review.js` — Buchzug-Erkennung (`📖`), WDL-Genauigkeit, exakter `reason`-Text pro Opfer und natives `UCI_LimitStrength`/`UCI_Elo` für den *Mensch*-Modus.
  - `engine/uci.js` — Persistente UCI-Session mit `UCI_ShowWDL`, `SyzygyPath`, `go infinite`, graceful Timeout (Hash bleibt erhalten), Preemption für `newGame`/`configure`, LRU-Cache, Smart-/Early-Stop und depth-geschütztem 2-Stufen-`deepVerify` (`verifiedDepth` = echte erreichte Tiefe).
  - `engine/book.js` & `engine/polyglot.js` — Scharfes eingebautes Eröffnungsbuch (`openings.js`) + optionales lokales `book.json` (`BOOK_PATH`).
  - `engine/gameImport.js` — Zero-Dependency-Client für die öffentlichen APIs von Chess.com und Lichess.
- **Persistente Hardware- & Engine-Konfiguration:**
  - `Threads`, `Hash`, `SyzygyPath` und ausgewählte lokale Engine werden in `.engine-config.json` gespeichert und beim Neustart wiederhergestellt.
- **Modulare Web-UI (`public/js/`):**
  - `state.js`, `clock.js`, `board.js`, `panels.js`, `editor.js`, `trainer.js`, `engineClient.js`, `onlineImport.js`, koordiniert über `public/app.js`.
  - WDL-Balken, `Unendlich (∞)`-Preset mit Pause/Weiter (`P`), FEN-Analyse-Cache (`⚡ Cache`), Schachuhr (`3+2`, `5+0`, `10+0`, `15+10`), Inline-Brett-Editor, Varianten/Nebenlinien statt Verwerfen, PGN-Import inkl. `[FEN "..."]`, Buchzug-Symbole im Game Review, Syzygy-Pfad-Eingabe, Auto-Save der laufenden Partie sowie Move-Lock & alternative Mattlösungen im Brillant-Trainer.

## Tests

```bash
npm test
```

## Umgebungsvariablen (optional)

| Variable | Standard | Beschreibung |
| --- | --- | --- |
| `ENGINE_PATH` | Auto (`reckless.exe` / `stockfish.exe`) | Pfad zur UCI-Engine |
| `ENGINE_ARGS` | `[]` | Zusätzliche Argumente (JSON-Array oder Leerzeichen-getrennt) |
| `ENGINE_DEPTH` | `20` | Standard-Suchtiefe |
| `ENGINE_MULTIPV` | `4` | Standard-MultiPV |
| `ENGINE_THREADS` | Auto (`CPU - 1` ab 4 Kernen) | CPU-Threads |
| `ENGINE_HASH` | Auto (`128/256/512` MB) | Transposition-Table-Größe |
| `SYZYGY_PATH` | leer | Pfad zu Syzygy-Endspieldatenbanken |
| `BOOK_PATH` | `book.json` | Optionales lokales Eröffnungsbuch (JSON) |
| `PORT` | `3000` | HTTP-Port |

## Tastenkürzel

- `←` / `→` / `Pos1` / `Ende` — Zeitreise im Zugverlauf
- `F` — Brett drehen
- `A` — Zugpfeile ein-/ausblenden
- `E` — Engine-Autoplay umschalten
- `X` — Gegner-Drohung ein-/ausblenden
- `L` — 10-Zug-Brillant-Planer (Null-Verlust) umschalten
- `M` — Ton umschalten
- `P` — Live-Analyse pausieren/fortsetzen
- `Leertaste` — Engine 1 Zug ziehen lassen
