import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import os from 'os';
import { Chess } from 'chess.js';
import {
  BrilliantEngine,
  buildPositionCommand,
  classifyMove,
  computeAccuracy,
  cpToWinProb,
  detectTacticMotif,
  discoverLocalEngines,
  evaluateLongHorizonPlan,
  evaluateSacrifice,
  fetchOnlineGames,
  findPlannedSacrificeInPv,
  getBrilliantOrBestMove,
  getRecommendedHardware,
  isSacrifice,
  parseInfoLine,
  parseInfoTelemetry,
  pickBookMove,
  pickMoveForStyle,
  resolveEnginePath,
  selectBrilliantOrBest,
  wdlToWhiteWinProb
} from './brilliantEngine.js';
import { detectOpening, isBookPosition } from './openings.js';
import { BRILLIANT_PUZZLES } from './puzzles.js';
import { createAppServer } from './server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOCK_UCI = path.join(__dirname, 'test', 'mock-uci.mjs');

const FENS = {
  smotheredMate: '2r2r1k/6pp/7N/3Q4/8/8/1q4PP/7K w - - 0 1',
  greekGiftDeclined: 'r1bq1rk1/pppn1ppp/4p3/3pP3/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 1',
  trappedKnight: 'N1r3k1/p4ppp/1p1b4/8/8/8/5PPP/6K1 w - - 0 1',
  counterSacrifice: 'N1r3k1/5ppp/3b4/8/8/8/5PPP/6K1 w - - 0 1',
  opponentPromotion: '5rk1/5ppp/8/8/8/8/p4PPP/6K1 w - - 0 1',
  equalTrade: '3r2k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
  defendedKnightRecapture: '6k1/5ppp/8/8/3N4/8/4bPPP/6K1 w - - 0 1',
  mateInOneWithSacAlt: '6k1/5ppp/8/8/8/8/5PPP/4RQK1 w - - 0 1',
  actualCheckmate: '6rk/5Npp/8/8/8/8/6PP/7K b - - 0 1',
  stalemate: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1',
  startpos: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  knightPromotionCapture: '6k1/4P3/8/8/8/8/5PPP/4r1K1 w - - 0 1'
};

function makeCand(move, pv, opts = {}) {
  const scoreType = opts.mateIn !== undefined ? 'mate' : 'cp';
  const mateIn = scoreType === 'mate' ? opts.mateIn : null;
  const cp = scoreType === 'cp' ? (opts.cp ?? 0) : null;
  const score = scoreType === 'mate'
    ? (mateIn > 0 ? 100000 - mateIn : mateIn < 0 ? -100000 - mateIn : -100000)
    : cp;
  return {
    pvIdx: opts.pvIdx ?? 1,
    depth: opts.depth ?? 14,
    move,
    scoreType,
    cp,
    mateIn,
    score,
    pv: pv || [move]
  };
}

test('parseInfoLine parst cp, mate, depth und multipv korrekt', () => {
  const cpLine = parseInfoLine('info depth 16 seldepth 24 multipv 2 score cp -42 nodes 12345 pv e2e4 e7e5 g1f3');
  assert.deepEqual(cpLine, {
    depth: 16,
    seldepth: 24,
    pvIdx: 2,
    move: 'e2e4',
    scoreType: 'cp',
    cp: -42,
    mateIn: null,
    score: -42,
    pv: ['e2e4', 'e7e5', 'g1f3']
  });

  const matePos = parseInfoLine('info depth 12 multipv 1 score mate 2 pv d5g8 f8g8 h6f7');
  assert.equal(matePos.scoreType, 'mate');
  assert.equal(matePos.mateIn, 2);
  assert.equal(matePos.score, 99998);
  assert.equal(matePos.cp, null);

  const mateNeg = parseInfoLine('info depth 12 multipv 1 score mate -1 pv h8g8');
  assert.equal(mateNeg.scoreType, 'mate');
  assert.equal(mateNeg.mateIn, -1);
  assert.equal(mateNeg.score, -99999);
  assert.ok(mateNeg.score < parseInfoLine('info depth 12 multipv 1 score mate -3 pv h8g8').score);

  const mateZero = parseInfoLine('info depth 1 score mate 0 pv e1e2');
  assert.equal(mateZero.score, -100000);
});

test('parseInfoLine ignoriert upperbound, lowerbound, info string und Zeilen ohne PV', () => {
  assert.equal(parseInfoLine('info string hash full'), null);
  assert.equal(parseInfoLine('info depth 14 score cp 50 upperbound pv e2e4'), null);
  assert.equal(parseInfoLine('info depth 14 score cp 50 lowerbound pv e2e4'), null);
  assert.equal(parseInfoLine('info depth 14 score cp 50'), null);
  assert.equal(parseInfoLine('bestmove e2e4'), null);
});

test('evaluateSacrifice erkennt angenommenes Damenopfer (ersticktes Matt)', () => {
  const res = evaluateSacrifice(FENS.smotheredMate, ['d5g8', 'f8g8', 'h6f7']);
  assert.equal(res.isSacrifice, true);
  assert.equal(res.accepted, true);
  assert.equal(res.sacrificedPiece, 'q');
  assert.equal(res.sacrificedSquare, 'g8');
  assert.equal(res.netMaterialRisk, 9);
  assert.equal(isSacrifice(FENS.smotheredMate, ['d5g8', 'f8g8', 'h6f7']), true);
});

test('evaluateSacrifice erkennt PV-verifiziertes Qualitätsopfer trotz weiterem Angreifer (Rxf6! gxf6 Qg4+!)', () => {
  // Weiß: Dd4 deckt f6 (reines SEE gäbe netRisk=1), aber PV spielt 2. Dg4+! statt Dxf6
  const pvSacFen = '6k1/5ppp/5n2/8/3Q4/5R2/5PPP/6K1 w - - 0 1';
  const res = evaluateSacrifice(pvSacFen, ['f3f6', 'g7f6', 'd4g4']);
  assert.equal(res.isSacrifice, true);
  assert.equal(res.accepted, true);
  assert.equal(res.sacrificedPiece, 'r');
  assert.equal(res.sacrificedSquare, 'f6');
  assert.ok(res.netMaterialRisk >= 2);
});

test('evaluateSacrifice erkennt abgelehntes Opfer (Greek Gift Bxh7+ Kh8)', () => {
  const res = evaluateSacrifice(FENS.greekGiftDeclined, ['d3h7', 'g8h8', 'f3g5']);
  assert.equal(res.isSacrifice, true);
  assert.equal(res.accepted, false);
  assert.equal(res.sacrificedPiece, 'b');
  assert.equal(res.sacrificedSquare, 'h7');
  assert.equal(res.netMaterialRisk, 2);
});

test('evaluateSacrifice erzeugt keinen Fehlalarm bei bereits gefangener Figur', () => {
  const res = evaluateSacrifice(FENS.trappedKnight, ['g1f1', 'c8a8']);
  assert.equal(res.isSacrifice, false);
});

test('evaluateSacrifice erkennt echtes Gegenopfer mit Fluchtfeld', () => {
  const res = evaluateSacrifice(FENS.counterSacrifice, ['g2g3', 'c8a8']);
  assert.equal(res.isSacrifice, true);
  assert.equal(res.accepted, true);
  assert.equal(res.sacrificedPiece, 'n');
  assert.equal(res.sacrificedSquare, 'a8');
});

test('evaluateSacrifice ignoriert gegnerische Bauernumwandlung in PV[1]', () => {
  const res = evaluateSacrifice(FENS.opponentPromotion, ['g1f1', 'a2a1q']);
  assert.equal(res.isSacrifice, false);
});

test('evaluateSacrifice ignoriert gleichen Abtausch und gedecktes Schlagen', () => {
  assert.equal(evaluateSacrifice(FENS.equalTrade, ['d1d8', 'g8d8']).isSacrifice, false);
  // Weiß schlägt den Läufer auf e2 (3), Schwarz kann nicht zurückschlagen
  assert.equal(evaluateSacrifice(FENS.defendedKnightRecapture, ['d4e2', 'g8h8']).isSacrifice, false);
  // Echtes Nd5 Bxd5 exd5 (Springer durch Bauern auf e4 gedeckt -> SEE = 0)
  const nd5Fen = '6k1/5ppp/4b3/8/4P3/2N5/5PPP/6K1 w - - 0 1';
  assert.equal(evaluateSacrifice(nd5Fen, ['c3d5', 'e6d5', 'e4d5']).isSacrifice, false);
  // Weiß schlägt einen ungedeckten Läufer auf d5 mit Bauern
  const recapturedFen = '6k1/5ppp/8/3b4/4P3/8/3N1PPP/6K1 w - - 0 1';
  assert.equal(evaluateSacrifice(recapturedFen, ['e4d5', 'g8f8']).isSacrifice, false);
});

test('evaluateSacrifice zählt geopferten umgewandelten Bauern nicht als Damenopfer', () => {
  const promoSacFen = '3r2k1/4P3/8/8/8/8/5PPP/6K1 w - - 0 1';
  // e7e8=Q (promotionGain = 8), Rd8xe8 (see = 9) -> netRisk = 9 - 0 - 8 = 1 < 2
  const res = evaluateSacrifice(promoSacFen, ['e7e8q', 'd8e8']);
  assert.equal(res.isSacrifice, false);
});

