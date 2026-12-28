# Brilliant Chess v3.4

Lokales Schachstudio und Analyse-Labor auf Basis einer persistenten UCI-Engine (**Reckless 0.10.0** oder kompatible UCI-Engines wie **Stockfish**), kombiniert mit **10-Zug-Brillant-Planer (Null-Verlust)**, **Chess.com / Lichess 1-Klick-Import**, Echtzeit-SSE-Streaming, WDL-Anzeige, Unendlich-Analyse, Brett-Editor, Varianten, Schachuhr, Game Review und Brillant-Trainer.

## Installation & Updates über GitHub

```bash
git clone https://github.com/EdingInhaler/brilliant-chess.git
cd brilliant-chess
npm install
```

Lege deine lokale Engine-Binary (z. B. `reckless.exe` oder `stockfish.exe`) direkt in den Projektordner und starte:

```bash
npm start
```

Künftige Updates auf deinem PC:

```bash
git pull
npm start
```

Danach `http://127.0.0.1:3000` öffnen und einmal **`Strg+F5`** drücken.

## Features in v3.4 (10-Zug-Brillant-Planer, Null-Verlust)

- **10-Zug-Plan (`#btn-architect`, Taste `L`, Spielstil *Brillant-Architekt*):**
  - Scannt bis zu **10 Vollzüge (20 Halbzüge)** in die PV nach kommenden echten Opfern und bewertet langfristige Angriffsstrukturen (Damen behalten, Königsangriff, offene Linien, entgegengesetzte Rochaden, Figurenspannung).
  - **Null-Verlust-Garantie:** Weicht vom objektiv stärksten Zug `#1` nur ab bei `<= 10 cp` Bewertungsdifferenz, `<= 1.0%` WDL-Verlust und sicherem eigenen König (`kingSafe`).
  - **Interaktive Roadmap & Vorschau:** Zeigt Verlust-Chip (`±0.00 Verlust`), Horizont, Ziel-Pills und Zugfolge inkl. hervorgehobenem `!!`-Opfer; beim Drüberfahren zeichnet das Brett bis zu 6 Züge plus einen gestrichelten Ziel-Pfeil auf das spätere Opfer.
  - **Solides scharfes Eröffnungsbuch:** Bevorzugt im *Brillant-Architekt*-Stil druckvolle, aber korrekte Eröffnungen (z. B. Sizilianisch Drachen/Najdorf, Marshall, Evans, Grünfeld) gegenüber zweifelhaften Gambits.
- **Speed-Upgrade aus v3.3 (3×–8× schneller, kein Effizienzverlust):**
  - **Server- & Client-Analyse-Cache (`⚡ Cache`):** LRU-Cache (200 Positionen) in `engine/uci.js` für sofortige Ergebnisse beim Zurückspringen im Zugverlauf; wird bei `configure()`/`switchEngine()` automatisch geleert.
  - **Fast-SEE & Opfer-Memoisierung (`engine/sacrifice.js`):** `chess.attackers()` Fast-Path überspringt unangegriffene Figuren, und eine 512-Einträge-LRU-Memoisierung eliminiert redundante Opfer-Berechnungen über Tiefen 4–20.
  - **Smart-Stop, Early-Stop & `fastForcedMove` (`engine/uci.js`, `server.js`):** Sofortiger Zug bei nur 1 legalem Zug (`depth <= 8`), früher Abbruch bei erzwungenem Matt (≤ 5) oder stabiler Top-Linie (`smartStop`), schlankeres `deepVerify` (+2 auf warmer TT), 30-ms-Progress-Throttling und opportunistisches Background-`prefetchPosition`.
  - **Schnelleres Game Review & flüssige UI (`server.js`, `public/js/engineClient.js`, `public/app.js`):** Game Review nutzt `multiPV: 2` ohne Setup-Heuristiken (`skipSetup` / `skipSetupVerify`), SSE-Progress-Events werden per `requestAnimationFrame` gebündelt (`renderProgress()`), und `getRecommendedHardware()` nutzt `CPU - 1` Threads (ab 4 Kernen).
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
