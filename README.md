# Brilliant Chess v3.2

Lokales Schachstudio und Analyse-Labor auf Basis einer persistenten UCI-Engine (**Reckless 0.10.0** oder kompatible UCI-Engines wie **Stockfish**), kombiniert mit **Chess.com / Lichess 1-Klick-Import**, Echtzeit-SSE-Streaming, WDL-Anzeige, Unendlich-Analyse, Brett-Editor, Varianten, Schachuhr, Game Review und Brillant-Trainer.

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

## Features in v3.2

- **Chess.com & Lichess 1-Klick-Import** (`engine/gameImport.js`, `public/js/onlineImport.js`):
  - Im **Analyse-Labor** auf **Chess.com / Lichess** klicken, Benutzernamen eingeben und **Partien laden** drücken.
  - Jede Standard-Partie lässt sich direkt mit **Laden** öffnen oder mit **Auswerten** automatisch auf deine Farbe ausrichten und per Game Review analysieren (inkl. Buchzug-Erkennung).
- **Modulare Engine-Architektur (`engine/`):**
  - `engine/utils.js` — Hardware-Empfehlung (`getRecommendedHardware`), strenge Engine-Erkennung (`discoverLocalEngines`), UCI-Parser inkl. `wdl` und Live-Telemetrie, `buildPositionCommand` (`position startpos/fen ... moves ...`).
  - `engine/sacrifice.js` — Rekursives SEE, PV-verifizierte Opferprüfung mit 3- und 5-Halbzug-Scheinopfer-Filter sowie differenzierte Taktik-Motive (*Ersticktes Matt*, *Matt-Opfer*, *Griechisches Opfer*, *Gabel-Opfer*, *Räumungsopfer*, *Fesselungsopfer*, *Linienöffnungsopfer*, *Qualitätsopfer*, *Damenopfer*, *Gegenopfer*, *Abgelehntes Opfer*).
  - `engine/setup.js` — Null-Elo-Verlust `Brillant-Aufbau`, WDL-Normalisierung auf weiße Sicht (`wdlWhite`) und WDL-basierte Gewinnchancen-Filterung.
  - `engine/review.js` — Buchzug-Erkennung (`📖`), WDL-Genauigkeit, exakter `reason`-Text pro Opfer und natives `UCI_LimitStrength`/`UCI_Elo` für den *Mensch*-Modus.
  - `engine/uci.js` — Persistente UCI-Session mit `UCI_ShowWDL`, `SyzygyPath`, `go infinite`, graceful Timeout (Hash bleibt erhalten), Preemption für `newGame`/`configure` und depth-geschütztem 2-Stufen-`deepVerify` (`verifiedDepth` = echte erreichte Tiefe).
  - `engine/book.js` & `engine/polyglot.js` — Scharfes eingebautes Eröffnungsbuch (`openings.js`) + optionales lokales `book.json` (`BOOK_PATH`).
  - `engine/gameImport.js` — Zero-Dependency-Client für die öffentlichen APIs von Chess.com und Lichess.
- **Persistente Hardware- & Engine-Konfiguration:**
  - `Threads`, `Hash`, `SyzygyPath` und ausgewählte lokale Engine werden in `.engine-config.json` gespeichert und beim Neustart wiederhergestellt.
- **Modulare Web-UI (`public/js/`):**
  - `state.js`, `clock.js`, `board.js`, `panels.js`, `editor.js`, `trainer.js`, `engineClient.js`, `onlineImport.js`, koordiniert über `public/app.js`.
  - WDL-Balken, `Unendlich (∞)`-Preset mit Pause/Weiter (`P`), FEN-Analyse-Cache, Schachuhr (`3+2`, `5+0`, `10+0`, `15+10`), Inline-Brett-Editor, Varianten/Nebenlinien statt Verwerfen, PGN-Import inkl. `[FEN "..."]`, Buchzug-Symbole im Game Review, Syzygy-Pfad-Eingabe, Auto-Save der laufenden Partie sowie Move-Lock & alternative Mattlösungen im Brillant-Trainer.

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
| `ENGINE_THREADS` | Auto (`CPU - 2`) | CPU-Threads |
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
- `M` — Ton umschalten
- `P` — Live-Analyse pausieren/fortsetzen
- `Leertaste` — Engine 1 Zug ziehen lassen