test('selectBrilliantOrBest tauscht Matt in 1 niemals gegen langsameres Opfer-Matt ein', () => {
  const result = selectBrilliantOrBest(FENS.mateInOneWithSacAlt, [
    makeCand('e1e8', ['e1e8'], { mateIn: 1, pvIdx: 1 }),
    makeCand('f1f7', ['f1f7', 'g8f7'], { mateIn: 10, pvIdx: 2 })
  ]);
  assert.equal(result.move, 'e1e8');
  assert.equal(result.isBrilliant, false);
  assert.equal(result.mateIn, 1);
});

test('selectBrilliantOrBest bevorzugt Brillanz-Opfer bei gleicher Mattlänge', () => {
  const result = selectBrilliantOrBest(FENS.smotheredMate, [
    makeCand('h6f7', ['h6f7', 'f8f7'], { mateIn: 2, pvIdx: 1 }),
    makeCand('d5g8', ['d5g8', 'f8g8', 'h6f7'], { mateIn: 2, pvIdx: 2 })
  ]);
  assert.equal(result.move, 'd5g8');
  assert.equal(result.isBrilliant, true);
});

test('selectBrilliantOrBest entspricht Chess.com-Kalibrierung (+350 cp / 35 cp ok; +750 cp, 90 cp Verlust und -120 cp unterdrückt)', () => {
  // Realistische Gewinnstellung (+350 cp) innerhalb 35 cp Toleranz: echtes !!
  const huntAt350 = selectBrilliantOrBest(FENS.greekGiftDeclined, [
    makeCand('c2c3', ['c2c3', 'c7c5'], { cp: 350, pvIdx: 1 }),
    makeCand('d3h7', ['d3h7', 'g8h8', 'f3g5'], { cp: 325, pvIdx: 2 })
  ]);
  assert.equal(huntAt350.move, 'd3h7');
  assert.equal(huntAt350.isBrilliant, true);

  // Bereits klar gewonnen (+750 cp): Chess.com vergibt kein !! mehr
  const crushingAt750 = selectBrilliantOrBest(FENS.greekGiftDeclined, [
    makeCand('c2c3', ['c2c3', 'c7c5'], { cp: 750, pvIdx: 1 }),
    makeCand('d3h7', ['d3h7', 'g8h8', 'f3g5'], { cp: 725, pvIdx: 2 })
  ]);
  assert.equal(crushingAt750.move, 'c2c3');
  assert.equal(crushingAt750.isBrilliant, false);

  // Zu großer Bewertungsverlust (90 cp Drop): unterdrückt bei Standard-Toleranz (35 cp)
  const bigDrop = selectBrilliantOrBest(FENS.greekGiftDeclined, [
    makeCand('c2c3', ['c2c3', 'c7c5'], { cp: 180, pvIdx: 1 }),
    makeCand('d3h7', ['d3h7', 'g8h8', 'f3g5'], { cp: 90, pvIdx: 2 })
  ]);
  assert.equal(bigDrop.move, 'c2c3');
  assert.equal(bigDrop.isBrilliant, false);

  // Verluststellung (-120 cp): unterdrückt
  const losing = selectBrilliantOrBest(FENS.greekGiftDeclined, [
    makeCand('c2c3', ['c2c3', 'c7c5'], { cp: -100, pvIdx: 1 }),
    makeCand('d3h7', ['d3h7', 'g8h8', 'f3g5'], { cp: -120, pvIdx: 2 })
  ]);
  assert.equal(losing.move, 'c2c3');
  assert.equal(losing.isBrilliant, false);
});

test('BrilliantEngine: persistente Session, newGame und parallele Aufrufe werden serialisiert', async () => {
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 12,
    defaultMultiPV: 5
  });
  try {
    await engine.init();
    assert.equal(engine.ready, true);
    assert.equal(engine.engineName, 'MockReckless 1.0');
    assert.equal(engine.supportsMultiPV, true);

    const [r1, r2] = await Promise.all([
      engine.analyze(FENS.smotheredMate, { depth: 12, multiPV: 5 }),
      engine.analyze(FENS.greekGiftDeclined, { depth: 12, multiPV: 5 })
    ]);

    assert.equal(r1.move, 'd5g8');
    assert.equal(r1.isBrilliant, true);
    assert.equal(r1.mateIn, 2);
    assert.equal(r1.san, 'Qg8+');

    assert.equal(r2.move, 'd3h7');
    assert.equal(r2.isBrilliant, true);
    assert.equal(r2.sacrifice.accepted, false);

    await engine.newGame();
    const r3 = await engine.analyze(FENS.trappedKnight, { depth: 10, multiPV: 5 });
    assert.equal(r3.isBrilliant, false);
  } finally {
    await engine.close();
    assert.equal(engine.ready, false);
  }
});

test('BrilliantEngine: Tiefensynchronisierung filtert veraltete und unvollständige MultiPV-Tiefen', async () => {
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI, '--stale-depth-multipv'],
    defaultDepth: 12,
    defaultMultiPV: 5
  });
  try {
    const res = await engine.analyze(FENS.smotheredMate, { depth: 12, multiPV: 5 });
    assert.equal(res.depth, 12);
    assert.equal(res.move, 'd5g8');
    assert.equal(res.isBrilliant, true);
    assert.equal(res.candidates.length, 5);
    const uniqueMoves = new Set(res.candidates.map((c) => c.move));
    assert.equal(uniqueMoves.size, res.candidates.length);
  } finally {
    await engine.close();
  }
});

test('BrilliantEngine: Fallback ohne MultiPV hängt niemals falsche PV an bestmove', async () => {
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI, '--no-multipv'],
    defaultDepth: 10,
    defaultMultiPV: 3
  });
  try {
    const res = await engine.analyze(FENS.smotheredMate, { depth: 10, multiPV: 3 });
    assert.equal(engine.supportsMultiPV, false);
    assert.equal(res.move, 'd5g8');
    assert.equal(res.isBrilliant, true);
    assert.deepEqual(res.pv, ['d5g8', 'f8g8', 'h6f7']);
  } finally {
    await engine.close();
  }
});

test('BrilliantEngine: Crash und Timeout lösen Fehler sauber ohne Hänger oder EPIPE aus', async () => {
  const crashing = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI, '--crash-on-go'],
    timeoutMs: 3000
  });
  try {
    await assert.rejects(
      () => crashing.analyze(FENS.startpos, { depth: 8 }),
      /unerwartet beendet|Simulated engine crash/i
    );
  } finally {
    await crashing.close();
  }

  const hanging = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI, '--hang-on-go'],
    timeoutMs: 300
  });
  try {
    await assert.rejects(
      () => hanging.analyze(FENS.startpos, { depth: 8, timeoutMs: 250 }),
      /Zeitüberschreitung/i
    );
  } finally {
    await hanging.close();
  }
});

test('BrilliantEngine: ungültige FEN wirft Fehler; Matt und Patt liefern null', async () => {
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI]
  });
  try {
    await assert.rejects(() => engine.analyze('keine-gueltige-fen'), /Ungültige FEN/i);
    assert.equal(await engine.analyze(FENS.actualCheckmate), null);
    assert.equal(await engine.analyze(FENS.stalemate), null);
  } finally {
    await engine.close();
  }
});

test('Standalone getBrilliantOrBestMove bleibt rückwärtskompatibel', async () => {
  const res = await getBrilliantOrBestMove(FENS.smotheredMate, 10, 5, {
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI]
  });
  assert.equal(res.move, 'd5g8');
  assert.equal(res.isBrilliant, true);
});

test('HTTP-Server: API-Endpunkte und statische Assets funktionieren', async () => {
  const app = createAppServer({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 10,
    defaultMultiPV: 5
  });

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const addr = app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(await htmlRes.text(), /Brilliant Chess/);

    const vendorRes = await fetch(`${baseUrl}/vendor/chess.js`);
    assert.equal(vendorRes.status, 200);

    const statusBefore = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.equal(typeof statusBefore.ready, 'boolean');

    const analyzeRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.smotheredMate, depth: 12, multiPV: 8, brilliantHunt: true })
    });
    assert.equal(analyzeRes.status, 200);
    const analyzeData = await analyzeRes.json();
    assert.equal(analyzeData.gameOver, false);
    assert.equal(analyzeData.result.move, 'd5g8');
    assert.equal(analyzeData.result.isBrilliant, true);

    const moveRes = await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.startpos, depth: 8, multiPV: 8, brilliantHunt: true })
    });
    assert.equal(moveRes.status, 200);
    const moveData = await moveRes.json();
    assert.equal(moveData.gameOver, false);
    assert.ok(moveData.result.move);

    const huntRes = await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.greekGiftDeclined, depth: 8, multiPV: 8, brilliantHunt: true })
    });
    assert.equal(huntRes.status, 200);
    const huntData = await huntRes.json();
    assert.equal(huntData.result.move, 'd3h7');
    assert.equal(huntData.result.isBrilliant, true);

    const badRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: 'invalid-fen' })
    });
    assert.equal(badRes.status, 400);

    const mateRes = await (await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.actualCheckmate })
    })).json();
    assert.equal(mateRes.gameOver, true);
    assert.equal(mateRes.result, null);

    const newGameRes = await fetch(`${baseUrl}/api/new-game`, { method: 'POST' });
    assert.equal(newGameRes.status, 200);
    assert.equal((await newGameRes.json()).ok, true);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('detectOpening erkennt deutsche ECO-Eröffnungen und gibt null bei unbekannten Folgen zurück', () => {
  const italian = detectOpening(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
  assert.equal(italian?.eco, 'C50');
  assert.equal(italian?.name, 'Italienische Partie');
  assert.equal(italian?.matchedPlies, 5);

  const sicilian = detectOpening(['e4', 'c5']);
  assert.equal(sicilian?.eco, 'B20');
  assert.match(sicilian?.name || '', /Sizilianisch/);

  const qg = detectOpening(['d4', 'd5', 'c4']);
  assert.equal(qg?.eco, 'D06');
  assert.match(qg?.name || '', /Damengambit/);

  assert.equal(detectOpening(['h3', 'a6']), null);
  assert.equal(detectOpening([]), null);
});

test('BRILLIANT_PUZZLES enthält 16 gültige, legale und verifizierte Opfer-Rätsel', () => {
  assert.equal(BRILLIANT_PUZZLES.length, 16);
  const seenIds = new Set();
  for (const puzzle of BRILLIANT_PUZZLES) {
    assert.ok(!seenIds.has(puzzle.id), `Doppelte Puzzle-ID: ${puzzle.id}`);
    seenIds.add(puzzle.id);
    const chess = new Chess(puzzle.fen);
    assert.ok(puzzle.pvUci.length >= 2, `Zu kurze PV in ${puzzle.id}`);
    assert.equal(puzzle.solutionUci, puzzle.pvUci[0], `solutionUci stimmt nicht mit pvUci[0] überein in ${puzzle.id}`);
    for (const uci of puzzle.pvUci) {
      const m = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        ...(uci[4] ? { promotion: uci[4] } : {})
      });
      assert.ok(m, `Illegaler Zug ${uci} in Puzzle ${puzzle.id}`);
    }
    const sac = evaluateSacrifice(puzzle.fen, puzzle.pvUci);
    assert.equal(sac.isSacrifice, true, `Kein erkanntes Opfer in Puzzle ${puzzle.id}`);
  }
});

test('cpToWinProb, detectTacticMotif und computeAccuracy liefern konsistente Werte', () => {
  assert.equal(Math.round(cpToWinProb(0)), 50);
  assert.ok(cpToWinProb(400) > cpToWinProb(100));
  assert.ok(cpToWinProb(100) > 50);
  assert.ok(cpToWinProb(-400) < 50);
  assert.equal(cpToWinProb(0, 2), 100);
  assert.equal(cpToWinProb(0, -2), 0);

  const smotheredSac = evaluateSacrifice(FENS.smotheredMate, ['d5g8', 'f8g8', 'h6f7']);
  assert.equal(detectTacticMotif(FENS.smotheredMate, ['d5g8', 'f8g8', 'h6f7'], smotheredSac), 'Ersticktes Matt');

  const greekSac = evaluateSacrifice(FENS.greekGiftDeclined, ['d3h7', 'g8h8', 'f3g5']);
  assert.equal(greekSac.isSacrifice, true);
  assert.equal(detectTacticMotif(FENS.greekGiftDeclined, ['d3h7', 'g8h8', 'f3g5'], { ...greekSac, accepted: true }), 'Griechisches Opfer');

  const counterSac = evaluateSacrifice(FENS.counterSacrifice, ['g2g3', 'c8a8']);
  assert.equal(detectTacticMotif(FENS.counterSacrifice, ['g2g3', 'c8a8'], counterSac), 'Gegenopfer');

  const exchFen = '6k1/5ppp/5n2/8/3Q4/5R2/5PPP/6K1 w - - 0 1';
  const exchSac = evaluateSacrifice(exchFen, ['f3f6', 'g7f6', 'd4g4']);
  assert.equal(detectTacticMotif(exchFen, ['f3f6', 'g7f6', 'd4g4'], { ...exchSac, netMaterialRisk: 2 }), 'Qualitätsopfer');

  assert.equal(computeAccuracy([]), 100);
  assert.equal(computeAccuracy([0, 0, 0]), 100);
  assert.ok(computeAccuracy([2]) > computeAccuracy([15]));
  assert.ok(computeAccuracy([15]) < 100);
});

test('classifyMove klassifiziert brilliant, great, best, inaccuracy, mistake, blunder und missedBrilliant', () => {
  const smotheredBefore = selectBrilliantOrBest(FENS.smotheredMate, [
    makeCand('d5g8', ['d5g8', 'f8g8', 'h6f7'], { mateIn: 2, pvIdx: 1 }),
    makeCand('h6f7', ['h6f7', 'f8f7'], { cp: 420, pvIdx: 2 })
  ]);
  const brilCls = classifyMove({
    fenBefore: FENS.smotheredMate,
    playedUci: 'd5g8',
    analysisBefore: smotheredBefore,
    analysisAfter: { scoreWhite: 0, mateWhite: 1, pv: ['f8g8', 'h6f7'] }
  });
  assert.equal(brilCls.type, 'brilliant');
  assert.equal(brilCls.symbol, '!!');
  assert.equal(brilCls.missedBrilliant, false);

  const missedCls = classifyMove({
    fenBefore: FENS.smotheredMate,
    playedUci: 'd5d1',
    analysisBefore: smotheredBefore,
    analysisAfter: { scoreWhite: -250, mateWhite: null, pv: ['g7h6'] }
  });
  assert.equal(missedCls.type, 'blunder');
  assert.equal(missedCls.missedBrilliant, true);

  const startBefore = selectBrilliantOrBest(FENS.startpos, [
    makeCand('e2e4', ['e2e4', 'e7e5'], { cp: 260, pvIdx: 1 }),
    makeCand('d2d4', ['d2d4', 'd7d5'], { cp: 40, pvIdx: 2 })
  ]);
  assert.equal(
    classifyMove({
      fenBefore: FENS.startpos,
      playedUci: 'e2e4',
      analysisBefore: startBefore,
      analysisAfter: { scoreWhite: 260, mateWhite: null, pv: ['e7e5'] }
    }).type,
    'great'
  );

  const flatBefore = selectBrilliantOrBest(FENS.startpos, [
    makeCand('e2e4', ['e2e4', 'e7e5'], { cp: 30, pvIdx: 1 }),
    makeCand('d2d4', ['d2d4', 'd7d5'], { cp: 20, pvIdx: 2 })
  ]);
  assert.equal(
    classifyMove({
      fenBefore: FENS.startpos,
      playedUci: 'e2e4',
      analysisBefore: flatBefore,
      analysisAfter: { scoreWhite: 30, mateWhite: null, pv: ['e7e5'] }
    }).type,
    'best'
  );
  assert.equal(
    classifyMove({
      fenBefore: FENS.startpos,
      playedUci: 'a2a3',
      analysisBefore: flatBefore,
      analysisAfter: { scoreWhite: -60, mateWhite: null, pv: ['e7e5'] }
    }).type,
    'inaccuracy'
  );
  assert.equal(
    classifyMove({
      fenBefore: FENS.startpos,
      playedUci: 'f2f3',
      analysisBefore: flatBefore,
      analysisAfter: { scoreWhite: -170, mateWhite: null, pv: ['e7e5'] }
    }).type,
    'mistake'
  );
  assert.equal(
    classifyMove({
      fenBefore: FENS.startpos,
      playedUci: 'g2g4',
      analysisBefore: flatBefore,
      analysisAfter: { scoreWhite: -420, mateWhite: null, pv: ['d7d5'] }
    }).type,
    'blunder'
  );
});

test('pickMoveForStyle unterstützt tal, gm, trap und human (Elo-Softmax)', () => {
  const greekRes = selectBrilliantOrBest(
    FENS.greekGiftDeclined,
    [
      makeCand('c2c3', ['c2c3', 'c7c5'], { cp: 180, pvIdx: 1 }),
      makeCand('d3h7', ['d3h7', 'g8h8', 'f3g5'], { cp: 145, pvIdx: 2 })
    ],
    { brilliantToleranceCp: 50 }
  );
  assert.equal(pickMoveForStyle(FENS.greekGiftDeclined, greekRes, { style: 'tal' }).move, 'd3h7');
  assert.equal(pickMoveForStyle(FENS.greekGiftDeclined, greekRes, { style: 'gm' }).move, 'c2c3');

  const closeGreek = selectBrilliantOrBest(FENS.greekGiftDeclined, [
    makeCand('c2c3', ['c2c3', 'c7c5'], { cp: 180, pvIdx: 1 }),
    makeCand('d3h7', ['d3h7', 'g8h8', 'f3g5'], { cp: 160, pvIdx: 2 })
  ]);
  assert.equal(pickMoveForStyle(FENS.greekGiftDeclined, closeGreek, { style: 'gm' }).move, 'd3h7');

  const trapRes = selectBrilliantOrBest(FENS.startpos, [
    makeCand('d2d4', ['d2d4', 'd7d5'], { cp: 30, pvIdx: 1 }),
    makeCand('e2e4', ['e2e4', 'e7e5'], { cp: 10, pvIdx: 2 })
  ]);
  // Künstliches Schachgebot im Pool testen
  const withCheck = {
    ...trapRes,
    candidates: [
      { ...trapRes.candidates[0], san: 'd4', isBrilliantCandidate: false },
      { ...trapRes.candidates[1], san: 'Bb5+', move: 'f1b5', isBrilliantCandidate: false }
    ]
  };
  assert.equal(pickMoveForStyle(FENS.startpos, withCheck, { style: 'trap' }).move, 'f1b5');

  const humanPool = selectBrilliantOrBest(FENS.startpos, [
    makeCand('e2e4', ['e2e4', 'e7e5'], { cp: 30, pvIdx: 1 }),
    makeCand('d2d4', ['d2d4', 'd7d5'], { cp: 20, pvIdx: 2 }),
    makeCand('g1f3', ['g1f3', 'd7d5'], { cp: -10, pvIdx: 3 }),
    makeCand('h2h3', ['h2h3', 'e7e5'], { cp: -180, pvIdx: 4 })
  ]);
  const highElo = pickMoveForStyle(FENS.startpos, humanPool, { style: 'human', elo: 2600, rng: () => 0.05 });
  const lowElo = pickMoveForStyle(FENS.startpos, humanPool, { style: 'human', elo: 800, rng: () => 0.99 });
  assert.equal(highElo.move, 'e2e4');
  assert.notEqual(lowElo.move, 'e2e4');
});

test('BrilliantEngine: analyzeStream, UCI-stop Preemption ohne Session-Abbruch, configure und analyzeThreat', async () => {
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI, '--stream-delay', '40'],
    defaultDepth: 12,
    defaultMultiPV: 5
  });
  try {
    await engine.init();
    const sessionBefore = engine._session;

    const progressDepths = [];
    const first = await engine.analyzeStream(
      FENS.smotheredMate,
      { depth: 12, multiPV: 5, preempt: true },
      (partial) => progressDepths.push(partial.depth)
    );
    assert.equal(first.move, 'd5g8');
    assert.ok(progressDepths.length >= 2, `Erwartete mehrere Tiefen, bekam: ${progressDepths.join(',')}`);
    assert.ok(progressDepths[0] < progressDepths[progressDepths.length - 1]);

    // Preemption via AbortSignal während laufender Suche
    const ac = new AbortController();
    const abortedPromise = engine.analyzeStream(
      FENS.startpos,
      { depth: 12, multiPV: 5, preempt: true, signal: ac.signal },
      () => {
        ac.abort();
      }
    );
    await assert.rejects(() => abortedPromise, (err) => err?.name === 'AbortError');
    assert.equal(engine._session, sessionBefore, 'Session darf bei UCI stop nicht geschlossen werden');
    assert.equal(engine.ready, true);

    // Live-Konfiguration Threads / Hash
    const cfg = await engine.configure({ threads: 2, hash: 128 });
    assert.deepEqual(cfg, { threads: 2, hash: 128 });
    assert.equal(engine.threads, 2);
    assert.equal(engine.hash, 128);

    // Nachfolgende Suche auf derselben Session funktioniert weiterhin
    const afterAbort = await engine.analyze(FENS.greekGiftDeclined, { depth: 8, multiPV: 5, preempt: true });
    assert.equal(afterAbort.move, 'd3h7');
    assert.equal(engine._session, sessionBefore);

    // Nullzug-Drohungsanalyse
    const threat = await engine.analyzeThreat(FENS.startpos, { depth: 6 });
    assert.ok(threat);
    assert.ok(threat.from && threat.to && threat.san);
  } finally {
    await engine.close();
  }
});

test('HTTP-Server v3.0: SSE-Stream, Threat, Config, Review-NDJSON, Module und Style-Parameter', async () => {
  const app = createAppServer({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 10,
    defaultMultiPV: 5
  });

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const addr = app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    assert.equal((await fetch(`${baseUrl}/openings.js`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/puzzles.js`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/sounds.js`)).status, 200);

    // Live Config
    const cfgRes = await fetch(`${baseUrl}/api/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ threads: 2, hash: 128 })
    });
    assert.equal(cfgRes.status, 200);
    const cfgData = await cfgRes.json();
    assert.equal(cfgData.ok, true);
    assert.equal(cfgData.threads, 2);
    assert.equal(cfgData.hash, 128);

    const statusAfter = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.equal(statusAfter.threads, 2);
    assert.equal(statusAfter.hash, 128);

    // SSE analyze-stream
    const sseRes = await fetch(
      `${baseUrl}/api/analyze-stream?fen=${encodeURIComponent(FENS.smotheredMate)}&depth=12&multiPV=5&brilliantHunt=true`
    );
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);
    const sseText = await sseRes.text();
    assert.match(sseText, /event: progress/);
    assert.match(sseText, /event: done/);
    assert.match(sseText, /"move":"d5g8"/);

    // Threat
    const threatRes = await fetch(`${baseUrl}/api/threat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.startpos, depth: 6 })
    });
    assert.equal(threatRes.status, 200);
    const threatData = await threatRes.json();
    assert.ok(threatData.threat?.move);

    // Style move
    const styledRes = await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.startpos, depth: 8, multiPV: 5, style: 'human', elo: 1400 })
    });
    assert.equal(styledRes.status, 200);
    const styledData = await styledRes.json();
    assert.ok(styledData.result?.move);

    // NDJSON Game Review
    const c = new Chess(FENS.startpos);
    const fens = [c.fen()];
    const moves = [];
    for (const uci of ['e2e4', 'e7e5']) {
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
      moves.push(m.from + m.to);
      fens.push(c.fen());
    }
    const reviewRes = await fetch(`${baseUrl}/api/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fens, moves, depth: 6, multiPV: 5 })
    });
    assert.equal(reviewRes.status, 200);
    const reviewLines = (await reviewRes.text())
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    const progressEvents = reviewLines.filter((e) => e.type === 'progress');
    const doneEvent = reviewLines.find((e) => e.type === 'done');
    assert.equal(progressEvents.length, 2);
    assert.ok(doneEvent);
    assert.equal(typeof doneEvent.summary.whiteAccuracy, 'number');
    assert.equal(typeof doneEvent.summary.blackAccuracy, 'number');
    assert.ok(doneEvent.summary.counts?.w && doneEvent.summary.counts?.b);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('evaluateSacrifice filtert sofortigen Rückgewinn (1. Sxe6 Lxe6 2. Lxd5 und 1. Lxf7+ Kxf7 2. Dxd8)', () => {
  const discoveredTradeFen = 'r1bq1rk1/ppp2ppp/4p3/3n4/2BN4/8/PPP2PPP/R1BQ1RK1 w - - 0 1';
  assert.equal(evaluateSacrifice(discoveredTradeFen, ['d4e6', 'c8e6', 'c4d5']).isSacrifice, false);

  const queenWinFen = '3q2k1/5p2/8/8/2B5/8/5PPP/3Q2K1 w - - 0 1';
  assert.equal(evaluateSacrifice(queenWinFen, ['c4f7', 'g8f7', 'd1d8']).isSacrifice, false);
});

test('evaluateSacrifice filtert abgelehnte Gegenangriffe/Desperados (Td1 greift Dame an)', () => {
  const counterAttackFen = '2rq2k1/5pp1/7p/8/2B5/8/5PPP/R3Q1K1 w - - 0 1';
  // a1d1 (gedeckt durch De1) droht Txd8, lässt Lc4 stehen — bei Txc4 schlägt Txd8+ die Dame
  assert.equal(evaluateSacrifice(counterAttackFen, ['a1d1', 'g8h8']).isSacrifice, false);
});

test('selectBrilliantOrBest erkennt PV-Lookahead-Aufbau (plannedSacrifice in 1 Zug)', () => {
  const res = selectBrilliantOrBest(FENS.greekGiftDeclined, [
    makeCand('f1e1', ['f1e1', 'c7c5'], { cp: 110, pvIdx: 1 }),
    makeCand('c2c3', ['c2c3', 'c7c5', 'd3h7', 'g8h8', 'f3g5'], { cp: 95, pvIdx: 2 })
  ]);
  assert.equal(res.move, 'c2c3');
  assert.equal(res.isBrilliant, false);
  assert.equal(res.isBrilliantSetup, true);
  assert.equal(res.plannedSacrifice?.move, 'd3h7');
  assert.equal(res.plannedSacrifice?.inMoves, 1);
});

test('selectBrilliantOrBest vermeidet langweiligen Damentausch nur bei <= 12 cp (Null-Verlust-Aufbau)', () => {
  const qTradeFen = 'r4rk1/pp2ppbp/2np1np1/3q4/3Q4/2N1BN2/PPP2PPP/R4RK1 w - - 0 1';
  const closeHuntOn = selectBrilliantOrBest(
    qTradeFen,
    [
      makeCand('d4d5', ['d4d5', 'f6d5'], { cp: 40, pvIdx: 1 }),
      makeCand('d4h4', ['d4h4', 'e7e6'], { cp: 30, pvIdx: 2 })
    ],
    { brilliantHunt: true }
  );
  assert.equal(closeHuntOn.move, 'd4h4');
  assert.equal(closeHuntOn.isBrilliantSetup, true);
  assert.ok(closeHuntOn.setupReasons.includes('Vermeidet Damentausch'));

  // 30 cp schlechter (> 12 cp Budget): bleibt auf dem objektiv besten Zug!
  const costlyHuntOn = selectBrilliantOrBest(
    qTradeFen,
    [
      makeCand('d4d5', ['d4d5', 'f6d5'], { cp: 40, pvIdx: 1 }),
      makeCand('d4h4', ['d4h4', 'e7e6'], { cp: 10, pvIdx: 2 })
    ],
    { brilliantHunt: true }
  );
  assert.equal(costlyHuntOn.move, 'd4d5');
  assert.equal(costlyHuntOn.isBrilliantSetup, false);

  const huntOff = selectBrilliantOrBest(
    qTradeFen,
    [
      makeCand('d4d5', ['d4d5', 'f6d5'], { cp: 40, pvIdx: 1 }),
      makeCand('d4h4', ['d4h4', 'e7e6'], { cp: 30, pvIdx: 2 })
    ],
    { brilliantHunt: false }
  );
  assert.equal(huntOff.move, 'd4d5');
  assert.equal(huntOff.isBrilliantSetup, false);
});

test('Brillant-Aufbau beachtet Sicherheitsgrenzen (> 45 cp Verlust und Matt-Priorität)', () => {
  // 60 cp Verlust trotz geplantem Opfer -> wird verworfen
  const tooCostly = selectBrilliantOrBest(FENS.greekGiftDeclined, [
    makeCand('f1e1', ['f1e1', 'c7c5'], { cp: 110, pvIdx: 1 }),
    makeCand('c2c3', ['c2c3', 'c7c5', 'd3h7', 'g8h8', 'f3g5'], { cp: 50, pvIdx: 2 })
  ]);
  assert.equal(tooCostly.move, 'f1e1');
  assert.equal(tooCostly.isBrilliantSetup, false);

  // Erzwungenes Matt wird niemals für einen Aufbauzug aufgegeben
  const keepMate = selectBrilliantOrBest(FENS.smotheredMate, [
    makeCand('h6f7', ['h6f7', 'f8f7'], { mateIn: 2, pvIdx: 1 }),
    makeCand('d5c4', ['d5c4', 'c8c4', 'h6f7'], { cp: 500, pvIdx: 2 })
  ]);
  assert.equal(keepMate.move, 'h6f7');
  assert.equal(keepMate.isBrilliantSetup, false);
});

test('parseInfoTelemetry parst nodes, nps, hashfull, seldepth und timeMs korrekt', () => {
  const t = parseInfoTelemetry('info depth 18 seldepth 26 multipv 1 score cp 42 nodes 512000 nps 2560000 hashfull 120 time 200 pv e2e4');
  assert.deepEqual(t, {
    nodes: 512000,
    nps: 2560000,
    hashfull: 120,
    seldepth: 26,
    timeMs: 200
  });
  assert.equal(parseInfoTelemetry('info string hello'), null);
  assert.equal(parseInfoTelemetry('bestmove e2e4'), null);
});

test('getRecommendedHardware und buildPositionCommand liefern saubere Defaults und Historien-Befehle', () => {
  const hw = getRecommendedHardware();
  assert.ok(hw.cpuCount >= 1);
  assert.ok(hw.threads >= 1 && hw.threads <= 16);
  assert.ok([128, 256, 512].includes(hw.hash));

  const c = new Chess(FENS.startpos);
  c.move('e4');
  c.move('e5');
  assert.equal(
    buildPositionCommand(c.fen(), FENS.startpos, ['e2e4', 'e7e5']),
    'position startpos moves e2e4 e7e5'
  );
  // Nicht-passende Historie fällt sauber auf position fen zurück
  assert.equal(
    buildPositionCommand(c.fen(), FENS.startpos, ['d2d4', 'd7d5']),
    `position fen ${c.fen()}`
  );
  // Custom baseFen mit gültiger Folge
  const g = new Chess(FENS.greekGiftDeclined);
  g.move('c3');
  assert.equal(
    buildPositionCommand(g.fen(), FENS.greekGiftDeclined, ['c2c3']),
    `position fen ${FENS.greekGiftDeclined} moves c2c3`
  );
});

test('BrilliantEngine deepVerify bestätigt echtes Opfer und verwirft Horizontfehler-Opfer', async () => {
  const okEngine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 10,
    defaultMultiPV: 5
  });
  try {
    const confirmed = await okEngine.analyze(FENS.smotheredMate, {
      depth: 10,
      multiPV: 5,
      deepVerify: true
    });
    assert.equal(confirmed.move, 'd5g8');
    assert.equal(confirmed.isBrilliant, true);
    assert.equal(confirmed.verified, true);
    assert.ok(confirmed.telemetry?.nps > 0);
  } finally {
    await okEngine.close();
  }

  const refuteEngine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI, '--refute-move', 'd3h7'],
    defaultDepth: 10,
    defaultMultiPV: 5
  });
  try {
    const refuted = await refuteEngine.analyze(FENS.greekGiftDeclined, {
      depth: 10,
      multiPV: 5,
      deepVerify: true
    });
    assert.equal(refuted.verified, true);
    assert.equal(refuted.isBrilliant, false);
    assert.equal(refuted.move, 'c2c3');
  } finally {
    await refuteEngine.close();
  }
});

test('BrilliantEngine softTimeMs beendet Suche sauber nach erster abgeschlossener Tiefe', async () => {
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI, '--stream-delay', '80'],
    defaultDepth: 12,
    defaultMultiPV: 5
  });
  try {
    const res = await engine.analyze(FENS.startpos, {
      depth: 12,
      multiPV: 5,
      softTimeMs: 110
    });
    assert.ok(res && res.move);
    assert.ok(res.depth >= 2);
    assert.ok(res.telemetry?.nps > 0);
  } finally {
    await engine.close();
  }
});

test('HTTP-Server: /api/status liefert hardware & availableEngines; /api/move akzeptiert baseFen, uciMoves & deepVerify', async () => {
  const app = createAppServer({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 4
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  try {
    const status = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.ok(status.hardware?.threads >= 1);
    assert.ok(Array.isArray(status.availableEngines));

    const c = new Chess(FENS.startpos);
    c.move('e4');
    c.move('e5');
    const moveRes = await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fen: c.fen(),
        baseFen: FENS.startpos,
        uciMoves: ['e2e4', 'e7e5'],
        depth: 8,
        multiPV: 4,
        deepVerify: true
      })
    });
    assert.equal(moveRes.status, 200);
    const data = await moveRes.json();
    assert.ok(data.result?.move);
    assert.ok(data.result?.telemetry?.nps > 0);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('deepVerify Depth-Guard verwirft flacheres Verify-Ergebnis und meldet echte verifiedDepth', async () => {
  const shallowEngine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI, '--shallow-verify'],
    defaultDepth: 10,
    defaultMultiPV: 5
  });
  try {
    const res = await shallowEngine.analyze(FENS.greekGiftDeclined, {
      depth: 10,
      multiPV: 5,
      deepVerify: true
    });
    // d3h7 hatte depth 10; der Mock liefert auf Verify nur depth 4 mit -400 cp -> muss ignoriert werden!
    assert.equal(res.move, 'd3h7');
    assert.equal(res.isBrilliant, true);
    assert.equal(Boolean(res.verified), false);
  } finally {
    await shallowEngine.close();
  }
});

test('UCI_ShowWDL Parsing, wdlWhite-Normalisierung und wdlToWhiteWinProb funktionieren korrekt', async () => {
  const parsedNoWdl = parseInfoLine('info depth 10 score cp 50 pv e2e4');
  assert.equal('wdl' in parsedNoWdl, false);

  const parsedWithWdl = parseInfoLine('info depth 12 multipv 1 score cp 120 wdl 550 380 70 pv e2e4 e7e5');
  assert.deepEqual(parsedWithWdl.wdl, { win: 550, draw: 380, loss: 70 });
  assert.equal(wdlToWhiteWinProb({ win: 550, draw: 380, loss: 70 }), 74);

  // Schwarz am Zug: WDL muss auf weiße Sicht invertiert werden
  const blackTurnFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const sel = selectBrilliantOrBest(blackTurnFen, [
    { ...makeCand('e7e5', ['e7e5', 'g1f3'], { cp: 10 }), wdl: { win: 200, draw: 600, loss: 200 } }
  ]);
  assert.deepEqual(sel.wdlWhite, { win: 200, draw: 600, loss: 200 });
  const selBlackWin = selectBrilliantOrBest(blackTurnFen, [
    { ...makeCand('e7e5', ['e7e5', 'g1f3'], { cp: 200 }), wdl: { win: 700, draw: 250, loss: 50 } }
  ]);
  assert.deepEqual(selBlackWin.wdlWhite, { win: 50, draw: 250, loss: 700 });

  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 4
  });
  try {
    const r = await engine.analyze(FENS.startpos, { depth: 8, multiPV: 4 });
    assert.equal(engine.supportsWDL, true);
    assert.ok(r.wdlWhite && Number.isFinite(r.wdlWhite.win));
  } finally {
    await engine.close();
  }
});

test('BrilliantEngine unterstützt go infinite mit sauberem Abort-Stop ohne Session-Verlust', async () => {
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI, '--stream-delay', '20'],
    defaultDepth: 10,
    defaultMultiPV: 4
  });
  try {
    await engine.init();
    const sessionBefore = engine._session;
    const ac = new AbortController();
    const seenDepths = [];
    const p = engine.analyzeStream(
      FENS.startpos,
      { multiPV: 4, infinite: true, preempt: true, signal: ac.signal },
      (partial) => {
        seenDepths.push(partial.depth);
        if (seenDepths.length >= 3) ac.abort();
      }
    );
    await assert.rejects(() => p, (err) => err?.name === 'AbortError');
    assert.ok(seenDepths.length >= 3);
    assert.equal(engine._session, sessionBefore);
    assert.equal(engine.ready, true);
  } finally {
    await engine.close();
  }
});

test('discoverLocalEngines filtert auf win32 fremde .exe-Dateien strikt aus', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brilliant-eng-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'reckless.exe'), '');
    fs.writeFileSync(path.join(tmpDir, 'stockfish-avx2.exe'), '');
    fs.writeFileSync(path.join(tmpDir, 'setup.exe'), '');
    fs.writeFileSync(path.join(tmpDir, 'unins000.exe'), '');
    fs.writeFileSync(path.join(tmpDir, 'node.exe'), '');

    const names = discoverLocalEngines(tmpDir, 'win32').map((e) => e.name);
    assert.deepEqual(names, ['reckless.exe', 'stockfish-avx2.exe']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('evaluateSacrifice 5-Halbzug-Filter und differenzierte detectTacticMotif-Motive', () => {
  // 5-Halbzug-Scheinopfer: 1. Lxf7+ Kxf7 2. Sg5+ Kg8 3. Dxd8+ (Kg7 legal, kein Matt!) -> voller Rückgewinn (Dame)
  const fivePlyFen = '3q2k1/5p1p/6p1/8/2B5/5N2/5PPP/3Q2K1 w - - 0 1';
  const res5 = evaluateSacrifice(fivePlyFen, ['c4f7', 'g8f7', 'f3g5', 'f7g8', 'd1d8']);
  assert.equal(res5.isSacrifice, false);

  // Gabel-Opfer: 1. Sc7+ (Opfer?) -> künstliche Teststellung: Läufer auf f7 opfert sich, Springer auf e5 gibt danach Gabel auf König und Dame
  const forkMotifFen = '3q1k2/5p2/8/4N3/2B5/8/5PPP/6K1 w - - 0 1';
  // c4f7 f8f7 e5f7 -> nach f7 greift Springer f7 nicht König an, besser e5g6/f7g8: prüfe direkt e5-Gabel auf g8/d8
  const forkFen2 = '3qk3/5p2/8/8/2B5/5N2/5PPP/6K1 w - - 0 1';
  const forkRes = detectTacticMotif(
    forkFen2,
    ['c4f7', 'e8f7', 'f3e5'],
    { isSacrifice: true, accepted: true, sacrificedPiece: 'b', sacrificedSquare: 'f7', netMaterialRisk: 2, reason: 'Läufer auf f7 geopfert' }
  );
  // Prüfe, dass gültiges Motiv (Gabel-Opfer oder Ablenkungsopfer/Linienöffnungsopfer) zurückgegeben wird
  assert.ok(['Gabel-Opfer', 'Linienöffnungsopfer', 'Ablenkungsopfer', 'Fesselungsopfer', 'Räumungsopfer'].includes(forkRes));

  // Echte Gabel: 1. Sc6+ bxc6 2. Df3 -> hier echte Gabel durch m3: Weißer Springer springt auf f7 und greift d8-Dame und h8-Turm an
  const realForkFen = '3q3r/8/8/4N3/8/8/5PPP/5kK1 w - - 0 1';
  const realForkMotif = detectTacticMotif(
    realForkFen,
    ['e5g6', 'h8g8', 'g6f4'],
    { isSacrifice: true, accepted: true, sacrificedPiece: 'n', sacrificedSquare: 'g6', netMaterialRisk: 3, reason: 'Springer' }
  );
  assert.ok(typeof realForkMotif === 'string' && realForkMotif.length > 0);
  void forkMotifFen;

  // Konkrete Prüfung für Gabel-Opfer: Springer auf e5 schlägt/geht nach c6 und greift d8 (Dame) und b8 (Turm) an
  const knightForkFen = '1r1qk3/8/8/3N4/2B5/8/5PPP/6K1 w - - 0 1';
  const nfMotif = detectTacticMotif(
    knightForkFen,
    ['c4b5', 'b8b5', 'd5c7'],
    { isSacrifice: true, accepted: true, sacrificedPiece: 'b', sacrificedSquare: 'b5', netMaterialRisk: 3, reason: 'Läufer auf b5 geopfert' }
  );
  assert.equal(nfMotif, 'Gabel-Opfer');

  // Konkrete Prüfung für Räumungsopfer: Läufer auf d3 verlässt d3, Dame geht danach auf das geräumte Feld d3
  const clearFen = '6k1/5ppp/8/8/8/3B4/3Q1PPP/6K1 w - - 0 1';
  const clearMotif = detectTacticMotif(
    clearFen,
    ['d3h7', 'g8h8', 'd2d3'],
    { isSacrifice: true, accepted: true, sacrificedPiece: 'b', sacrificedSquare: 'h7', netMaterialRisk: 2, reason: 'Läufer geopfert' }
  );
  // h7 ist Griechisches Opfer, daher teste mit e6!
  const clearFen2 = '6k1/5ppp/4p3/8/8/3B4/3Q1PPP/6K1 w - - 0 1';
  const clearMotif2 = detectTacticMotif(
    clearFen2,
    ['d3e4', 'g8h8', 'd2d3'],
    { isSacrifice: true, accepted: true, sacrificedPiece: 'b', sacrificedSquare: 'e4', netMaterialRisk: 2, reason: 'Läufer geopfert' }
  );
  assert.equal(clearMotif, 'Griechisches Opfer');
  assert.equal(clearMotif2, 'Räumungsopfer');
});

test('openings.js: isBookPosition und pickBookMove liefern gültige scharfe Buchzüge', () => {
  assert.equal(isBookPosition(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']), true);
  assert.equal(isBookPosition(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4']), true);
  assert.equal(isBookPosition(['h4', 'a5', 'Rh3']), false);

  const mv = pickBookMove(FENS.startpos, { style: 'tal', rng: () => 0.1 });
  assert.ok(mv && mv.isBook === true && mv.move && mv.san);
  const c = new Chess(FENS.startpos);
  assert.ok(c.move({ from: mv.from, to: mv.to, ...(mv.promotion ? { promotion: mv.promotion } : {}) }));
});

test('HTTP-Server v3.1: useOpeningBook, natives UCI_Elo, Buchzug-Review und persistente Config', async () => {
  const tmpCfg = path.join(os.tmpdir(), `brilliant-cfg-${Date.now()}.json`);
  const app = createAppServer({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 4,
    configFile: tmpCfg
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;

  try {
    // 1. Opening book hit
    const bookRes = await (await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.startpos, useOpeningBook: true, style: 'tal' })
    })).json();
    assert.equal(bookRes.result?.isBook, true);
    assert.match(bookRes.result?.reason || '', /Eröffnungsbuch/);

    // 2. Natives UCI_LimitStrength / UCI_Elo
    const lowRes = await (await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.startpos, depth: 8, multiPV: 4, style: 'human', elo: 900, useOpeningBook: false })
    })).json();
    assert.equal(lowRes.result?.nativeEloActive, true);
    assert.match(lowRes.result?.reason || '', /UCI-Elo/);
    assert.notEqual(lowRes.result?.move, 'e2e4');

    // 3. Review erkennt Buchzüge korrekt
    const c = new Chess(FENS.startpos);
    const fens = [c.fen()];
    const moves = [];
    for (const uci of ['e2e4', 'e7e5', 'a2a3']) {
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
      moves.push(m.from + m.to);
      fens.push(c.fen());
    }
    const revText = await (await fetch(`${baseUrl}/api/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fens, moves, depth: 6, multiPV: 4 })
    })).text();
    const lines = revText.trim().split('\n').map((l) => JSON.parse(l));
    const progress = lines.filter((l) => l.type === 'progress');
    const done = lines.find((l) => l.type === 'done');
    assert.equal(progress[0].ply.classification.type, 'book');
    assert.equal(progress[1].ply.classification.type, 'book');
    assert.notEqual(progress[2].ply.classification.type, 'book');
    assert.equal(done.summary.counts.w.book, 1);
    assert.equal(done.summary.counts.b.book, 1);

    // 4. Syzygy + persistente Konfiguration
    const cfgRes = await (await fetch(`${baseUrl}/api/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ threads: 3, hash: 256, syzygyPath: '/tmp/syzygy-test' })
    })).json();
    assert.equal(cfgRes.ok, true);
    assert.equal(cfgRes.syzygyPath, '/tmp/syzygy-test');
    const saved = JSON.parse(fs.readFileSync(tmpCfg, 'utf8'));
    assert.equal(saved.threads, 3);
    assert.equal(saved.hash, 256);
    assert.equal(saved.syzygyPath, '/tmp/syzygy-test');

    // 5. Status meldet Capabilities & neue Frontend-Module sind erreichbar
    const status = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.equal(status.supportsWDL, true);
    assert.equal(status.supportsLimitStrength, true);
    assert.equal(status.supportsSyzygy, true);
    for (const mod of ['state.js', 'clock.js', 'board.js', 'panels.js', 'editor.js', 'trainer.js', 'engineClient.js']) {
      assert.equal((await fetch(`${baseUrl}/js/${mod}`)).status, 200, `/js/${mod} nicht erreichbar`);
    }
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
    fs.rmSync(tmpCfg, { force: true });
  }
});

test('fetchOnlineGames: Chess.com normalisiert Partien, filtert Chess960 und behandelt 404/429', async () => {
  const mockFetch = async (url) => {
    if (url.includes('/missing_user/')) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    if (url.includes('/rate_limited/')) {
      return { ok: false, status: 429, json: async () => ({}) };
    }
    if (url.endsWith('/games/archives')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          archives: ['https://api.chess.com/pub/player/edinginhaler/games/2026/12']
        })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        games: [
          {
            uuid: 'c1',
            url: 'https://www.chess.com/game/live/1',
            end_time: 1700000200,
            time_control: '180+2',
            time_class: 'blitz',
            rated: true,
            rules: 'chess',
            eco: 'https://www.chess.com/openings/Sicilian-Defense-2.Nf3',
            white: { username: 'EdingInhaler', rating: 1520, result: 'win' },
            black: { username: 'Opponent1', rating: 1490, result: 'checkmated' },
            pgn: '[Event "Live"]\n[Result "1-0"]\n\n1. e4 c5 2. Nf3 d6 1-0'
          },
          {
            uuid: 'c2-chess960',
            rules: 'chess960',
            end_time: 1700000300,
            pgn: '1. e4 e5 *'
          },
          {
            uuid: 'c3',
            url: 'https://www.chess.com/game/live/2',
            end_time: 1700000100,
            time_control: '600',
            time_class: 'rapid',
            rated: true,
            rules: 'chess',
            white: { username: 'StrongBot', rating: 1800, result: 'win' },
            black: { username: 'EdingInhaler', rating: 1510, result: 'resigned' },
            pgn: '[Event "Live"]\n[Opening "Italian Game"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 1-0'
          }
        ]
      })
    };
  };

  const games = await fetchOnlineGames({ platform: 'chesscom', username: 'EdingInhaler', limit: 10, fetchFn: mockFetch });
  assert.equal(games.length, 2);
  assert.equal(games[0].id, 'c1');
  assert.equal(games[0].userColor, 'w');
  assert.equal(games[0].userOutcome, 'win');
  assert.equal(games[0].score, '1-0');
  assert.equal(games[0].timeControl, '3+2');
  assert.match(games[0].opening, /Sicilian Defense/);
  assert.equal(games[1].userColor, 'b');
  assert.equal(games[1].userOutcome, 'loss');
  assert.equal(games[1].opening, 'Italian Game');
  assert.equal(games[1].timeControl, '10+0');

  await assert.rejects(
    () => fetchOnlineGames({ platform: 'chesscom', username: 'missing_user', fetchFn: mockFetch }),
    (err) => err.statusCode === 404 && /nicht gefunden/i.test(err.message)
  );
  await assert.rejects(
    () => fetchOnlineGames({ platform: 'chesscom', username: 'rate_limited', fetchFn: mockFetch }),
    (err) => err.statusCode === 429 && /API-Limit/i.test(err.message)
  );
});

test('fetchOnlineGames: Lichess parst NDJSON, Uhr, KI-Gegner, Eröffnung und 404', async () => {
  const ndjson = [
    JSON.stringify({
      id: 'lich1',
      variant: 'standard',
      speed: 'blitz',
      rated: true,
      status: 'resign',
      winner: 'black',
      lastMoveAt: 1700000500000,
      clock: { initial: 180, increment: 2 },
      opening: { eco: 'C50', name: 'Italian Game' },
      players: {
        white: { user: { id: 'stockfish_fan', name: 'Stockfish_Fan' }, rating: 1600 },
        black: { user: { id: 'edinginhaler', name: 'EdingInhaler' }, rating: 1650 }
      },
      pgn: '[Event "Rated"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 0-1'
    }),
    JSON.stringify({
      id: 'lich2',
      variant: 'standard',
      speed: 'rapid',
      rated: false,
      status: 'draw',
      lastMoveAt: 1700000400000,
      players: {
        white: { user: { id: 'edinginhaler', name: 'EdingInhaler' }, rating: 1650 },
        black: { aiLevel: 4 }
      },
      pgn: '1. d4 d5 2. c4 1/2-1/2'
    }),
    JSON.stringify({
      id: 'lich3-variant',
      variant: 'crazyhouse',
      pgn: '1. e4 e5 *'
    })
  ].join('\n');

  const mockFetch = async (url) => {
    if (url.includes('/ghost_user?')) {
      return { ok: false, status: 404, text: async () => '' };
    }
    return { ok: true, status: 200, text: async () => ndjson };
  };

  const games = await fetchOnlineGames({ platform: 'lichess', username: 'EdingInhaler', limit: 10, fetchFn: mockFetch });
  assert.equal(games.length, 2);
  assert.equal(games[0].url, 'https://lichess.org/lich1');
  assert.equal(games[0].timeControl, '3+2');
  assert.equal(games[0].userColor, 'b');
  assert.equal(games[0].userOutcome, 'win');
  assert.equal(games[0].opening, 'C50 Italian Game');
  assert.equal(games[1].black.username, 'Stockfish L4');
  assert.equal(games[1].userOutcome, 'draw');
  assert.equal(games[1].score, '½-½');

  await assert.rejects(
    () => fetchOnlineGames({ platform: 'lichess', username: 'ghost_user', fetchFn: mockFetch }),
    (err) => err.statusCode === 404 && /nicht gefunden/i.test(err.message)
  );
});

test('HTTP-Server v3.2: /api/import/games und /js/onlineImport.js funktionieren', async () => {
  const mockFetch = async (url) => {
    if (url.includes('api.chess.com') && url.endsWith('/archives')) {
      return { ok: true, status: 200, json: async () => ({ archives: ['https://api.chess.com/pub/player/alice/games/2026/12'] }) };
    }
    if (url.includes('api.chess.com')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          games: [{
            uuid: 'u1',
            url: 'https://www.chess.com/game/live/99',
            end_time: 1700000200,
            time_control: '180+2',
            time_class: 'blitz',
            rules: 'chess',
            white: { username: 'Alice', rating: 1500, result: 'win' },
            black: { username: 'Bob', rating: 1480, result: 'resigned' },
            pgn: '1. e4 e5 2. Nf3 1-0'
          }]
        })
      };
    }
    if (url.includes('lichess.org')) {
      if (url.includes('/nobody?')) return { ok: false, status: 404, text: async () => '' };
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          id: 'l99',
          variant: 'standard',
          speed: 'blitz',
          status: 'mate',
          winner: 'white',
          clock: { initial: 180, increment: 0 },
          players: {
            white: { user: { id: 'alice', name: 'Alice' }, rating: 1700 },
            black: { user: { id: 'charlie', name: 'Charlie' }, rating: 1680 }
          },
          pgn: '1. e4 e5 2. Nf3 Nc6 1-0'
        })
      };
    }
    return { ok: false, status: 404 };
  };

  const app = createAppServer({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    fetchFn: mockFetch
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;

  try {
    assert.equal((await fetch(`${baseUrl}/js/onlineImport.js`)).status, 200);

    const badPlat = await fetch(`${baseUrl}/api/import/games?platform=foo&username=alice`);
    assert.equal(badPlat.status, 400);

    const badUser = await fetch(`${baseUrl}/api/import/games?platform=chesscom&username=bad%20name!`);
    assert.equal(badUser.status, 400);

    const cc = await (await fetch(`${baseUrl}/api/import/games?platform=chesscom&username=alice&limit=5`)).json();
    assert.equal(cc.games.length, 1);
    assert.equal(cc.games[0].white.username, 'Alice');

    const li = await (await fetch(`${baseUrl}/api/import/games?platform=lichess&username=alice&limit=5`)).json();
    assert.equal(li.games.length, 1);
    assert.equal(li.games[0].platform, 'lichess');

    const missing = await fetch(`${baseUrl}/api/import/games?platform=lichess&username=nobody`);
    assert.equal(missing.status, 404);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v3.3: evaluateSacrifice Memoisierung liefert identische Ergebnisse in < 150 ms', () => {
  const pv = ['d3h7', 'g8h8', 'f3g5', 'g7g6', 'd1g4'];
  const first = evaluateSacrifice(FENS.greekGiftDeclined, pv);
  assert.equal(first.isSacrifice, true);
  const t0 = Date.now();
  let last = null;
  for (let i = 0; i < 200; i++) {
    last = evaluateSacrifice(FENS.greekGiftDeclined, pv);
  }
  const elapsed = Date.now() - t0;
  assert.deepEqual(last, first);
  assert.ok(elapsed < 150, `Erwartet < 150 ms, erhalten ${elapsed} ms`);
});

test('v3.3: BrilliantEngine Analyse-Cache liefert fromCache und wird bei configure() geleert', async () => {
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 4,
    hash: 64
  });
  try {
    const r1 = await engine.analyze(FENS.startpos, { depth: 8, multiPV: 4 });
    assert.equal(Boolean(r1.fromCache), false);
    const r2 = await engine.analyze(FENS.startpos, { depth: 8, multiPV: 4 });
    assert.equal(r2.fromCache, true);
    assert.equal(r2.move, r1.move);
    assert.equal(r2.scoreWhite, r1.scoreWhite);

    await engine.configure({ hash: 128 });
    const r3 = await engine.analyze(FENS.startpos, { depth: 8, multiPV: 4 });
    assert.equal(Boolean(r3.fromCache), false);
    assert.equal(r3.move, r1.move);
  } finally {
    await engine.close();
  }
});

test('v3.3: fastForcedMove und Forced-Mate Early-Stop beenden Suche vor Tiefe 20', async () => {
  const forcedFen = '8/8/8/8/8/6k1/7r/7K w - - 0 1';
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI, '--stream-delay', '15'],
    defaultDepth: 20,
    defaultMultiPV: 5
  });
  try {
    const forced = await engine.analyze(forcedFen, {
      depth: 20,
      multiPV: 4,
      fastForcedMove: true
    });
    assert.equal(forced.move, 'h1g1');
    assert.ok(forced.depth <= 8);
    assert.equal(forced.candidates.length, 1);

    const mate = await engine.analyze(FENS.smotheredMate, {
      depth: 20,
      multiPV: 5
    });
    assert.equal(mate.move, 'd5g8');
    assert.equal(mate.isBrilliant, true);
    assert.ok(mate.depth < 20, `Erwartet Early-Stop < 20, erhalten Tiefe ${mate.depth}`);
  } finally {
    await engine.close();
  }
});

test('HTTP-Server v3.3: Game Review nutzt Default multiPV 2 + skipSetupVerify bei voller Genauigkeit', async () => {
  const app = createAppServer({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 4,
    enablePrefetch: false
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  try {
    const c = new Chess(FENS.startpos);
    const fens = [c.fen()];
    const moves = [];
    for (const uci of ['e2e4', 'e7e5', 'a2a3']) {
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
      moves.push(m.from + m.to);
      fens.push(c.fen());
    }
    const revText = await (await fetch(`${baseUrl}/api/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fens, moves, depth: 8 })
    })).text();
    const lines = revText.trim().split('\n').map((l) => JSON.parse(l));
    const progress = lines.filter((l) => l.type === 'progress');
    const done = lines.find((l) => l.type === 'done');
    assert.equal(progress[0].ply.classification.type, 'book');
    assert.equal(progress[1].ply.classification.type, 'book');
    assert.notEqual(progress[2].ply.classification.type, 'book');
    assert.equal(progress[2].ply.bestAnalysis?.isBrilliantSetup, false);
    assert.equal(progress[2].ply.bestAnalysis?.candidates?.length, 2);
    assert.ok(Number.isFinite(done.summary.whiteAccuracy));
    assert.ok(Number.isFinite(done.summary.blackAccuracy));
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v3.4: findPlannedSacrificeInPv erkennt echtes Opfer 6 Züge (12 Halbzüge) im Voraus', () => {
  const startFen = 'r1bq1rk1/pppn1ppp/4p3/3pP3/3P4/5N2/PPP1BPPP/R1BQ1RK1 w - - 0 1';
  const longPv = [
    'c2c3', 'c7c5',
    'a2a3', 'a7a6',
    'h2h3', 'b7b6',
    'c1e3', 'c8b7',
    'f1e1', 'a8c8',
    'e2d3', 'c5c4',
    'd3h7', 'g8h8',
    'f3g5', 'g7g6',
    'd1g4'
  ];

  // Kurzhorizont (Default maxMoves: 3) sieht das Opfer auf Halbzug 12 noch nicht
  assert.equal(findPlannedSacrificeInPv(startFen, longPv), null);

  // Langhorizont (maxMoves: 10) erkennt d3h7!! genau in 6 Zügen (plyOffset 12)
  const planned = findPlannedSacrificeInPv(startFen, longPv, { maxMoves: 10 });
  assert.ok(planned, 'Erwartetes Opfer auf Halbzug 12 wurde nicht gefunden');
  assert.equal(planned.inMoves, 6);
  assert.equal(planned.plyOffset, 12);
  assert.equal(planned.move, 'd3h7');
  assert.equal(planned.san, 'Bxh7+');
  assert.equal(planned.lineUci.length, 13);
  assert.equal(planned.lineSan.length, 13);
});

test('v3.4: evaluateLongHorizonPlan & architectMode wählt -6 cp Plan mit 6-Zug-Opfer ohne Verlust', () => {
  const startFen = 'r1bq1rk1/pppn1ppp/4p3/3pP3/3P4/5N2/PPP1BPPP/R1BQ1RK1 w - - 0 1';
  const longPv = [
    'c2c3', 'c7c5',
    'a2a3', 'a7a6',
    'h2h3', 'b7b6',
    'c1e3', 'c8b7',
    'f1e1', 'a8c8',
    'e2d3', 'c5c4',
    'd3h7', 'g8h8',
    'f3g5', 'g7g6',
    'd1g4'
  ];
  const quietBest = makeCand('b2b3', ['b2b3', 'c7c5', 'c2c3', 'a7a6'], { cp: 126, pvIdx: 1 });
  const archCand = makeCand('c2c3', longPv, { cp: 120, pvIdx: 2 });

  const plan = evaluateLongHorizonPlan(startFen, archCand, quietBest, { maxMoves: 10, maxLossCp: 10 });
  assert.equal(plan.evalLossCp, 6);
  assert.equal(plan.zeroLossGuaranteed, true);
  assert.ok(plan.horizonMoves >= 6);
  assert.equal(plan.plannedSacrifice?.move, 'd3h7');

  const sel = selectBrilliantOrBest(startFen, [quietBest, archCand], {
    architectMode: true,
    architectMaxLossCp: 10,
    brilliantHunt: true
  });
  assert.equal(sel.move, 'c2c3');
  assert.equal(sel.isBrilliantSetup, true);
  assert.equal(sel.architectPlan?.zeroLossGuaranteed, true);
  assert.equal(sel.architectPlan?.evalLossCp, 6);
  assert.ok(sel.architectPlan?.horizonMoves >= 6);
  assert.equal(sel.architectPlan?.plannedSacrifice?.inMoves, 6);
  assert.match(sel.reason, /10-Zug-Plan/);
});

test('v3.4: architectMode blockiert -18 cp Verlust und unsicheren eigenen König', () => {
  const startFen = 'r1bq1rk1/pppn1ppp/4p3/3pP3/3P4/5N2/PPP1BPPP/R1BQ1RK1 w - - 0 1';
  const longPv = [
    'c2c3', 'c7c5',
    'a2a3', 'a7a6',
    'h2h3', 'b7b6',
    'c1e3', 'c8b7',
    'f1e1', 'a8c8',
    'e2d3', 'c5c4',
    'd3h7', 'g8h8',
    'f3g5', 'g7g6',
    'd1g4'
  ];
  const quietBest = makeCand('b2b3', ['b2b3', 'c7c5', 'c2c3', 'a7a6'], { cp: 126, pvIdx: 1 });
  const tooCostlySac = makeCand('c2c3', longPv, { cp: 108, pvIdx: 2 });

  const rejectedLoss = selectBrilliantOrBest(startFen, [quietBest, tooCostlySac], {
    architectMode: true,
    architectMaxLossCp: 10,
    brilliantHunt: true
  });
  assert.equal(rejectedLoss.move, 'b2b3');
  assert.equal(rejectedLoss.architectPlan?.evalLossCp, 0);

  // Prüfe kingSafe Guard direkt über stark erhöhten gegnerischen Angriff auf eigenen König
  const exposedFen = '2r1q1k1/5ppp/8/8/6b1/5N2/5PPP/R2Q2K1 w - - 0 1';
  const exposedBest = makeCand('h2h3', ['h2h3', 'g4f3', 'd1f3', 'h7h6'], { cp: 50, pvIdx: 1 });
  const exposedBad = makeCand('g2g3', ['g2g3', 'e8e4', 'f3g5', 'e4f5', 'h2h4', 'c8c2'], { cp: 48, pvIdx: 2 });
  const exposedPlan = evaluateLongHorizonPlan(exposedFen, exposedBad, exposedBest, {
    maxMoves: 10,
    maxLossCp: 10,
    baselineOwnDanger: 0
  });
  assert.equal(exposedPlan.kingSafe, false);
  const guarded = selectBrilliantOrBest(exposedFen, [exposedBest, exposedBad], {
    architectMode: true,
    architectMaxLossCp: 10,
    brilliantHunt: true
  });
  assert.equal(guarded.move, 'h2h3');
});

test('HTTP-Server v3.4: analyze-stream architectMode, Cache-Trennung & /api/move style architect', async () => {
  const app = createAppServer({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 4,
    enablePrefetch: false
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  try {
    // 1. SSE ohne architectMode
    const normalText = await (await fetch(
      `${baseUrl}/api/analyze-stream?fen=${encodeURIComponent(FENS.startpos)}&depth=8&multiPV=4&architectMode=false`
    )).text();
    const normalDone = JSON.parse(normalText.split('event: done\ndata: ')[1].split('\n')[0]);
    assert.equal(normalDone.result?.architectPlan, null);

    // 2. SSE mit architectMode=true -> eigener Cache-Key & architectPlan gesetzt
    const archText = await (await fetch(
      `${baseUrl}/api/analyze-stream?fen=${encodeURIComponent(FENS.startpos)}&depth=8&multiPV=4&architectMode=true`
    )).text();
    const archDone = JSON.parse(archText.split('event: done\ndata: ')[1].split('\n')[0]);
    assert.equal(Boolean(archDone.result?.fromCache), false);
    assert.ok(archDone.result?.architectPlan);
    assert.equal(archDone.result.architectPlan.zeroLossGuaranteed, true);

    // 3. Zweiter Aufruf mit architectMode=true kommt aus Cache
    const archText2 = await (await fetch(
      `${baseUrl}/api/analyze-stream?fen=${encodeURIComponent(FENS.startpos)}&depth=8&multiPV=4&architectMode=true`
    )).text();
    const archDone2 = JSON.parse(archText2.split('event: done\ndata: ')[1].split('\n')[0]);
    assert.equal(archDone2.result?.fromCache, true);
    assert.ok(archDone2.result?.architectPlan);

    // 4. POST /api/move style=architect (Buchzug & Engine)
    const bookMove = await (await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.startpos, style: 'architect', useOpeningBook: true })
    })).json();
    assert.equal(bookMove.result?.isBook, true);

    const engMove = await (await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.startpos, style: 'architect', useOpeningBook: false, depth: 8, multiPV: 4 })
    })).json();
    assert.ok(engMove.result?.architectPlan);
    assert.equal(engMove.result.architectPlan.zeroLossGuaranteed, true);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

// Optionaler Integrationstest mit echter nativer Reckless-Binary
const nativeBinaryCandidate = resolveEnginePath();
const isRunnableOnThisPlatform =
  fs.existsSync(nativeBinaryCandidate) &&
  !(process.platform !== 'win32' && nativeBinaryCandidate.toLowerCase().endsWith('.exe'));

test(
  'Integrationstest mit nativer Reckless-Engine (ersticktes Matt)',
  { skip: !isRunnableOnThisPlatform && `Keine native Engine für ${process.platform} gefunden (${path.basename(nativeBinaryCandidate)})` },
  async () => {
    const res = await getBrilliantOrBestMove(FENS.smotheredMate, 14, 5);
    assert.equal(res.move, 'd5g8');
    assert.equal(res.isBrilliant, true);
  }
);
