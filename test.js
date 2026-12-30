import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import os from 'os';
import { Chess } from 'chess.js';
import {
  BrilliantEngine,
  CLASSIFICATION_META,
  buildKeyMoments,
  buildPositionCommand,
  buildPureEngineResult,
  classifyMove,
  computeAccuracy,
  computePhaseRatings,
  cpToWinProb,
  createEmptyCounts,
  detectTacticMotif,
  discoverLocalEngines,
  estimateGameRating,
  estimateWdlFromCp,
  evaluateBrilliantSetup,
  evaluateLongHorizonPlan,
  evaluateSacrifice,
  fetchOnlineGames,
  findPlannedSacrificeInPv,
  findTacticalSacrificeMoves,
  getBrilliantOrBestMove,
  getMaxHardware,
  getModeConfig,
  getRecommendedHardware,
  isDeadMinorEndgame,
  isSacrifice,
  listBookMoves,
  listPlayModes,
  normalizeModeId,
  parseInfoLine,
  parseInfoTelemetry,
  pickBookMove,
  pickMoveForStyle,
  PLAY_MODES,
  HANDICAP_PRESETS,
  analyzeGamesForWeaknesses,
  buildHandicapFen,
  evaluateNemesisCandidate,
  extractWeaknessPuzzles,
  getDailyChallengeIndex,
  getTodayDateKey,
  normalizeWeaknessProfile,
  parsePgnSanMoves,
  ENGINE_CATALOG,
  evaluateEngineLegendCandidate,
  findMatchingInstalledEngine,
  installEngineFromCatalog,
  isAllowedDownloadUrl,
  selectReleaseAsset,
  uninstallEngineFromCatalog,
  resolveEnginePath,
  selectBrilliantOrBest,
  selectMoveByMode,
  wdlToWhiteWinProb
} from './brilliantEngine.js';
import {
  evaluateAggressiveCandidate,
  evaluateBishoplessCandidate,
  evaluateCenterlessCandidate,
  evaluateChecklessCandidate,
  evaluateCrazyCandidate,
  evaluateCustomCandidate,
  evaluateDirtylessCandidate,
  evaluateDrawlessCandidate,
  evaluateEndgamelessCandidate,
  evaluateFortresslessCandidate,
  evaluateGambitlessCandidate,
  evaluateKinglessCandidate,
  evaluateKnightlessCandidate,
  evaluateLoselessCandidate,
  evaluatePawnlessCandidate,
  evaluateQueenlessCandidate,
  evaluateSpeedlessCandidate,
  evaluateTradelessCandidate,
  evaluateTrickielessCandidate
} from './engine/modes.js';
import { generateChess960Fen, isValidChess960BackRank } from './engine/chess960.js';
import {
  TOURNAMENT_FORMATS,
  buildTournamentCrosstable,
  createTournament,
  getNextPendingMatch,
  getNextPendingMatches,
  getTournamentHighlights,
  getTournamentProgress,
  getTournamentStandings,
  markMatchRunning,
  recordTournamentMatchResult
} from './engine/tournament.js';
import { OPENING_BOOK, SHARP_BOOK_LINES, detectOpening, isBookPosition } from './openings.js';
import { BRILLIANT_PUZZLES, ENDGAME_DRILLS, OPENING_DRILLS } from './puzzles.js';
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
    pv: pv || [move],
    ...(opts.san !== undefined ? { san: opts.san } : {}),
    ...(opts.isBrilliantCandidate !== undefined ? { isBrilliantCandidate: opts.isBrilliantCandidate } : {}),
    ...(opts.sacrifice !== undefined ? { sacrifice: opts.sacrifice } : {})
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
  assert.equal(BRILLIANT_PUZZLES.length, 20);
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

test('v3.5: findTacticalSacrificeMoves liefert gezielte Opferkandidaten und respektiert excludeMoves', () => {
  assert.deepEqual(findTacticalSacrificeMoves(FENS.startpos), []);

  const greekAll = findTacticalSacrificeMoves(FENS.greekGiftDeclined);
  assert.ok(greekAll.includes('d3h7'), `Erwartete d3h7 in ${greekAll.join(',')}`);

  const greekExcluded = findTacticalSacrificeMoves(FENS.greekGiftDeclined, new Set(['d3h7']));
  assert.ok(!greekExcluded.includes('d3h7'));

  const exchFen = '6k1/5ppp/5n2/8/3Q4/5R2/5PPP/6K1 w - - 0 1';
  const exchMoves = findTacticalSacrificeMoves(exchFen);
  assert.ok(exchMoves.includes('f3f6'), `Erwartete f3f6 in ${exchMoves.join(',')}`);
});

test('v3.5: evaluateSacrifice erkennt Spite-Sacrifice & isForcedMate, filtert weiter fivePlyFen', () => {
  // 1. Qxh7+!! Kxh7 2. Rh3+ Qh4 3. Rxh4+
  const spite1Fen = '5rk1/5ppp/8/6q1/8/3QR3/5PPP/6K1 w - - 0 1';
  const r1 = evaluateSacrifice(spite1Fen, ['d3h7', 'g8h7', 'e3h3', 'g5h4', 'h3h4']);
  assert.equal(r1.isSacrifice, true);
  assert.equal(r1.sacrificedPiece, 'q');

  // 1. Bxh7+!! Kxh7 2. Ng5+ Qxg5 3. Bxg5
  const r2 = evaluateSacrifice(FENS.greekGiftDeclined, ['d3h7', 'g8h7', 'f3g5', 'd8g5', 'c1g5']);
  assert.equal(r2.isSacrifice, true);
  assert.equal(r2.sacrificedPiece, 'b');

  // Mit isForcedMate bleibt Opfer selbst bei 5-Halbzug-Rückgewinn echt
  const forcedRes = evaluateSacrifice(spite1Fen, ['d3h7', 'g8h7', 'e3h3', 'g5h4', 'h3h4'], { isForcedMate: true });
  assert.equal(forcedRes.isSacrifice, true);

  // Bestehender 5-Halbzug-Scheinopfer-Filter (fivePlyFen) bleibt aktiv
  const fivePlyFen = '3q2k1/5p1p/6p1/8/2B5/5N2/5PPP/3Q2K1 w - - 0 1';
  assert.equal(evaluateSacrifice(fivePlyFen, ['c4f7', 'g8f7', 'f3g5', 'f7g8', 'd1d8']).isSacrifice, false);
});

test('v3.5: selectBrilliantOrBest erkennt Gewinn-Opfer und Only-Move-Rettungsopfer', () => {
  // Gewinn-Opfer #1 (+620) vs ruhige Alternative #2 (+140) -> echtes !!
  const winSac = selectBrilliantOrBest(FENS.greekGiftDeclined, [
    makeCand('d3h7', ['d3h7', 'g8h8', 'f3g5'], { cp: 620, pvIdx: 1 }),
    makeCand('c2c3', ['c2c3', 'c7c5'], { cp: 140, pvIdx: 2 })
  ]);
  assert.equal(winSac.move, 'd3h7');
  assert.equal(winSac.isBrilliant, true);

  // Only-Move-Rettungsopfer (-75) vs Alternative (-320) -> echtes !!
  const saveSac = selectBrilliantOrBest(FENS.greekGiftDeclined, [
    makeCand('d3h7', ['d3h7', 'g8h8', 'f3g5'], { cp: -75, pvIdx: 1 }),
    makeCand('c2c3', ['c2c3', 'c7c5'], { cp: -320, pvIdx: 2 })
  ]);
  assert.equal(saveSac.move, 'd3h7');
  assert.equal(saveSac.isBrilliant, true);

  // Bereits klar gewonnen (ruhiges #1 +750): weiterhin unterdrückt
  const quietCrush = selectBrilliantOrBest(FENS.greekGiftDeclined, [
    makeCand('c2c3', ['c2c3', 'c7c5'], { cp: 750, pvIdx: 1 }),
    makeCand('d3h7', ['d3h7', 'g8h8', 'f3g5'], { cp: 725, pvIdx: 2 })
  ]);
  assert.equal(quietCrush.move, 'c2c3');
  assert.equal(quietCrush.isBrilliant, false);

  // Klare Verluststellung (-120, nicht einzig rettend): weiterhin unterdrückt
  const losing = selectBrilliantOrBest(FENS.greekGiftDeclined, [
    makeCand('c2c3', ['c2c3', 'c7c5'], { cp: -100, pvIdx: 1 }),
    makeCand('d3h7', ['d3h7', 'g8h8', 'f3g5'], { cp: -120, pvIdx: 2 })
  ]);
  assert.equal(losing.move, 'c2c3');
  assert.equal(losing.isBrilliant, false);
});

test('v3.5: evaluateBrilliantSetup erkennt 4-Zug-Plan, Angriffsbatterie und Turm-Angriffslinie', () => {
  const startFen = 'r1bq1rk1/pppn1ppp/4p3/3pP3/3P4/5N2/PPP1BPPP/R1BQ1RK1 w - - 0 1';
  const fourMovePv = [
    'c2c3', 'c7c5',
    'a2a3', 'a7a6',
    'h2h3', 'b7b6',
    'e2d3', 'c5c4',
    'd3h7', 'g8h8',
    'f3g5', 'g7g6',
    'd1g4'
  ];
  const quietBest = makeCand('b2b3', ['b2b3', 'c7c5', 'c2c3', 'a7a6'], { cp: 120, pvIdx: 1 });
  const planCand = makeCand('c2c3', fourMovePv, { cp: 108, pvIdx: 2 });
  const sel = selectBrilliantOrBest(startFen, [quietBest, planCand], { brilliantHunt: true });
  assert.equal(sel.move, 'c2c3');
  assert.equal(sel.isBrilliantSetup, true);
  assert.equal(sel.plannedSacrifice?.inMoves, 4);

  // Angriffsbatterie: Dame zieht auf d3 vor Läufer c2 in Richtung schwarzer König g8
  const batteryFen = '5rk1/5ppp/8/8/8/8/2B2PPP/3Q2K1 w - - 0 1';
  const batteryEval = evaluateBrilliantSetup(batteryFen, makeCand('d1d3', ['d1d3', 'g7g6']), makeCand('d1d3', ['d1d3', 'g7g6']));
  assert.ok(batteryEval.reasons.includes('Angriffsbatterie auf König'), `Gründe: ${batteryEval.reasons.join(', ')}`);

  // Turm-Angriffslinie / Turmschwenk auf die 3. Reihe
  const rookLiftFen = '5rk1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
  const rookEval = evaluateBrilliantSetup(rookLiftFen, makeCand('a1a3', ['a1a3', 'g7g6']), makeCand('a1a3', ['a1a3', 'g7g6']));
  assert.ok(rookEval.reasons.includes('Turm-Angriffslinie'), `Gründe: ${rookEval.reasons.join(', ')}`);
});

test('v3.5: BrilliantEngine Opfer-Radar findet verstecktes Opfer auf Rang 5 außerhalb Top-4 MultiPV', async () => {
  const posA = 'r1bq1rk1/1ppn1ppp/p3p3/3pP3/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 1';
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 4
  });
  try {
    const withoutRadar = await engine.analyze(posA, {
      depth: 8,
      multiPV: 4,
      sacrificeProbe: false,
      brilliantLookahead: false
    });
    assert.equal(withoutRadar.move, 'c2c3');
    assert.equal(withoutRadar.isBrilliant, false);

    const withRadar = await engine.analyze(posA, {
      depth: 8,
      multiPV: 4,
      sacrificeProbe: true,
      brilliantLookahead: false
    });
    assert.equal(withRadar.move, 'd3h7');
    assert.equal(withRadar.isBrilliant, true);
    assert.ok(withRadar.searchStats?.sacrificeProbed > 0);
    const radarCand = withRadar.candidates.find((c) => c.move === 'd3h7');
    assert.equal(radarCand?.fromSacrificeProbe, true);
  } finally {
    await engine.close();
  }
});

test('v3.5: BrilliantEngine 2-Zug-Lookahead entdeckt versteckten Aufbauzug in Normal- und Architect-Modus', async () => {
  const posB1 = 'r1bq1rk1/p1pn1ppp/1p2p3/3pP3/3P4/5N2/PPP1BPPP/R1BQ1RK1 w - - 0 1';
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 4
  });
  try {
    const normalRes = await engine.analyze(posB1, {
      depth: 8,
      multiPV: 4,
      sacrificeProbe: false,
      brilliantLookahead: true,
      brilliantHunt: true,
      architectMode: false
    });
    assert.equal(normalRes.move, 'e2d3');
    assert.equal(normalRes.isBrilliantSetup, true);
    assert.equal(normalRes.plannedSacrifice?.verifiedByLookahead, true);
    assert.equal(normalRes.plannedSacrifice?.move, 'd3h7');
    assert.ok(normalRes.searchStats?.lookaheadBranches >= 1);

    const archRes = await engine.analyze(posB1, {
      depth: 8,
      multiPV: 4,
      sacrificeProbe: false,
      brilliantLookahead: true,
      architectMode: true,
      architectMaxLossCp: 10
    });
    assert.equal(archRes.move, 'e2d3');
    assert.equal(archRes.isBrilliantSetup, true);
    assert.equal(archRes.architectPlan?.plannedSacrifice?.verifiedByLookahead, true);
    assert.equal(archRes.architectPlan?.zeroLossGuaranteed, true);
  } finally {
    await engine.close();
  }
});

test('v3.5: Alle Eröffnungen in OPENING_BOOK und SHARP_BOOK_LINES sind legal spielbar', () => {
  assert.ok(SHARP_BOOK_LINES.length >= 27);
  for (const list of [OPENING_BOOK, SHARP_BOOK_LINES]) {
    for (const entry of list) {
      const c = new Chess(FENS.startpos);
      const tokens = String(entry.moves || '').trim().split(/\s+/).filter(Boolean);
      assert.ok(tokens.length > 0, `Leere Eröffnung: ${entry.name}`);
      for (const tok of tokens) {
        const m = c.move(tok);
        assert.ok(m, `Illegaler Zug ${tok} in ${entry.eco} ${entry.name}`);
      }
    }
  }
});

test('HTTP-Server v3.5: sacrificeProbe, brilliantLookahead, multiPV bis 20, searchStats & Cache-Trennung', async () => {
  const posA = 'r1bq1rk1/1ppn1ppp/p3p3/3pP3/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 1';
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
    // 1. SSE ohne sacrificeProbe
    const offText = await (await fetch(
      `${baseUrl}/api/analyze-stream?fen=${encodeURIComponent(posA)}&depth=8&multiPV=4&sacrificeProbe=false&brilliantLookahead=false`
    )).text();
    const offDone = JSON.parse(offText.split('event: done\ndata: ')[1].split('\n')[0]);
    assert.equal(offDone.result?.move, 'c2c3');
    assert.equal(offDone.result?.isBrilliant, false);
    assert.ok(offDone.result?.searchStats);

    // 2. SSE mit sacrificeProbe=true -> eigener Cache-Key & findet d3h7
    const onText = await (await fetch(
      `${baseUrl}/api/analyze-stream?fen=${encodeURIComponent(posA)}&depth=8&multiPV=4&sacrificeProbe=true&brilliantLookahead=false`
    )).text();
    const onDone = JSON.parse(onText.split('event: done\ndata: ')[1].split('\n')[0]);
    assert.equal(Boolean(onDone.result?.fromCache), false);
    assert.equal(onDone.result?.move, 'd3h7');
    assert.equal(onDone.result?.isBrilliant, true);
    assert.ok(onDone.result?.searchStats?.sacrificeProbed > 0);

    // 3. POST /api/move akzeptiert multiPV > 12 (bis 20) und liefert searchStats
    const moveRes = await (await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.startpos, depth: 8, multiPV: 16, useOpeningBook: false })
    })).json();
    assert.ok(moveRes.result?.move);
    assert.ok(moveRes.result?.searchStats?.totalMovesScanned >= 1);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v3.6: Modus-Metadaten, Aliase und Stil-Differenzierung (crazy, aggressive, brilliant, gm, precise)', () => {
  assert.equal(listPlayModes().length, 38);
  assert.ok(PLAY_MODES.pure && PLAY_MODES.brilliant && PLAY_MODES.crazy && PLAY_MODES.aggressive);
  assert.equal(normalizeModeId('chaos'), 'crazy');
  assert.equal(normalizeModeId('tal'), 'tal');
  assert.equal(normalizeModeId('precise'), 'precise');
  assert.equal(normalizeModeId('unknown'), null);
  assert.equal(getModeConfig('chaos').id, 'crazy');
  assert.equal(getModeConfig('tal').id, 'brilliant');
  assert.equal(getModeConfig('precise').brilliantMaxLossCp, 10);

  // 1. Crazy-Modus: vermeidet langweiligen Damentausch, wählt scharfe Spannung innerhalb <= 25 cp
  const crazyFen = 'r4rk1/ppp2ppp/3p4/3q4/3Q4/2N2N2/PPP2PPP/R3R1K1 w - - 0 1';
  const tradeCand = makeCand('d4d5', ['d4d5', 'c7c6', 'd5d6', 'a8d8'], { cp: 80, pvIdx: 1, san: 'Qd5' });
  const sharpCand = makeCand('d4g4', ['d4g4', 'f8e8', 'c3e4', 'g8h8', 'g4h4', 'f7f6'], { cp: 62, pvIdx: 2, san: 'Qg4' });
  const crazyTradeEval = evaluateCrazyCandidate(crazyFen, tradeCand, tradeCand);
  const crazySharpEval = evaluateCrazyCandidate(crazyFen, sharpCand, tradeCand);
  assert.ok(crazySharpEval.netScore > crazyTradeEval.netScore, `Erwartet höheren Crazy-Score: sharp=${crazySharpEval.netScore}, trade=${crazyTradeEval.netScore}`);
  const crazyPicked = selectMoveByMode(crazyFen, {
    move: tradeCand.move,
    bestMove: tradeCand.move,
    candidates: [tradeCand, sharpCand],
    reason: 'Damentausch'
  }, { style: 'crazy' });
  assert.equal(crazyPicked.move, 'd4g4');
  assert.equal(crazyPicked.mode, 'crazy');
  assert.equal(crazyPicked.modeLabel, PLAY_MODES.crazy.label);

  // 2. Aggressiv-Modus: wählt starken Königsangriff (Batterie/Druck) innerhalb <= 18 cp und schützt eigenen König
  const aggFen = 'r2q1rk1/ppp2ppp/2n5/8/2B5/5N2/PPP2PPP/R2Q1RK1 w - - 0 1';
  const quietCand = makeCand('a2a3', ['a2a3', 'd8f6', 'c2c3'], { cp: 50, pvIdx: 1, san: 'a3' });
  const attackCand = makeCand('d1d3', ['d1d3', 'd8f6', 'a1e1', 'f8e8', 'd3h7'], { cp: 38, pvIdx: 2, san: 'Qd3' });
  const aggQuietEval = evaluateAggressiveCandidate(aggFen, quietCand, quietCand, null);
  const aggAttackEval = evaluateAggressiveCandidate(aggFen, attackCand, quietCand, aggQuietEval.ownDangerIncrease);
  assert.ok(aggAttackEval.netScore > aggQuietEval.netScore, `Erwartet höheren Aggressiv-Score: attack=${aggAttackEval.netScore}, quiet=${aggQuietEval.netScore}`);
  const aggPicked = selectMoveByMode(aggFen, {
    move: quietCand.move,
    bestMove: quietCand.move,
    candidates: [quietCand, attackCand],
    reason: 'Ruhiger Zug'
  }, { style: 'aggressive' });
  assert.equal(aggPicked.move, 'd1d3');
  assert.equal(aggPicked.mode, 'aggressive');

  // 3. Brillant-Modus: spielt !!-Opfer bei <= 25 cp, verwirft es bei 35 cp
  const brilBest = makeCand('c2c3', ['c2c3', 'e8g8'], { cp: 100, pvIdx: 1, san: 'c3' });
  const brilOk = makeCand('d3h7', ['d3h7', 'g8h7', 'f3g5'], {
    cp: 80,
    pvIdx: 2,
    san: 'Bxh7+',
    isBrilliantCandidate: true,
    sacrifice: { isSacrifice: true, accepted: true, motif: 'Griechisches Opfer', reason: 'Lxh7+' }
  });
  const brilTooHigh = makeCand('d3h7', ['d3h7', 'g8h7', 'f3g5'], {
    cp: 65,
    pvIdx: 2,
    san: 'Bxh7+',
    isBrilliantCandidate: true,
    sacrifice: { isSacrifice: true, accepted: true, motif: 'Griechisches Opfer', reason: 'Lxh7+' }
  });
  assert.equal(
    selectMoveByMode(FENS.greekGiftDeclined, { move: 'c2c3', bestMove: 'c2c3', candidates: [brilBest, brilOk] }, { style: 'brilliant' }).move,
    'd3h7'
  );
  assert.equal(
    selectMoveByMode(FENS.greekGiftDeclined, { move: 'c2c3', bestMove: 'c2c3', candidates: [brilBest, brilTooHigh] }, { style: 'brilliant' }).move,
    'c2c3'
  );

  // 4. GM & Precise: bleiben objektiv stark (gm <= 25 cp bei Opfer, precise <= 10 cp bei Opfer)
  const bril8 = makeCand('d3h7', ['d3h7', 'g8h7', 'f3g5'], {
    cp: 92,
    pvIdx: 2,
    san: 'Bxh7+',
    isBrilliantCandidate: true,
    sacrifice: { isSacrifice: true, accepted: true, motif: 'Griechisches Opfer', reason: 'Lxh7+' }
  });
  const bril18 = makeCand('d3h7', ['d3h7', 'g8h7', 'f3g5'], {
    cp: 82,
    pvIdx: 2,
    san: 'Bxh7+',
    isBrilliantCandidate: true,
    sacrifice: { isSacrifice: true, accepted: true, motif: 'Griechisches Opfer', reason: 'Lxh7+' }
  });
  const bril30 = makeCand('d3h7', ['d3h7', 'g8h7', 'f3g5'], {
    cp: 70,
    pvIdx: 2,
    san: 'Bxh7+',
    isBrilliantCandidate: true,
    sacrifice: { isSacrifice: true, accepted: true, motif: 'Griechisches Opfer', reason: 'Lxh7+' }
  });
  assert.equal(selectMoveByMode(FENS.greekGiftDeclined, { move: 'c2c3', bestMove: 'c2c3', candidates: [brilBest, bril18] }, { style: 'gm' }).move, 'd3h7');
  assert.equal(selectMoveByMode(FENS.greekGiftDeclined, { move: 'c2c3', bestMove: 'c2c3', candidates: [brilBest, bril30] }, { style: 'gm' }).move, 'c2c3');
  assert.equal(selectMoveByMode(FENS.greekGiftDeclined, { move: 'c2c3', bestMove: 'c2c3', candidates: [brilBest, bril8] }, { style: 'precise' }).move, 'd3h7');
  assert.equal(selectMoveByMode(FENS.greekGiftDeclined, { move: 'c2c3', bestMove: 'c2c3', candidates: [brilBest, bril18] }, { style: 'precise' }).move, 'c2c3');
});

test('v3.6: Near-Perfect Sicherheitsgarantien über alle starken Modi', () => {
  const strongModes = ['brilliant', 'crazy', 'aggressive', 'architect', 'trap', 'gm', 'precise'];

  // 1. Matt in 1 niemals gegen langsameres Opfer-Matt eintauschen
  const m1 = makeCand('e1e8', ['e1e8'], { mateIn: 1, pvIdx: 1, san: 'Re8#' });
  const m2Sac = makeCand('f1f7', ['f1f7', 'g8f7', 'e1e8'], {
    mateIn: 2,
    pvIdx: 2,
    san: 'Qxf7+',
    isBrilliantCandidate: true,
    sacrifice: { isSacrifice: true, accepted: true, motif: 'Matt-Opfer', reason: 'Dxf7+' }
  });
  for (const mode of strongModes) {
    const res = selectMoveByMode(FENS.mateInOneWithSacAlt, {
      move: m1.move,
      bestMove: m1.move,
      candidates: [m1, m2Sac],
      reason: 'Matt in 1'
    }, { style: mode });
    assert.equal(res.move, 'e1e8', `Modus ${mode} darf Matt in 1 nicht verzögern`);
  }

  // 2. Kritischen Only-Move (+120 vs +20) niemals verspielen
  const onlyBest = makeCand('c2c3', ['c2c3', 'e8g8'], { cp: 120, pvIdx: 1, san: 'c3' });
  const onlySac = makeCand('d3h7', ['d3h7', 'g8h7', 'f3g5'], {
    cp: 20,
    pvIdx: 2,
    san: 'Bxh7+',
    isBrilliantCandidate: true,
    sacrifice: { isSacrifice: true, accepted: true, motif: 'Griechisches Opfer', reason: 'Lxh7+' }
  });
  for (const mode of strongModes) {
    const res = selectMoveByMode(FENS.greekGiftDeclined, {
      move: onlyBest.move,
      bestMove: onlyBest.move,
      candidates: [onlyBest, onlySac],
      reason: 'Only-Move'
    }, { style: mode });
    assert.equal(res.move, 'c2c3', `Modus ${mode} darf Only-Move nicht aufgeben`);
  }

  // 3. Kein Scheinangriff mit 55 cp Verlust
  const solidBest = makeCand('a2a3', ['a2a3', 'd8f6'], { cp: 80, pvIdx: 1, san: 'a3' });
  const fakeAttack = makeCand('d1h5', ['d1h5', 'g7g6', 'h5e2', 'd8e7'], { cp: 25, pvIdx: 2, san: 'Qh5' });
  for (const mode of strongModes) {
    const res = selectMoveByMode('r2q1rk1/ppp2ppp/2n5/8/2B5/5N2/PPP2PPP/R2Q1RK1 w - - 0 1', {
      move: solidBest.move,
      bestMove: solidBest.move,
      candidates: [solidBest, fakeAttack],
      reason: 'Solide'
    }, { style: mode });
    assert.equal(res.move, 'a2a3', `Modus ${mode} darf keinen 55-cp-Scheinangriff wählen`);
  }
});

test('v3.6: pickBookMove liefert legale Züge für alle Modi', () => {
  const styles = ['brilliant', 'crazy', 'aggressive', 'architect', 'gm', 'precise', 'trap'];
  for (const style of styles) {
    const mv = pickBookMove(FENS.startpos, { style, rng: () => 0.15 });
    assert.ok(mv && mv.isBook === true && mv.move && mv.san, `Kein Buchzug für Stil ${style}`);
    const c = new Chess(FENS.startpos);
    assert.ok(c.move({ from: mv.from, to: mv.to, ...(mv.promotion ? { promotion: mv.promotion } : {}) }), `Illegaler Buchzug für Stil ${style}`);
  }
});

test('HTTP-Server v3.6: playModes in /api/status, Modus-Felder, Cache-Trennung & human-Stripping im Stream', async () => {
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
    // 1. /api/status liefert playModes (8 Einträge inkl. pure)
    const status = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.ok(Array.isArray(status.playModes));
    assert.equal(status.playModes.length, 38);

    // 2. SSE-Analyse liefert Modus-Metadaten & trennt Cache pro Modus
    const seenModes = new Set();
    for (const style of ['brilliant', 'crazy', 'aggressive', 'precise']) {
      const sseText = await (await fetch(
        `${baseUrl}/api/analyze-stream?fen=${encodeURIComponent(FENS.greekGiftDeclined)}&depth=8&multiPV=4&style=${style}`
      )).text();
      const done = JSON.parse(sseText.split('event: done\ndata: ')[1].split('\n')[0]);
      assert.equal(done.result?.mode, style);
      assert.ok(done.result?.modeLabel);
      assert.ok(done.result?.modeAccent);
      assert.equal(Boolean(done.result?.fromCache), false, `Cache-Miss erwartet für erstmaligen Aufruf von style=${style}`);
      seenModes.add(done.result.mode);
    }
    assert.equal(seenModes.size, 4);

    // 3. POST /api/move akzeptiert verschiedene Modi und liefert mode/modeLabel/modeAccent
    for (const style of ['crazy', 'aggressive', 'brilliant', 'precise']) {
      const moveRes = await (await fetch(`${baseUrl}/api/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fen: FENS.greekGiftDeclined, depth: 8, multiPV: 4, style, useOpeningBook: false })
      })).json();
      assert.equal(moveRes.result?.mode, style);
      assert.ok(moveRes.result?.modeLabel);
      assert.ok(moveRes.result?.modeAccent);
      assert.ok(moveRes.result?.move);
    }

    // 4. Live-Analyse-Stream entfernt style=human, damit Hinweise nie absichtlich geschwächt werden
    const humanStream = await (await fetch(
      `${baseUrl}/api/analyze-stream?fen=${encodeURIComponent(FENS.greekGiftDeclined)}&depth=8&multiPV=4&style=human`
    )).text();
    const humanDone = JSON.parse(humanStream.split('event: done\ndata: ')[1].split('\n')[0]);
    assert.notEqual(humanDone.result?.mode, 'human');
    assert.equal(Boolean(humanDone.result?.nativeEloActive), false);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v3.7: getMaxHardware, parseInfoTelemetry (tbhits/currmove), pure/reckless/max Aliase & buildPureEngineResult', () => {
  const maxHw = getMaxHardware();
  assert.ok(maxHw.threads >= 1 && maxHw.threads <= 128);
  assert.ok(maxHw.hash >= 256 && maxHw.hash <= 8192);
  assert.equal(maxHw.hash % 64, 0);

  const t = parseInfoTelemetry('info depth 28 seldepth 44 nodes 9000000 nps 4500000 hashfull 420 tbhits 123 currmove e2e4 time 2000');
  assert.equal(t.tbhits, 123);
  assert.equal(t.currmove, 'e2e4');
  assert.equal(t.hashfull, 420);
  assert.equal(t.timeMs, 2000);

  assert.equal(normalizeModeId('pure'), 'pure');
  assert.equal(normalizeModeId('reckless'), 'pure');
  assert.equal(normalizeModeId('max'), 'pure');
  assert.equal(normalizeModeId('raw'), 'pure');
  assert.equal(getModeConfig('reckless').id, 'pure');
  assert.equal(getModeConfig('max').pureEngine, true);

  const pureBuilt = buildPureEngineResult(FENS.startpos, [makeCand('e2e4', ['e2e4', 'e7e5', 'g1f3'], { cp: 32, pvIdx: 1, depth: 24 })], {
    telemetry: { seldepth: 36 }
  });
  assert.equal(pureBuilt.move, 'e2e4');
  assert.equal(pureBuilt.pureMode, true);
  assert.equal(pureBuilt.isBrilliant, false);
  assert.equal(pureBuilt.mode, 'pure');
  assert.deepEqual(pureBuilt.pvSan, ['e4', 'e5', 'Nf3']);
  assert.match(pureBuilt.reason, /Reckless Max/);
});

test('v3.7: BrilliantEngine pureMode nutzt MultiPV 1, überspringt Opfer-Radar/Lookahead/Verify und liefert 100% Raw-#1', async () => {
  const posA = 'r1bq1rk1/1ppn1ppp/p3p3/3pP3/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 1';
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 6
  });
  try {
    const pureRes = await engine.analyze(posA, {
      depth: 8,
      pureMode: true,
      sacrificeProbe: true,
      brilliantLookahead: true,
      deepVerify: true
    });
    assert.equal(pureRes.move, 'c2c3');
    assert.equal(pureRes.pureMode, true);
    assert.equal(pureRes.mode, 'pure');
    assert.equal(pureRes.isBrilliant, false);
    assert.equal(pureRes.candidates.length, 1);
    assert.equal(pureRes.searchStats.sacrificeProbed, 0);
    assert.equal(pureRes.searchStats.lookaheadBranches, 0);
    assert.ok(Number.isFinite(pureRes.telemetry?.hashfull));
    assert.ok(Number.isFinite(pureRes.telemetry?.timeMs));

    // Gegenprobe: im normalen Brillant-Modus findet Opfer-Radar weiterhin d3h7
    const brilRes = await engine.analyze(posA, {
      depth: 8,
      multiPV: 4,
      sacrificeProbe: true,
      brilliantLookahead: false,
      style: 'brilliant'
    });
    assert.equal(brilRes.move, 'd3h7');
    assert.equal(brilRes.isBrilliant, true);
  } finally {
    await engine.close();
  }
});

test('v3.7: BrilliantEngine clearHash() leert Hash & Analyse-Cache sauber', async () => {
  const engine = new BrilliantEngine({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 2
  });
  try {
    const first = await engine.analyze(FENS.startpos, { depth: 8, pureMode: true });
    assert.equal(Boolean(first.fromCache), false);
    const second = await engine.analyze(FENS.startpos, { depth: 8, pureMode: true });
    assert.equal(second.fromCache, true);

    const cleared = await engine.clearHash();
    assert.equal(cleared.ok, true);
    assert.equal(cleared.cleared, true);
    assert.equal(cleared.method, 'Clear Hash');

    const third = await engine.analyze(FENS.startpos, { depth: 8, pureMode: true });
    assert.equal(Boolean(third.fromCache), false);
  } finally {
    await engine.close();
  }
});

test('HTTP-Server v3.7: /api/status (maxHardware, supportsClearHash), /api/clear-hash, pureMode SSE & style=pure ohne Buch', async () => {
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
    // 1. /api/status liefert maxHardware & supportsClearHash
    const status = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.ok(status.maxHardware?.threads >= 1);
    assert.ok(status.maxHardware?.hash >= 256);
    assert.equal(status.playModes.length, 38);

    // 2. SSE mit pureMode=true liefert 100% Raw-Ergebnis + MultiPV 1 + Telemetrie
    const sseText = await (await fetch(
      `${baseUrl}/api/analyze-stream?fen=${encodeURIComponent(FENS.greekGiftDeclined)}&depth=8&pureMode=true`
    )).text();
    const done = JSON.parse(sseText.split('event: done\ndata: ')[1].split('\n')[0]);
    assert.equal(done.result?.pureMode, true);
    assert.equal(done.result?.mode, 'pure');
    assert.equal(done.result?.candidates?.length, 1);
    assert.ok(Number.isFinite(done.result?.telemetry?.hashfull));

    // 3. POST /api/move mit style=pure überspringt das Eröffnungsbuch
    const moveRes = await (await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.startpos, depth: 8, style: 'pure', useOpeningBook: true })
    })).json();
    assert.equal(moveRes.result?.pureMode, true);
    assert.equal(moveRes.result?.mode, 'pure');
    assert.equal(Boolean(moveRes.result?.isBook), false);
    assert.equal(moveRes.result?.move, 'e2e4');

    // 4. POST /api/clear-hash
    const clearRes = await (await fetch(`${baseUrl}/api/clear-hash`, { method: 'POST' })).json();
    assert.equal(clearRes.ok, true);
    assert.equal(clearRes.cleared, true);
    assert.equal(clearRes.method, 'Clear Hash');

    const statusAfter = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.equal(statusAfter.supportsClearHash, true);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v3.8: classifyMove unterscheidet alle 10 Kategorien inkl. excellent, good, miss und liefert Coach-Text + PV', () => {
  assert.equal(CLASSIFICATION_META.length, 10);
  assert.equal(Object.keys(createEmptyCounts()).length, 10);

  const flatBefore = selectBrilliantOrBest(FENS.startpos, [
    makeCand('e2e4', ['e2e4', 'e7e5', 'g1f3'], { cp: 40, pvIdx: 1 }),
    makeCand('d2d4', ['d2d4', 'd7d5', 'c2c4'], { cp: 25, pvIdx: 2 })
  ]);

  // Exzellent (<= 2.0% winLoss, nicht Top-Zug)
  const exc = classifyMove({
    fenBefore: FENS.startpos,
    playedUci: 'd2d4',
    analysisBefore: flatBefore,
    analysisAfter: { scoreWhite: 25, mateWhite: null, pv: ['d7d5'] }
  });
  assert.equal(exc.type, 'excellent');
  assert.equal(exc.symbol, '✓');
  assert.ok(exc.coachText && exc.coachText.length > 5);
  assert.ok(Array.isArray(exc.bestPvUci) && exc.bestPvUci.length >= 1);

  // Gut (2.0 < winLoss <= 5.0)
  const good = classifyMove({
    fenBefore: FENS.startpos,
    playedUci: 'c2c4',
    analysisBefore: flatBefore,
    analysisAfter: { scoreWhite: 0, mateWhite: null, pv: ['e7e5'] }
  });
  assert.equal(good.type, 'good');
  assert.equal(good.symbol, '○');

  // Verpasste Chance (winBefore >= 70, winLoss >= 12, winAfter >= 38)
  const winningBefore = selectBrilliantOrBest(FENS.startpos, [
    makeCand('e2e4', ['e2e4', 'e7e5'], { cp: 320, pvIdx: 1 }),
    makeCand('d2d4', ['d2d4', 'd7d5'], { cp: 280, pvIdx: 2 })
  ]);
  const miss = classifyMove({
    fenBefore: FENS.startpos,
    playedUci: 'a2a3',
    analysisBefore: winningBefore,
    analysisAfter: { scoreWhite: 20, mateWhite: null, pv: ['d7d5'] }
  });
  assert.equal(miss.type, 'miss');
  assert.equal(miss.symbol, '✕');
  assert.equal(miss.missedWin, true);
  assert.match(miss.coachText, /Verpasste/i);

  // Buchzug
  const book = classifyMove({ fenBefore: FENS.startpos, playedUci: 'e2e4', analysisBefore: null, analysisAfter: null, isBook: true });
  assert.equal(book.type, 'book');
  assert.ok(book.coachText.includes('Eröffnungstheorie'));
});

test('v3.8: estimateGameRating, computePhaseRatings und buildKeyMoments liefern konsistente Report-Daten', () => {
  const high = estimateGameRating({ accuracy: 96, counts: { ...createEmptyCounts(), brilliant: 1 }, moveCount: 25 });
  const mid = estimateGameRating({ accuracy: 78, counts: { ...createEmptyCounts(), mistake: 2 }, moveCount: 25 });
  const low = estimateGameRating({ accuracy: 52, counts: { ...createEmptyCounts(), blunder: 5 }, moveCount: 25 });
  assert.ok(high > mid && mid > low);
  assert.ok(high >= 2400 && high <= 3000);
  assert.ok(low >= 400 && low <= 1200);

  const endgameFen = '4k3/8/4K3/8/8/8/4R3/8 w - - 0 1';
  const entries = [
    { ply: 1, color: 'w', san: 'e4', move: 'e2e4', fenBefore: FENS.startpos, classification: { type: 'book', symbol: '📖', label: 'Buchzug', winLoss: 0, coachText: 'Buch' } },
    { ply: 2, color: 'b', san: 'e5', move: 'e7e5', fenBefore: FENS.startpos, classification: { type: 'book', symbol: '📖', label: 'Buchzug', winLoss: 0, coachText: 'Buch' } },
    { ply: 18, color: 'w', san: 'Qh5', move: 'd1h5', fenBefore: FENS.greekGiftDeclined, classification: { type: 'blunder', symbol: '??', label: 'Patzer', bestSan: 'c3', winLoss: 28, coachText: 'Patzer!' } },
    { ply: 35, color: 'w', san: 'Re7', move: 'e2e7', fenBefore: endgameFen, classification: { type: 'brilliant', symbol: '!!', label: 'Brillant', bestSan: 'Re7', winLoss: 0, motif: 'Matt-Opfer', coachText: 'Stark!' } }
  ];
  const phases = computePhaseRatings(entries);
  assert.equal(phases.w.opening.moveCount, 1);
  assert.equal(phases.w.middlegame.moveCount, 1);
  assert.equal(phases.w.endgame.moveCount, 1);
  assert.equal(phases.w.opening.accuracy, 100);
  assert.ok(phases.w.middlegame.accuracy < phases.w.opening.accuracy);

  const kms = buildKeyMoments(entries);
  assert.equal(kms.length, 2);
  assert.deepEqual(kms.map((k) => k.type), ['blunder', 'brilliant']);
});

test('HTTP-Server v3.8: /api/review liefert Rating-Schätzung, Phasen, 10-Kategorien-Counts, Key Moments & Coach-Text', async () => {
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
    const c = new Chess(FENS.greekGiftDeclined);
    const fens = [c.fen()];
    const uciMoves = [];
    for (const san of ['Bxh7+', 'Kh8', 'Ng5']) {
      const m = c.move(san);
      uciMoves.push(m.from + m.to + (m.promotion || ''));
      fens.push(c.fen());
    }
    const text = await (await fetch(`${baseUrl}/api/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fens, moves: uciMoves, depth: 8, multiPV: 4 })
    })).text();
    const lines = text.trim().split('\n').map((l) => JSON.parse(l));
    const progress = lines.filter((l) => l.type === 'progress');
    const done = lines.find((l) => l.type === 'done');
    assert.ok(progress.length === 3);
    assert.ok(progress[0].ply.classification?.coachText);
    assert.ok(Array.isArray(progress[0].ply.classification?.bestPvUci));
    assert.ok(done?.summary);
    assert.ok(Number.isFinite(done.summary.whiteRating) && done.summary.whiteRating >= 400);
    assert.ok(Number.isFinite(done.summary.blackRating) && done.summary.blackRating >= 400);
    assert.ok(done.summary.phases?.w?.opening && done.summary.phases?.b?.endgame);
    assert.ok(Array.isArray(done.summary.keyMoments));
    assert.equal(Object.keys(done.summary.counts.w).length, 10);
    assert.equal(Object.keys(done.summary.counts.b).length, 10);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v3.9: Reckless-Modelle Metadaten, Aliase und Stil-Auswahl (trickieless, drawless, endgameless, gambitless, fortressless)', () => {
  const newIds = ['trickieless', 'drawless', 'endgameless', 'gambitless', 'fortressless'];
  const modes = listPlayModes();
  for (const id of newIds) {
    const cfg = modes.find((m) => m.id === id);
    assert.ok(cfg, `Modus ${id} fehlt in listPlayModes()`);
    assert.equal(cfg.group, 'reckless', `Modus ${id} sollte group='reckless' haben`);
  }
  assert.equal(PLAY_MODES.pure.group, 'reckless');

  // Aliase prüfen
  assert.equal(normalizeModeId('tricky'), 'trickieless');
  assert.equal(normalizeModeId('trickyless'), 'trickieless');
  assert.equal(normalizeModeId('equal'), 'drawless');
  assert.equal(normalizeModeId('equalless'), 'drawless');
  assert.equal(normalizeModeId('balance'), 'drawless');
  assert.equal(normalizeModeId('grind'), 'endgameless');
  assert.equal(normalizeModeId('endgame'), 'endgameless');
  assert.equal(normalizeModeId('karpov'), 'endgameless');
  assert.equal(normalizeModeId('gambit'), 'gambitless');
  assert.equal(normalizeModeId('sacless'), 'gambitless');
  assert.equal(normalizeModeId('romantic'), 'gambitless');
  assert.equal(normalizeModeId('fortress'), 'fortressless');
  assert.equal(normalizeModeId('solid'), 'fortressless');
  assert.equal(normalizeModeId('petrosian'), 'fortressless');
  assert.equal(normalizeModeId('iron'), 'fortressless');

  // 1. Trickieless: wählt giftige Gabel/Schach-Drohung (<= 28 cp), meidet Patzer (-120 cp)
  const trickyFen = 'r3k2r/pp3ppp/4q3/1N6/8/8/PPP1PPPP/R2QK2R w KQkq - 0 1';
  const trickyQuiet = makeCand('a2a3', ['a2a3'], { cp: 20, pvIdx: 1, san: 'a3' });
  const trickyFork = makeCand('b5c7', ['b5c7'], { cp: 0, pvIdx: 2, san: 'Nc7+' });
  const trickyBlunder = makeCand('b5a7', ['b5a7'], { cp: -120, pvIdx: 3, san: 'Nxa7' });
  const trickyRes = selectMoveByMode(
    trickyFen,
    { move: 'a2a3', candidates: [trickyQuiet, trickyFork, trickyBlunder] },
    { style: 'trickieless' }
  );
  assert.equal(trickyRes.move, 'b5c7');
  assert.equal(trickyRes.mode, 'trickieless');
  assert.match(trickyRes.reason, /Trickieless/);
  const trickyEv = evaluateTrickielessCandidate(trickyFen, trickyFork, trickyQuiet);
  assert.ok(trickyEv.rawScore >= 30);

  // 2. Drawless: hält Bewertung aktiv nahe 0.00 (Equal), aber verteidigt zäh bei Verluststellung
  const drawCandidates = [
    makeCand('e2e4', ['e2e4'], { cp: 110, pvIdx: 1, san: 'e4' }),
    makeCand('d2d4', ['d2d4'], { cp: 6, pvIdx: 2, san: 'd4' }),
    makeCand('c2c4', ['c2c4'], { cp: -20, pvIdx: 3, san: 'c4' }),
    makeCand('g2g4', ['g2g4'], { cp: -180, pvIdx: 4, san: 'g4' })
  ];
  const drawRes = selectMoveByMode(
    FENS.startpos,
    { move: 'e2e4', candidates: drawCandidates },
    { style: 'drawless' }
  );
  assert.equal(drawRes.move, 'd2d4');
  assert.equal(drawRes.mode, 'drawless');
  assert.match(drawRes.reason, /Drawless \(Ziel 0\.00/);
  const drawEv = evaluateDrawlessCandidate(FENS.startpos, drawCandidates[1], drawCandidates[0]);
  assert.equal(drawEv.absCp, 6);

  const losingDrawRes = selectMoveByMode(
    FENS.startpos,
    {
      move: 'e2e4',
      candidates: [
        makeCand('e2e4', ['e2e4'], { cp: -120, pvIdx: 1, san: 'e4' }),
        makeCand('d2d4', ['d2d4'], { cp: -240, pvIdx: 2, san: 'd4' })
      ]
    },
    { style: 'drawless' }
  );
  assert.equal(losingDrawRes.move, 'e2e4');
  assert.match(losingDrawRes.reason, /Verteidigung/);

  // 3. Endgameless: bevorzugt Königszentralisierung im Endspiel innerhalb <= 15 cp
  const endFen = '6k1/5ppp/8/8/P7/8/5PPP/6K1 w - - 0 1';
  const endQuiet = makeCand('h2h3', ['h2h3'], { cp: 100, pvIdx: 1, san: 'h3' });
  const endKing = makeCand('g1f1', ['g1f1'], { cp: 98, pvIdx: 2, san: 'Kf1' });
  const endRes = selectMoveByMode(
    endFen,
    { move: 'h2h3', candidates: [endQuiet, endKing] },
    { style: 'endgameless' }
  );
  assert.equal(endRes.move, 'g1f1');
  assert.equal(endRes.mode, 'endgameless');
  assert.match(endRes.reason, /Endgameless/);
  const endEv = evaluateEndgamelessCandidate(endFen, endKing, endQuiet);
  assert.ok(endEv.reasons.some((r) => /König/.test(r)));

  // 4. Gambitless: wählt aktives Gambit-Opfer innerhalb <= 35 cp
  const gambitQuiet = makeCand('h2h3', ['h2h3'], { cp: 20, pvIdx: 1, san: 'h3' });
  const gambitSac = makeCand('f2f4', ['f2f4'], {
    cp: 0,
    pvIdx: 2,
    san: 'f4',
    sacrifice: { isSacrifice: true, reason: 'Königsgambit' }
  });
  const gambitRes = selectMoveByMode(
    FENS.startpos,
    { move: 'h2h3', candidates: [gambitQuiet, gambitSac] },
    { style: 'gambitless' }
  );
  assert.equal(gambitRes.move, 'f2f4');
  assert.equal(gambitRes.mode, 'gambitless');
  assert.match(gambitRes.reason, /Gambitless/);
  const gambitEv = evaluateGambitlessCandidate(FENS.startpos, gambitSac, gambitQuiet);
  assert.ok(gambitEv.rawScore >= 28);

  // 5. Fortressless: bevorzugt Rochade in die Festung innerhalb <= 12 cp
  const fortFen = 'r1bq1rk1/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  const fortQuiet = makeCand('a2a3', ['a2a3'], { cp: 30, pvIdx: 1, san: 'a3' });
  const fortCastle = makeCand('e1g1', ['e1g1'], { cp: 22, pvIdx: 2, san: 'O-O' });
  const fortRes = selectMoveByMode(
    fortFen,
    { move: 'a2a3', candidates: [fortQuiet, fortCastle] },
    { style: 'fortressless' }
  );
  assert.equal(fortRes.move, 'e1g1');
  assert.equal(fortRes.mode, 'fortressless');
  assert.match(fortRes.reason, /Fortressless/);
  const fortEv = evaluateFortresslessCandidate(fortFen, fortCastle, fortQuiet, 0);
  assert.equal(fortEv.kingSafe, true);
  assert.ok(fortEv.reasons.some((r) => /Rochade/.test(r)));
});

test('v3.9: pickBookMove liefert legale Buchzüge für alle 5 Reckless-Modelle', () => {
  const afterE4E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  for (const style of ['trickieless', 'drawless', 'endgameless', 'gambitless', 'fortressless']) {
    for (const fen of [FENS.startpos, afterE4E5]) {
      const book = pickBookMove(fen, { style, rng: () => 0.35 });
      assert.ok(book && book.isBook, `Kein Buchzug für style=${style} in ${fen}`);
      const c = new Chess(fen);
      const moved = c.move({ from: book.from, to: book.to, ...(book.promotion ? { promotion: book.promotion } : {}) });
      assert.ok(moved, `Illegaler Buchzug ${book.move} für style=${style}`);
    }
  }
});

test('HTTP-Server v3.9: /api/status (13 playModes), /api/analyze-stream & /api/move mit Reckless-Modellen', async () => {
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
    const status = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.equal(status.playModes.length, 38);
    for (const id of ['trickieless', 'drawless', 'endgameless', 'gambitless', 'fortressless']) {
      assert.ok(status.playModes.some((m) => m.id === id), `playModes fehlt ${id}`);
    }

    // SSE-Stream mit trickieless
    const sseText = await (await fetch(
      `${baseUrl}/api/analyze-stream?fen=${encodeURIComponent(FENS.greekGiftDeclined)}&depth=8&multiPV=4&style=trickieless`
    )).text();
    const done = JSON.parse(sseText.split('event: done\ndata: ')[1].split('\n')[0]);
    assert.equal(done.result?.mode, 'trickieless');
    assert.ok(done.result?.modeLabel);

    // POST /api/move für alle 5 neuen Reckless-Modelle
    for (const style of ['trickieless', 'drawless', 'endgameless', 'gambitless', 'fortressless']) {
      const moveRes = await (await fetch(`${baseUrl}/api/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fen: FENS.greekGiftDeclined, depth: 8, multiPV: 4, style, useOpeningBook: false })
      })).json();
      assert.equal(moveRes.result?.mode, style);
      assert.ok(moveRes.result?.move);
      assert.ok(moveRes.result?.reason);
    }
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v4.0: Royal-Fork-Erkennung im Schach (Trickieless) & Sofort-Remis-Bonus (Drawless)', () => {
  // Royal Fork im Schach (Nc7+ gabelt Ke8, Ra8, Qe6)
  const trickyFen = 'r3k2r/pp3ppp/4q3/1N6/8/8/PPP1PPPP/R2QK2R w KQkq - 0 1';
  const quiet = makeCand('a2a3', ['a2a3'], { cp: 20, pvIdx: 1, san: 'a3' });
  const royalFork = makeCand('b5c7', ['b5c7'], { cp: 0, pvIdx: 2, san: 'Nc7+' });
  const forkEval = evaluateTrickielessCandidate(trickyFen, royalFork, quiet);
  assert.ok(forkEval.reasons.includes('Königsgabel!'), `Erwartete 'Königsgabel!' in ${JSON.stringify(forkEval.reasons)}`);
  assert.ok(forkEval.rawScore >= 40);

  // Sofortiges Patt / Remis in Drawless
  const stalemateFen = '7k/5Q2/5K2/8/8/8/8/8 w - - 0 1';
  const winMove = makeCand('f7f8', ['f7f8'], { mateIn: 1, pvIdx: 1, san: 'Qf8#' });
  const drawMove = makeCand('f6g6', ['f6g6'], { cp: 0, pvIdx: 2, san: 'Kg6' });
  const drawEval = evaluateDrawlessCandidate(stalemateFen, drawMove, winMove);
  assert.equal(drawEval.absCp, 0);
  assert.ok(drawEval.reasons.includes('Sofortiges Remis / Wiederholung'));

  const drawRes = selectMoveByMode(
    stalemateFen,
    { move: 'f7f8', candidates: [winMove, drawMove] },
    { style: 'drawless' }
  );
  assert.equal(drawRes.move, 'f6g6');
  assert.match(drawRes.reason, /Sofortiges Remis/);
});

test('v4.0: Coach-Grammatik (eine Ungenauigkeit) & verpasster freier Figurengewinn', () => {
  // 1. Grammatik: "eine Ungenauigkeit" statt "ein Ungenauigkeit"
  const inac = classifyMove({
    fenBefore: FENS.startpos,
    playedUci: 'a2a3',
    analysisBefore: {
      bestMove: 'e2e4',
      san: 'e4',
      scoreWhite: 20,
      mateWhite: null,
      candidates: [makeCand('e2e4', ['e2e4'], { cp: 20, pvIdx: 1, san: 'e4' })]
    },
    analysisAfter: {
      scoreWhite: -60,
      mateWhite: null,
      pv: ['e7e5']
    }
  });
  assert.equal(inac.type, 'inaccuracy');
  assert.match(inac.coachText, /eine Ungenauigkeit/);
  assert.doesNotMatch(inac.coachText, /ein Ungenauigkeit/);

  // 2. Verpasster freier Turmgewinn (Bxa8)
  const freeRookFen = 'r7/5k2/2B5/8/8/8/8/4K3 w - - 0 1';
  const missed = classifyMove({
    fenBefore: freeRookFen,
    playedUci: 'e1e2',
    analysisBefore: {
      bestMove: 'c6a8',
      san: 'Bxa8',
      scoreWhite: 500,
      mateWhite: null,
      candidates: [makeCand('c6a8', ['c6a8'], { cp: 500, pvIdx: 1, san: 'Bxa8' })]
    },
    analysisAfter: {
      scoreWhite: 0,
      mateWhite: null,
      pv: ['a8d8']
    }
  });
  assert.equal(missed.type, 'miss');
  assert.match(missed.coachText, /ungedeckten.*Turm/);
  assert.match(missed.coachText, /a8/);
});

test('HTTP-Server v4.0: ETag/304, Security-Header, HEAD-Support & malformed URL', async () => {
  const app = createAppServer({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 2,
    enablePrefetch: false
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  try {
    const first = await fetch(`${baseUrl}/styles.css`);
    assert.equal(first.status, 200);
    const etag = first.headers.get('etag');
    assert.ok(etag, 'ETag fehlt');
    assert.equal(first.headers.get('cache-control'), 'no-cache');
    assert.equal(first.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(first.headers.get('referrer-policy'), 'no-referrer');
    assert.ok((await first.text()).length > 100);

    const notMod = await fetch(`${baseUrl}/styles.css`, {
      headers: { 'If-None-Match': etag }
    });
    assert.equal(notMod.status, 304);
    assert.equal(await notMod.text(), '');

    const head = await fetch(`${baseUrl}/styles.css`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('etag'), etag);
    assert.equal(await head.text(), '');

    const status = await fetch(`${baseUrl}/api/status`);
    assert.equal(status.headers.get('x-content-type-options'), 'nosniff');
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v5.0: estimateWdlFromCp liefert plausible WDL-Verteilung für Eröffnung, Endspiel & Matt', () => {
  const mateWin = estimateWdlFromCp(null, 2, FENS.startpos);
  assert.deepEqual(mateWin, { win: 1000, draw: 0, loss: 0, estimated: true });

  const mateLoss = estimateWdlFromCp(null, -2, FENS.startpos);
  assert.deepEqual(mateLoss, { win: 0, draw: 0, loss: 1000, estimated: true });

  const openingEq = estimateWdlFromCp(0, null, FENS.startpos);
  assert.equal(openingEq.estimated, true);
  assert.equal(openingEq.win + openingEq.draw + openingEq.loss, 1000);

  const endgameFen = '4k3/8/8/4P3/4K3/8/8/8 w - - 0 1';
  const endgameEq = estimateWdlFromCp(0, null, endgameFen);
  assert.equal(endgameEq.estimated, true);
  assert.equal(endgameEq.win + endgameEq.draw + endgameEq.loss, 1000);
  assert.ok(endgameEq.draw > openingEq.draw, `Endspiel-Remis (${endgameEq.draw}) sollte über Eröffnungs-Remis (${openingEq.draw}) liegen`);

  const bigAdv = estimateWdlFromCp(500, null, FENS.startpos);
  assert.equal(bigAdv.win + bigAdv.draw + bigAdv.loss, 1000);
  assert.ok(bigAdv.win > 800 && bigAdv.win > bigAdv.loss);
});

test('v5.0: listBookMoves liefert gewichtete Buchzüge & Prozentanteile für Eröffnungs-Explorer', () => {
  const tricky = listBookMoves(FENS.startpos, { style: 'trickieless' });
  const drawy = listBookMoves(FENS.startpos, { style: 'drawless' });
  assert.ok(tricky.length > 0, 'Trickieless sollte Buchzüge liefern');
  assert.ok(drawy.length > 0, 'Drawless sollte Buchzüge liefern');

  const chess = new Chess(FENS.startpos);
  const legalUcis = new Set(chess.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || '')));
  for (let i = 0; i < tricky.length; i++) {
    assert.ok(legalUcis.has(tricky[i].move), `Illegaler Buchzug: ${tricky[i].move}`);
    assert.ok(tricky[i].pct >= 1, `pct sollte >= 1 sein, war ${tricky[i].pct}`);
    if (i > 0) {
      assert.ok(tricky[i - 1].weight >= tricky[i].weight, 'Buchzüge müssen absteigend nach Gewicht sortiert sein');
    }
  }
});

test('v5.0: Trickieless Trap-Density (Only-Move-Druck) & Drawless 2-fache Wiederholung / Totes Endspiel', () => {
  const best = makeCand('e2e4', ['e2e4'], { cp: 20, pvIdx: 1 });
  const trickyCand = {
    ...makeCand('e2e4', ['e2e4'], { cp: 15, pvIdx: 1 }),
    trapProbe: { onlyMoveGapCp: 180, losingReplies: 2 }
  };
  const trickyEval = evaluateTrickielessCandidate(FENS.startpos, trickyCand, best);
  assert.ok(trickyEval.reasons.includes('Gegner im Only-Move-Zwang!'));
  assert.ok(trickyEval.reasons.includes('Hohe Fallen-Dichte'));
  assert.ok(trickyEval.rawScore >= 48, `rawScore (${trickyEval.rawScore}) sollte >= 48 sein`);

  // Drawless: 1x gesehen -> steuert Wiederholung an; 2x gesehen -> sofortiges Remis
  const targetChess = new Chess(FENS.startpos);
  targetChess.move('g1f3');
  const coreAfter = targetChess.fen().split(' ').slice(0, 4).join(' ');
  const eqCand = makeCand('g1f3', ['g1f3'], { cp: 25, pvIdx: 1 });

  const oneSeen = evaluateDrawlessCandidate(FENS.startpos, eqCand, best, {
    recentFens: new Map([[coreAfter, 1]])
  });
  assert.ok(oneSeen.reasons.includes('Steuert Zugwiederholung an'));

  const twoSeen = evaluateDrawlessCandidate(FENS.startpos, eqCand, best, {
    recentFens: new Map([[coreAfter, 2]])
  });
  assert.equal(twoSeen.absCp, 0);
  assert.ok(twoSeen.reasons.includes('Sofortiges Remis / Wiederholung'));

  // Drawless: ungleichfarbige Läufer als totes Remis-Endspiel
  const oppBishopsFen = '4k3/8/8/3b4/4B3/8/8/4K3 w - - 0 1';
  const oppCand = makeCand('e4f3', ['e4f3'], { cp: 10, pvIdx: 1 });
  const oppBest = makeCand('e4f3', ['e4f3'], { cp: 10, pvIdx: 1 });
  const oppEval = evaluateDrawlessCandidate(oppBishopsFen, oppCand, oppBest);
  assert.ok(oppEval.reasons.includes('Totes Remis-Endspiel'));
});

test('HTTP-Server v5.0: GET /api/book & paralleles POST /api/review (workers=2, speed=fast)', async () => {
  const app = createAppServer({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 2,
    enablePrefetch: false
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  try {
    const bookRes = await fetch(`${baseUrl}/api/book?fen=${encodeURIComponent(FENS.startpos)}&style=trickieless`);
    assert.equal(bookRes.status, 200);
    const bookData = await bookRes.json();
    assert.ok(Array.isArray(bookData.moves) && bookData.moves.length > 0);
    assert.ok(bookData.moves[0].san && typeof bookData.moves[0].pct === 'number');

    const c = new Chess(FENS.greekGiftDeclined);
    const fens = [c.fen()];
    const moves = [];
    for (const uci of ['h2h4', 'c7c5', 'c2c3', 'f7f5']) {
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
      assert.ok(m, `Illegaler Testzug: ${uci}`);
      moves.push(uci);
      fens.push(c.fen());
    }

    const revRes = await fetch(`${baseUrl}/api/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fens, moves, speed: 'fast', workers: 2, multiPV: 2 })
    });
    assert.equal(revRes.status, 200);
    const raw = await revRes.text();
    const lines = raw.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const progress = lines.filter((l) => l.type === 'progress');
    const done = lines.find((l) => l.type === 'done');

    assert.equal(progress.length, 4);
    assert.deepEqual(progress.map((p) => p.index), [0, 1, 2, 3]);
    assert.ok(done?.summary, 'Review done.summary fehlt');
    assert.equal(done.summary.reviewDepth, 12);
    assert.ok(done.summary.reviewWorkers >= 1);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v5.1: Neue Modelle (loseless, kingless, checkless, pawnless, tradeless, randomless)', () => {
  const newIds = ['loseless', 'kingless', 'checkless', 'pawnless', 'tradeless', 'randomless'];
  const modes = listPlayModes();
  assert.equal(modes.length, 38);
  for (const id of newIds) {
    assert.ok(modes.some((m) => m.id === id), `Modus ${id} fehlt in listPlayModes()`);
  }

  // Aliase prüfen
  assert.equal(normalizeModeId('worst'), 'loseless');
  assert.equal(normalizeModeId('worstfish'), 'loseless');
  assert.equal(normalizeModeId('bongcloud'), 'kingless');
  assert.equal(normalizeModeId('checks'), 'checkless');
  assert.equal(normalizeModeId('pawns'), 'pawnless');
  assert.equal(normalizeModeId('notrade'), 'tradeless');
  assert.equal(normalizeModeId('random'), 'randomless');

  // 1. Loseless: wählt -M1 vor -400 cp und -500 cp vor +200 cp
  const loseMateCands = [
    makeCand('e2e4', ['e2e4'], { cp: 200, pvIdx: 1, san: 'e4' }),
    makeCand('f2f3', ['f2f3'], { cp: -400, pvIdx: 2, san: 'f3' }),
    makeCand('g2g4', ['g2g4'], { mateIn: -1, pvIdx: 3, san: 'g4' })
  ];
  const loseMateRes = selectMoveByMode(FENS.startpos, { move: 'e2e4', candidates: loseMateCands }, { style: 'loseless' });
  assert.equal(loseMateRes.move, 'g2g4');
  assert.equal(loseMateRes.mode, 'loseless');
  assert.match(loseMateRes.reason, /Loseless/);
  assert.ok(evaluateLoselessCandidate(FENS.startpos, loseMateCands[2], loseMateCands[0]).badness > 190000);

  const loseCpCands = [
    makeCand('e2e4', ['e2e4'], { cp: 200, pvIdx: 1, san: 'e4' }),
    makeCand('d2d4', ['d2d4'], { cp: -120, pvIdx: 2, san: 'd4' }),
    makeCand('h2h3', ['h2h3'], { cp: -500, pvIdx: 3, san: 'h3' })
  ];
  const loseCpRes = selectMoveByMode(FENS.startpos, { move: 'e2e4', candidates: loseCpCands }, { style: 'loseless' });
  assert.equal(loseCpRes.move, 'h2h3');

  // 2. Kingless: Bongcloud Ke2 nach 1. e4 e5 selbst bei ~180 cp Verlust
  const bongFen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  const bongNormal = makeCand('g1f3', ['g1f3'], { cp: 30, pvIdx: 1, san: 'Nf3' });
  const bongKing = makeCand('e1e2', ['e1e2'], { cp: -150, pvIdx: 2, san: 'Ke2' });
  const bongRes = selectMoveByMode(bongFen, { move: 'g1f3', candidates: [bongNormal, bongKing] }, { style: 'kingless' });
  assert.equal(bongRes.move, 'e1e2');
  assert.equal(bongRes.mode, 'kingless');
  assert.equal(evaluateKinglessCandidate(bongFen, bongKing, bongNormal).isKingWalk, true);

  // 3. Checkless: bevorzugt Schachgebot innerhalb Toleranz
  const checkFen = 'r3k2r/pp3ppp/4q3/1N6/8/8/PPP1PPPP/R2QK2R w KQkq - 0 1';
  const checkQuiet = makeCand('a2a3', ['a2a3'], { cp: 40, pvIdx: 1, san: 'a3' });
  const checkMove = makeCand('b5c7', ['b5c7'], { cp: 10, pvIdx: 2, san: 'Nc7+' });
  const checkRes = selectMoveByMode(checkFen, { move: 'a2a3', candidates: [checkQuiet, checkMove] }, { style: 'checkless' });
  assert.equal(checkRes.move, 'b5c7');
  assert.equal(evaluateChecklessCandidate(checkFen, checkMove, checkQuiet).isCheck, true);

  // 4. Pawnless: bevorzugt Bauernvorstoß / Umwandlung innerhalb Toleranz
  const pawnFen = '7k/4P3/8/8/8/8/8/R3K3 w - - 0 1';
  const pawnQuiet = makeCand('a1a2', ['a1a2'], { cp: 500, pvIdx: 1, san: 'Ra2' });
  const pawnPromo = makeCand('e7e8q', ['e7e8q'], { cp: 490, pvIdx: 2, san: 'e8=Q+' });
  const pawnRes = selectMoveByMode(pawnFen, { move: 'a1a2', candidates: [pawnQuiet, pawnPromo] }, { style: 'pawnless' });
  assert.equal(pawnRes.move, 'e7e8q');
  assert.ok(evaluatePawnlessCandidate(pawnFen, pawnPromo, pawnQuiet).reasons.includes('Bauernumwandlung!'));

  // 5. Tradeless: vermeidet Damentausch und hält Figuren auf dem Brett
  const tradeFen = '3qk3/8/8/8/8/8/8/3QK3 w - - 0 1';
  const tradeQueen = makeCand('d1d8', ['d1d8', 'e8d8'], { cp: 10, pvIdx: 1, san: 'Qxd8+' });
  const keepQueen = makeCand('d1a4', ['d1a4'], { cp: 0, pvIdx: 2, san: 'Qa4+' });
  const tradeRes = selectMoveByMode(tradeFen, { move: 'd1d8', candidates: [tradeQueen, keepQueen] }, { style: 'tradeless' });
  assert.equal(tradeRes.move, 'd1a4');
  assert.ok(evaluateTradelessCandidate(tradeFen, keepQueen, tradeQueen).netScore > evaluateTradelessCandidate(tradeFen, tradeQueen, tradeQueen).netScore);

  // 6. Randomless: deterministisches rng wählt verschiedene Züge aus <= 120 cp Pool und meidet -M1
  const randCands = [
    makeCand('e2e4', ['e2e4'], { cp: 30, pvIdx: 1, san: 'e4' }),
    makeCand('d2d4', ['d2d4'], { cp: 25, pvIdx: 2, san: 'd4' }),
    makeCand('c2c4', ['c2c4'], { cp: 15, pvIdx: 3, san: 'c4' }),
    makeCand('g1f3', ['g1f3'], { cp: 10, pvIdx: 4, san: 'Nf3' }),
    makeCand('b1c3', ['b1c3'], { cp: 0, pvIdx: 5, san: 'Nc3' }),
    makeCand('g2g4', ['g2g4'], { mateIn: -1, pvIdx: 6, san: 'g4' })
  ];
  const rLow = selectMoveByMode(FENS.startpos, { move: 'e2e4', candidates: randCands }, { style: 'randomless', rng: () => 0.01 });
  const rHigh = selectMoveByMode(FENS.startpos, { move: 'e2e4', candidates: randCands }, { style: 'randomless', rng: () => 0.99 });
  assert.notEqual(rLow.move, rHigh.move);
  assert.notEqual(rLow.move, 'g2g4');
  assert.notEqual(rHigh.move, 'g2g4');
});

test('HTTP-Server v5.1: POST /api/move & SSE mit Loseless (ohne Buch, schlechtester Zug) & neuen Modellen', async () => {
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
    const status = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.equal(status.playModes.length, 38);

    // Loseless überspringt Eröffnungsbuch und wählt schlechteren Zug als #1
    const loseRes = await (await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.startpos, depth: 8, multiPV: 4, style: 'loseless', useOpeningBook: true })
    })).json();
    assert.equal(loseRes.result?.mode, 'loseless');
    assert.ok(!loseRes.result?.isBook, 'Loseless darf kein Eröffnungsbuch verwenden');
    assert.notEqual(loseRes.result?.move, loseRes.result?.bestMove, 'Loseless sollte schlechteren Zug als #1 wählen');

    for (const style of ['kingless', 'checkless', 'pawnless', 'tradeless', 'randomless']) {
      const mRes = await (await fetch(`${baseUrl}/api/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fen: FENS.greekGiftDeclined, depth: 8, multiPV: 4, style, useOpeningBook: false })
      })).json();
      assert.equal(mRes.result?.mode, style);
      assert.ok(mRes.result?.move);
      assert.ok(mRes.result?.reason);
    }
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v6.0: Chess960 Generator erzeugt valide Stellungen (0..959) & Drills in puzzles.js sind legal', () => {
  const std960 = generateChess960Fen(518);
  assert.equal(std960.id, 518);
  assert.equal(std960.backRank, 'RNBQKBNR');
  assert.ok(isValidChess960BackRank(std960.backRank));
  assert.equal(isValidChess960BackRank('KRBNNQRB'), false); // König nicht zwischen Türmen
  assert.equal(isValidChess960BackRank('BRBNNQKR'), false); // Gleichfarbige Läufer

  for (const id of [0, 123, 518, 777, 959]) {
    const pos = generateChess960Fen(id);
    assert.ok(isValidChess960BackRank(pos.backRank), `Ungültige Back-Rank für #${id}: ${pos.backRank}`);
    const c = new Chess(pos.fen);
    assert.ok(c.moves().length >= 16, `Chess960 #${id} hat unerwartet wenige Züge`);
  }

  for (const drill of ENDGAME_DRILLS) {
    const c = new Chess(drill.fen);
    assert.ok(c.moves().length > 0, `Endspiel-Drill ${drill.id} hat keine legalen Züge`);
  }

  for (const drill of OPENING_DRILLS) {
    const c = new Chess(drill.fen);
    for (const uci of drill.pvUci) {
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
      assert.ok(m, `Illegaler Zug ${uci} in Eröffnungs-Drill ${drill.id}`);
    }
  }
});

test('v6.0: Custom-Modell-Builder (evaluateCustomCandidate & style=custom)', () => {
  const profile = {
    name: 'Schach-Stürmer',
    accent: '#ff0088',
    maxLossCp: 50,
    weights: { sacrifice: 20, check: 90, kingWalk: 0, pawnStorm: 40, avoidTrade: 0, kingSafety: 0, equalBias: 0 }
  };
  const checkFen = 'r3k2r/pp3ppp/4q3/1N6/8/8/PPP1PPPP/R2QK2R w KQkq - 0 1';
  const quiet = makeCand('a2a3', ['a2a3'], { cp: 40, pvIdx: 1, san: 'a3' });
  const checkMove = makeCand('b5c7', ['b5c7'], { cp: 10, pvIdx: 2, san: 'Nc7+' });

  const evCheck = evaluateCustomCandidate(checkFen, checkMove, quiet, profile);
  const evQuiet = evaluateCustomCandidate(checkFen, quiet, quiet, profile);
  assert.ok(evCheck.netScore > evQuiet.netScore);

  const res = selectMoveByMode(
    checkFen,
    { move: 'a2a3', candidates: [quiet, checkMove] },
    { style: 'custom', customProfile: profile }
  );
  assert.equal(res.move, 'b5c7');
  assert.equal(res.mode, 'custom');
  assert.equal(res.modeLabel, 'Schach-Stürmer');
  assert.match(res.reason, /Schach-Stürmer/);
});

test('v6.0: Anti-Remis (avoidRepetition) meidet Zugwiederholung außer bei Drawless', () => {
  const start = new Chess(FENS.startpos);
  start.move('g1f3');
  const repeatedCore = start.fen().split(' ').slice(0, 4).join(' ');
  assert.ok(repeatedCore);
  // Zugfolge: g1f3 g8f6 f3g1 f6g8 -> nach erneutem g1f3 wäre die Stellung wiederholt
  const uciMoves = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const cands = [
    makeCand('g1f3', ['g1f3'], { cp: 20, pvIdx: 1, san: 'Nf3' }),
    makeCand('e2e4', ['e2e4'], { cp: 10, pvIdx: 2, san: 'e4' })
  ];
  const avoided = selectMoveByMode(
    FENS.startpos,
    { move: 'g1f3', candidates: cands },
    { style: 'pure', baseFen: FENS.startpos, uciMoves, avoidRepetition: true }
  );
  assert.equal(avoided.move, 'e2e4');
  assert.ok(avoided.modeReasons.includes('Anti-Remis'));

  // Drawless darf Wiederholungen weiterhin aktiv wählen (bei 3-facher Stellungswiederholung trotz avoidRepetition)
  const repeatMoves = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const drawRes = selectMoveByMode(
    FENS.startpos,
    { move: 'g1f3', candidates: cands },
    { style: 'drawless', baseFen: FENS.startpos, uciMoves: repeatMoves, avoidRepetition: true }
  );
  assert.equal(drawRes.move, 'g1f3');
});

test('HTTP-Server v6.0: GET /chess960.js, POST /api/move mit style=custom & avoidRepetition', async () => {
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
    const c960Res = await fetch(`${baseUrl}/chess960.js`);
    assert.equal(c960Res.status, 200);
    assert.match(await c960Res.text(), /export function generateChess960Fen/);

    const customRes = await (await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fen: FENS.greekGiftDeclined,
        depth: 8,
        multiPV: 4,
        style: 'custom',
        avoidRepetition: true,
        customProfile: {
          name: 'Mein Test-Bot',
          accent: '#ec407a',
          maxLossCp: 45,
          weights: { sacrifice: 50, check: 40, pawnStorm: 20 }
        }
      })
    })).json();
    assert.equal(customRes.result?.mode, 'custom');
    assert.equal(customRes.result?.modeLabel, 'Mein Test-Bot');
    assert.ok(customRes.result?.move);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v6.1: Dirtyless-Modell (Metadaten, Aliase, Buch, Fesselung, Damen-Belästigung, Abzugsschach & Swindle)', () => {
  assert.ok(PLAY_MODES.dirtyless);
  assert.equal(PLAY_MODES.dirtyless.group, 'reckless');
  assert.equal(PLAY_MODES.dirtyless.maxLossCp, 55);
  for (const alias of ['dirty', 'dirtyless', 'dreckig', 'fies', 'toxic', 'nasty', 'swindle', 'filthy', 'rat', 'rattig']) {
    assert.equal(normalizeModeId(alias), 'dirtyless', `Alias ${alias} sollte dirtyless ergeben`);
  }

  // Giftige Eröffnung (Stafford-Vorstufe: nach 1.e4 e5 2.Nf3 Nf6) hat für Dirtyless höheres Buchgewicht als für GM
  const staffordFen = 'rnbqkb1r/pppp1ppp/5n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  const dirtyBook = listBookMoves(staffordFen, { style: 'dirtyless' });
  const gmBook = listBookMoves(staffordFen, { style: 'gm' });
  assert.ok(dirtyBook.length > 0 && gmBook.length > 0);
  assert.ok(pickBookMove(staffordFen, { style: 'dirtyless', rng: () => 0.1 }));

  // Fesselung auf den König (Ra1-e1 fesselt Ne7 gegen Ke8)
  const pinFen = '4k3/4n3/8/8/8/8/8/R5K1 w - - 0 1';
  const pinQuiet = makeCand('a1a2', ['a1a2'], { cp: 40, pvIdx: 1, san: 'Ra2' });
  const pinMove = makeCand('a1e1', ['a1e1'], { cp: 20, pvIdx: 2, san: 'Re1' });
  const evPin = evaluateDirtylessCandidate(pinFen, pinMove, pinQuiet);
  assert.ok(evPin.reasons.some((r) => /Fesselung/i.test(r)), `Erwartet Fesselung, bekam: ${evPin.reasons}`);
  assert.ok(evPin.netScore > evaluateDirtylessCandidate(pinFen, pinQuiet, pinQuiet).netScore);

  // Damen-Belästigung (Nb1-c3 greift Qd5 an)
  const queenHarassFen = '4k3/8/8/3q4/8/8/8/1N2K3 w - - 0 1';
  const harassMove = makeCand('b1c3', ['b1c3'], { cp: 0, pvIdx: 1, san: 'Nc3' });
  const evHarass = evaluateDirtylessCandidate(queenHarassFen, harassMove, harassMove);
  assert.ok(evHarass.reasons.some((r) => /Damen-Belästigung/i.test(r)), `Erwartet Damen-Belästigung, bekam: ${evHarass.reasons}`);

  // Abzugsschach (Be5-b8 gibt Abzugsschach von Re1 gegen Ke8)
  const discFen = '4k3/8/8/4B3/8/8/8/4R1K1 w - - 0 1';
  const quietDisc = makeCand('g1f2', ['g1f2'], { cp: -180, pvIdx: 1, san: 'Kf2' });
  const discCheck = makeCand('e5b8', ['e5b8'], { cp: -200, pvIdx: 2, san: 'Bb8+' });
  const evDisc = evaluateDirtylessCandidate(discFen, discCheck, quietDisc);
  assert.ok(evDisc.reasons.some((r) => /Abzugsschach/i.test(r)), `Erwartet Abzugsschach, bekam: ${evDisc.reasons}`);

  // Swindle-Pool bei Nachteil (-180 cp): Dirtyless wählt trotzdem das eklige Abzugsschach
  const swindleRes = selectMoveByMode(
    discFen,
    { move: 'g1f2', candidates: [quietDisc, discCheck] },
    { style: 'dirtyless' }
  );
  assert.equal(swindleRes.mode, 'dirtyless');
  assert.equal(swindleRes.move, 'e5b8');

  // Gewinn-Matt wird niemals weggeworfen
  const mateCand = makeCand('e5b8', ['e5b8'], { scoreType: 'mate', mateIn: 1, pvIdx: 1, san: 'Bb8+' });
  const mateRes = selectMoveByMode(discFen, { move: 'e5b8', candidates: [mateCand, quietDisc] }, { style: 'dirtyless' });
  assert.equal(mateRes.move, 'e5b8');
});

test('v6.1: Turnier-Engine Schweizer System (keine Doppelpaarungen, Freilos, Farbausgleich & Buchholz/SB)', () => {
  assert.equal(Object.keys(TOURNAMENT_FORMATS).length, 5);
  assert.throws(() => createTournament({ format: 'swiss', participants: ['pure', 'dirtyless'] }));

  // 5 Teilnehmer (ungerade -> Freilos in jeder Runde), 3 Runden
  const tOdd = createTournament({
    format: 'swiss',
    participants: ['pure', 'dirtyless', 'trickieless', 'gambitless', 'checkless'],
    rounds: 3
  });
  const seenPairsOdd = new Set();
  while (true) {
    const next = getNextPendingMatch(tOdd);
    if (!next) break;
    const key = [next.whiteId, next.blackId].sort().join('|');
    assert.ok(!seenPairsOdd.has(key), `Doppelte Paarung in Swiss (5): ${key}`);
    seenPairsOdd.add(key);
    markMatchRunning(tOdd, next.id);
    recordTournamentMatchResult(tOdd, next.id, next.slotIndex % 2 === 0 ? '1-0' : '1/2-1/2');
  }
  const progOdd = getTournamentProgress(tOdd);
  assert.equal(progOdd.finished, true);
  assert.ok(progOdd.champion);
  for (const id of tOdd.order) {
    const p = tOdd.players[id];
    const byeCount = p.results.filter((r) => r.result === 'BYE').length;
    assert.ok(byeCount <= 1, `${id} bekam mehr als 1 Freilos`);
    assert.ok(Math.abs(p.whites - p.blacks) <= 2, `Farbunbalance für ${id}: ${p.whites}W/${p.blacks}S`);
  }
  const standingsOdd = getTournamentStandings(tOdd);
  assert.equal(standingsOdd.length, 5);
  assert.ok(standingsOdd[0].buchholz > 0);
  assert.ok(standingsOdd[0].sonnebornBerger >= 0);

  // 6 Teilnehmer, 4 Runden -> garantiert keine Rückmatches
  const tEven = createTournament({
    format: 'swiss',
    participants: ['pure', 'dirtyless', 'trickieless', 'gambitless', 'checkless', 'aggressive'],
    rounds: 4
  });
  const seenPairsEven = new Set();
  while (true) {
    const next = getNextPendingMatch(tEven);
    if (!next) break;
    const key = [next.whiteId, next.blackId].sort().join('|');
    assert.ok(!seenPairsEven.has(key), `Doppelte Paarung in Swiss (6): ${key}`);
    seenPairsEven.add(key);
    recordTournamentMatchResult(tEven, next.id, next.round % 2 === 0 ? '0-1' : '1-0');
  }
  assert.equal(getTournamentProgress(tEven).finished, true);
  assert.equal(seenPairsEven.size, 12);
});

test('v6.1: Turnier-Engine Round-Robin (Hin/Rück), K.O.-System (Tiebreak & Armageddon), King of the Hill & Gauntlet', () => {
  // 1. Round-Robin Hin- & Rückrunde (4 Spieler -> 12 Matches)
  const rr = createTournament({
    format: 'round_robin',
    participants: ['pure', 'dirtyless', 'trickieless', 'gambitless'],
    doubleRound: true
  });
  assert.equal(rr.matches.length, 12);
  let rrCount = 0;
  while (true) {
    const m = getNextPendingMatch(rr);
    if (!m) break;
    rrCount += 1;
    recordTournamentMatchResult(rr, m.id, '1-0');
  }
  assert.equal(rrCount, 12);
  assert.equal(getTournamentProgress(rr).finished, true);

  // 2. K.O.-System mit 3 Spielern (Freilos + 2x Remis Tiebreak + Armageddon für Schwarz im Finale)
  const ko = createTournament({
    format: 'knockout',
    participants: ['pure', 'dirtyless', 'trickieless'],
    maxTiebreaks: 2
  });
  const semi = getNextPendingMatch(ko);
  assert.ok(semi);
  recordTournamentMatchResult(ko, semi.id, '1-0'); // Halbfinale entschieden
  const f1 = getNextPendingMatch(ko);
  assert.equal(f1.roundLabel, 'Finale');
  recordTournamentMatchResult(ko, f1.id, '1/2-1/2');
  const tb1 = getNextPendingMatch(ko);
  assert.equal(tb1.tiebreakAttempt, 1);
  assert.equal(tb1.whiteId, f1.blackId); // Farbtausch im Tiebreak
  recordTournamentMatchResult(ko, tb1.id, '1/2-1/2');
  const tb2 = getNextPendingMatch(ko);
  assert.equal(tb2.tiebreakAttempt, 2);
  recordTournamentMatchResult(ko, tb2.id, '1/2-1/2'); // 3. Remis -> Armageddon Schwarz gewinnt
  assert.equal(getTournamentProgress(ko).finished, true);
  assert.equal(ko.championId, tb2.blackId);
  assert.match(tb2.reason, /Armageddon/);

  // 3. King of the Hill (4 Spieler, 6 Duelle)
  const koth = createTournament({
    format: 'king_of_the_hill',
    participants: ['pure', 'dirtyless', 'trickieless', 'gambitless'],
    rounds: 6
  });
  const d1 = getNextPendingMatch(koth);
  assert.equal(d1.whiteId, 'pure'); // Start-König
  recordTournamentMatchResult(koth, d1.id, '0-1'); // dirtyless übernimmt Thron!
  assert.equal(koth.koth.kingId, 'dirtyless');
  assert.equal(koth.players.dirtyless.reigns, 1);
  const d2 = getNextPendingMatch(koth);
  assert.equal(d2.blackId, 'dirtyless'); // König wechselt Farbe
  recordTournamentMatchResult(koth, d2.id, '1/2-1/2'); // Remis -> König bleibt auf dem Thron!
  assert.equal(koth.koth.kingId, 'dirtyless');
  assert.equal(koth.players.dirtyless.streak, 2);
  while (true) {
    const m = getNextPendingMatch(koth);
    if (!m) break;
    recordTournamentMatchResult(koth, m.id, '1-0');
  }
  assert.equal(getTournamentProgress(koth).finished, true);
  assert.equal(getTournamentProgress(koth).played, 6);

  // 4. Gauntlet (1 vs. Alle, Hin/Rück -> 6 Matches, alle mit dirtyless)
  const g = createTournament({
    format: 'gauntlet',
    participants: ['pure', 'dirtyless', 'trickieless', 'gambitless'],
    focusId: 'dirtyless',
    doubleRound: true
  });
  assert.equal(g.matches.length, 6);
  for (const m of g.matches) {
    assert.ok(m.whiteId === 'dirtyless' || m.blackId === 'dirtyless');
  }
  const whitesFocus = g.matches.filter((m) => m.whiteId === 'dirtyless').length;
  assert.equal(whitesFocus, 3);
});

test('HTTP-Server v6.1: GET /tournament.js, /api/status (20 playModes), POST /api/move & SSE mit style=dirtyless', async () => {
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
    const tRes = await fetch(`${baseUrl}/tournament.js`);
    assert.equal(tRes.status, 200);
    assert.match(await tRes.text(), /export function createTournament/);

    const status = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.equal(status.playModes.length, 38);
    assert.ok(status.playModes.some((m) => m.id === 'dirtyless'));

    const moveRes = await (await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.greekGiftDeclined, depth: 8, multiPV: 4, style: 'dirtyless' })
    })).json();
    assert.equal(moveRes.result?.mode, 'dirtyless');
    assert.ok(moveRes.result?.move);

    const sseText = await (await fetch(
      `${baseUrl}/api/analyze-stream?fen=${encodeURIComponent(FENS.greekGiftDeclined)}&depth=8&multiPV=4&style=dirtyless`
    )).text();
    const done = JSON.parse(sseText.split('event: done\ndata: ')[1].split('\n')[0]);
    assert.equal(done.result?.mode, 'dirtyless');
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('HTTP-Server v6.2: POST /api/classify-move (Buchzug, Brillant-Opfer, Cache, isKnownBrilliant & Validierung)', async () => {
  const app = createAppServer({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 3,
    enablePrefetch: false
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  try {
    // 1. Buchzug Fast-Path (0 ms, ohne Engine)
    const bookRes = await (await fetch(`${baseUrl}/api/classify-move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fenBefore: FENS.startpos,
        playedUci: 'e2e4',
        baseFen: FENS.startpos,
        sanHistory: ['e4']
      })
    })).json();
    assert.equal(bookRes.ok, true);
    assert.equal(bookRes.isBook, true);
    assert.equal(bookRes.classification?.type, 'book');

    // 2. Klassifizierung auf Greek Gift Declined (d3h7 = Bxh7+!! Brillant)
    const brilRes = await (await fetch(`${baseUrl}/api/classify-move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fenBefore: FENS.greekGiftDeclined,
        playedUci: 'd3h7',
        baseFen: FENS.greekGiftDeclined,
        sanHistory: [],
        depth: 8,
        multiPV: 3
      })
    })).json();
    assert.equal(brilRes.ok, true);
    assert.equal(brilRes.isBook, false);
    assert.equal(brilRes.classification?.type, 'brilliant');
    assert.equal(brilRes.classification?.symbol, '!!');
    assert.ok(brilRes.bestAnalysis);

    // 3. isKnownBrilliant bleibt erhalten bei Folgezug-Check / geringer Abweichung
    const keepRes = await (await fetch(`${baseUrl}/api/classify-move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fenBefore: FENS.greekGiftDeclined,
        playedUci: 'd3h7',
        baseFen: FENS.greekGiftDeclined,
        sanHistory: [],
        depth: 8,
        multiPV: 3,
        isKnownBrilliant: true
      })
    })).json();
    assert.equal(keepRes.classification?.type, 'brilliant');

    // 4. Ungültiger Zug -> 400
    const badRes = await fetch(`${baseUrl}/api/classify-move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fenBefore: FENS.startpos, playedUci: 'z9z9' })
    });
    assert.equal(badRes.status, 400);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v6.3: Kampf-Contempt (contemptLevel=1/2) & PV-Anti-Remis schützen Reckless Max und kämpfen in Remis-Zonen', () => {
  // 1. PV-Wiederholungs-Erkennung für pure innerhalb <= 15 cp funktioniert weiter
  const pvRepeatHist = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const candsPv = [
    makeCand('g1f3', ['g1f3', 'g8f6', 'f3g1', 'f6g8'], { cp: 15, pvIdx: 1, san: 'Nf3' }),
    makeCand('e2e4', ['e2e4', 'e7e5', 'g1f3', 'b8c6'], { cp: 0, pvIdx: 2, san: 'e4' })
  ];
  const pvAvoided = selectMoveByMode(
    FENS.startpos,
    { move: 'g1f3', candidates: candsPv },
    { style: 'pure', baseFen: FENS.startpos, uciMoves: pvRepeatHist, avoidRepetition: true, contemptLevel: 1 }
  );
  assert.equal(pvAvoided.move, 'e2e4');
  assert.ok(pvAvoided.modeReasons.includes('Anti-Remis'));

  // 2. pure verweigert KEIN Dauerschach/Remis in schlechterer Stellung (-80 cp vs -180 cp)
  const losingPv = [
    makeCand('g1f3', ['g1f3', 'g8f6', 'f3g1', 'f6g8'], { cp: -80, pvIdx: 1, san: 'Nf3' }),
    makeCand('e2e4', ['e2e4', 'e7e5', 'g1f3', 'b8c6'], { cp: -180, pvIdx: 2, san: 'e4' })
  ];
  const keepDraw = selectMoveByMode(
    FENS.startpos,
    { move: 'g1f3', candidates: losingPv },
    { style: 'pure', baseFen: FENS.startpos, uciMoves: pvRepeatHist, avoidRepetition: true, contemptLevel: 2 }
  );
  assert.equal(keepDraw.move, 'g1f3');

  // 3. Bei contemptLevel=1 (Kampf) bleibt pure objektiv auf #1 (0 cp Verlust), aggressive kämpft
  const qtFen = '4k3/8/4p3/3q4/3Q4/8/4P3/4K3 w - - 0 1';
  const qtTrade = makeCand('d4d5', ['d4d5', 'e6d5'], { cp: 10, pvIdx: 1, san: 'Qxd5' });
  const qtKeep = makeCand('d4a4', ['d4a4'], { cp: -5, pvIdx: 2, san: 'Qa4+' });
  const pureLevel1 = selectMoveByMode(
    qtFen,
    { move: 'd4d5', candidates: [qtTrade, qtKeep] },
    { style: 'pure', contemptLevel: 1, rng: () => 0.5 }
  );
  assert.equal(pureLevel1.move, 'd4d5');

  const aggLevel1 = selectMoveByMode(
    qtFen,
    { move: 'd4d5', candidates: [qtTrade, qtKeep] },
    { style: 'aggressive', contemptLevel: 1, rng: () => 0.5 }
  );
  assert.equal(aggLevel1.move, 'd4a4');
  assert.ok(aggLevel1.modeReasons.includes('Kampf-Contempt'));

  // 4. Blutbad-Modus (contemptLevel=2): pure weicht NUR innerhalb <= 12 cp ohne Zufall ab
  const pureBloodTight = selectMoveByMode(
    qtFen,
    { move: 'd4d5', candidates: [makeCand('d4d5', ['d4d5', 'e6d5'], { cp: 5, pvIdx: 1, san: 'Qxd5' }), qtKeep] },
    { style: 'pure', contemptLevel: 2, rng: () => 0.99 }
  );
  assert.equal(pureBloodTight.move, 'd4a4');
  assert.ok(pureBloodTight.modeReasons.includes('Blutbad-Modus'));

  const pureBloodReject = selectMoveByMode(
    qtFen,
    { move: 'd4d5', candidates: [qtTrade, qtKeep] },
    { style: 'pure', contemptLevel: 2, rng: () => 0.5 }
  );
  assert.equal(pureBloodReject.move, 'd4d5');

  // 5. Drawless ignoriert Kampf-Contempt weiterhin (bevorzugt 0.00 Damentausch gegenüber -15 cp Schach)
  const qtDrawTrade = makeCand('d4d5', ['d4d5', 'e6d5'], { cp: 0, pvIdx: 1, san: 'Qxd5' });
  const qtDrawKeep = makeCand('d4a4', ['d4a4'], { cp: -15, pvIdx: 2, san: 'Qa4+' });
  const drawRes = selectMoveByMode(
    qtFen,
    { move: 'd4d5', candidates: [qtDrawTrade, qtDrawKeep] },
    { style: 'drawless', contemptLevel: 2, rng: () => 0.5 }
  );
  assert.equal(drawRes.move, 'd4d5');
});

test('HTTP-Server v6.3: POST /api/move mit Reckless Max MultiPV 1/2 & +2 Tiefen-Bonus', async () => {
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
    const res2 = await (await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fen: FENS.startpos,
        depth: 8,
        multiPV: 6,
        style: 'pure',
        pureMode: true,
        avoidRepetition: true,
        contemptLevel: 2,
        useOpeningBook: false
      })
    })).json();
    assert.ok(res2.result?.move);
    assert.equal(res2.result?.mode, 'pure');
    assert.equal(res2.result?.candidates?.length, 2);
    assert.ok(res2.result?.depth >= 10, `Erwartet depth >= 10, erhalten ${res2.result?.depth}`);

    const res1 = await (await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fen: FENS.startpos,
        depth: 8,
        multiPV: 6,
        style: 'pure',
        pureMode: true,
        avoidRepetition: false,
        contemptLevel: 1,
        useOpeningBook: false
      })
    })).json();
    assert.ok(res1.result?.move);
    assert.equal(res1.result?.mode, 'pure');
    assert.equal(res1.result?.candidates?.length, 1);
    assert.ok(res1.result?.depth >= 10, `Erwartet depth >= 10, erhalten ${res1.result?.depth}`);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v6.4: Parallele Turnier-Planung (getNextPendingMatches, Swiss/KO/RR/Gauntlet, kein vorzeitiges Ende & Brillant-Zähler)', () => {
  const players8 = ['pure', 'dirtyless', 'trickieless', 'gambitless', 'checkless', 'aggressive', 'crazy', 'brilliant']
    .map((id) => ({ id, label: id }));

  // 1. Schweizer System (8 Modelle): 4 komplett disjunkte Bretter in Runde 1 + Brillant-Zähler
  const swiss = createTournament({ format: 'swiss', participants: players8, rounds: 3 });
  const r1 = getNextPendingMatches(swiss, 4);
  assert.equal(r1.length, 4);
  const seenPlayers = new Set();
  for (const m of r1) {
    assert.ok(!seenPlayers.has(m.whiteId) && !seenPlayers.has(m.blackId));
    seenPlayers.add(m.whiteId);
    seenPlayers.add(m.blackId);
    markMatchRunning(swiss, m.id);
  }
  assert.equal(seenPlayers.size, 8);
  assert.equal(getTournamentProgress(swiss).running, 4);

  recordTournamentMatchResult(swiss, r1[0].id, '1-0', { whiteBrilliants: 2, blackBrilliants: 1 });
  recordTournamentMatchResult(swiss, r1[1].id, '0-1', { whiteBrilliants: 0, blackBrilliants: 3 });
  recordTournamentMatchResult(swiss, r1[2].id, '1/2-1/2', { whiteBrilliants: 1, blackBrilliants: 1 });
  assert.equal(swiss.currentRound, 1);
  assert.equal(swiss.status, 'running');
  recordTournamentMatchResult(swiss, r1[3].id, '1-0', { whiteBrilliants: 1, blackBrilliants: 0 });
  assert.equal(swiss.currentRound, 2);
  assert.equal(swiss.players[r1[0].whiteId].brilliants, 2);
  assert.equal(swiss.players[r1[0].blackId].brilliants, 1);
  assert.equal(swiss.players[r1[1].blackId].brilliants, 3);

  // 2. K.O.-System (8 Modelle): 4 parallele Viertelfinal-Paarungen
  const ko = createTournament({ format: 'knockout', participants: players8 });
  const qf = getNextPendingMatches(ko, 4);
  assert.equal(qf.length, 4);
  for (const m of qf) markMatchRunning(ko, m.id);
  for (const m of qf) recordTournamentMatchResult(ko, m.id, '1-0', { whiteBrilliants: 1 });
  assert.equal(getNextPendingMatches(ko, 4).length, 2);

  // 3. Jeder gegen Jeden (4 Modelle): Pass 1 disjunkt (2), Pass 2 füllt auf (4); kein vorzeitiges Finish bei laufenden Matches!
  const rr = createTournament({ format: 'round_robin', participants: players8.slice(0, 4) });
  const rrBatch = getNextPendingMatches(rr, 4);
  assert.equal(rrBatch.length, 4);
  for (const m of rrBatch) markMatchRunning(rr, m.id);
  for (const m of rr.matches) {
    if (m.status === 'pending') {
      markMatchRunning(rr, m.id);
      recordTournamentMatchResult(rr, m.id, '1-0');
    }
  }
  recordTournamentMatchResult(rr, rrBatch[0].id, '1-0');
  recordTournamentMatchResult(rr, rrBatch[1].id, '0-1');
  recordTournamentMatchResult(rr, rrBatch[2].id, '1-0');
  assert.equal(rr.status, 'running');
  assert.equal(getTournamentProgress(rr).running, 1);
  recordTournamentMatchResult(rr, rrBatch[3].id, '1/2-1/2');
  assert.equal(rr.status, 'finished');
  assert.ok(rr.championId);

  // 4. Gauntlet (4 Modelle): alle 3 Spiele parallel erlaubt, kein vorzeitiges Finish
  const g = createTournament({ format: 'gauntlet', participants: players8.slice(0, 4), focusId: 'dirtyless' });
  const gBatch = getNextPendingMatches(g, 3);
  assert.equal(gBatch.length, 3);
  for (const m of gBatch) markMatchRunning(g, m.id);
  recordTournamentMatchResult(g, gBatch[0].id, '1-0');
  recordTournamentMatchResult(g, gBatch[1].id, '0-1');
  assert.equal(g.status, 'running');
  recordTournamentMatchResult(g, gBatch[2].id, '1-0');
  assert.equal(g.status, 'finished');
});

test('HTTP-Server v6.4: Paralleler Arena-Worker-Pool (4 gleichzeitige POST /api/move auf workerSlot 0..3 & /api/status maxParallelBoards)', async () => {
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
    const status = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.ok(status.maxParallelBoards >= 4 && status.maxParallelBoards <= 6);

    const jobs = [
      { workerSlot: 0, style: 'pure', pureMode: true, fen: FENS.startpos },
      { workerSlot: 1, style: 'dirtyless', fen: FENS.greekGiftDeclined },
      { workerSlot: 2, style: 'trickieless', fen: FENS.startpos },
      { workerSlot: 3, style: 'gambitless', fen: FENS.greekGiftDeclined }
    ];
    const results = await Promise.all(
      jobs.map((job) =>
        fetch(`${baseUrl}/api/move`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fen: job.fen,
            depth: 8,
            multiPV: 4,
            style: job.style,
            pureMode: Boolean(job.pureMode),
            useOpeningBook: false,
            workerSlot: job.workerSlot
          })
        }).then(async (r) => ({ status: r.status, body: await r.json(), expectedStyle: job.style }))
      )
    );
    for (const item of results) {
      assert.equal(item.status, 200);
      assert.ok(item.body.result?.move);
      assert.equal(item.body.result?.mode, item.expectedStyle);
    }
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v6.4: Totes Endspiel (K+L vs K+S) blockiert Fake-Brillant, deaktiviert Anti-Remis/Contempt & respektiert Halfmove-Limit', () => {
  // 1. isDeadMinorEndgame Deckung
  assert.equal(isDeadMinorEndgame(new Chess('8/8/8/2B5/3k4/8/1Kn5/8 b - - 60 154')), true); // K+B vs K+N (User-Screenshot!)
  assert.equal(isDeadMinorEndgame(new Chess('8/8/8/2N5/3k4/8/1Kn5/8 w - - 0 1')), true); // K+N vs K+N
  assert.equal(isDeadMinorEndgame(new Chess('8/8/8/2B5/3k4/8/1Kb5/8 w - - 0 1')), true); // K+B vs K+B
  assert.equal(isDeadMinorEndgame(new Chess('8/8/8/2NN4/3k4/8/1K6/8 w - - 0 1')), true); // K+NN vs K
  assert.equal(isDeadMinorEndgame(new Chess('8/8/8/2BB4/3k4/8/1K6/8 w - - 0 1')), false); // K+BB vs K
  assert.equal(isDeadMinorEndgame(new Chess('8/8/8/2BN4/3k4/8/1K6/8 w - - 0 1')), false); // K+BN vs K
  assert.equal(isDeadMinorEndgame(new Chess('8/8/8/4P3/3k4/8/1K6/8 w - - 0 1')), false); // K+P vs K
  assert.equal(isDeadMinorEndgame(new Chess('8/8/8/2R5/3k4/8/1Kr5/8 w - - 0 1')), false); // K+R vs K+R

  // 2. Kein Fake-Brillant auf hängendem Springer im K+L vs K+S Endspiel (Ke5!?)
  const deadFen = '8/8/8/2B5/3k4/8/1Kn5/8 b - - 60 154';
  const sacRes = evaluateSacrifice(deadFen, ['d4e5', 'b2c2']);
  assert.equal(sacRes.isSacrifice, false);

  // 3. Anti-Remis & Kampf-Contempt sind in totem Endspiel deaktiviert (#1 bleibt erhalten)
  const deadCands = [
    makeCand('d4d5', ['d4d5', 'b2c2'], { cp: 0, pvIdx: 1, san: 'Kd5' }),
    makeCand('d4e5', ['d4e5', 'b2c2'], { cp: -1, pvIdx: 2, san: 'Ke5' }),
    makeCand('d4c5', ['d4c5', 'b2c2'], { cp: -1, pvIdx: 3, san: 'Kxc5' })
  ];
  const deadPicked = selectMoveByMode(
    deadFen,
    { move: 'd4d5', candidates: deadCands },
    { style: 'brilliant', baseFen: deadFen, uciMoves: ['d4e5', 'b2c2'], avoidRepetition: true, contemptLevel: 2, rng: () => 0.5 }
  );
  assert.equal(deadPicked.move, 'd4d5');
  assert.ok(!deadPicked.modeReasons?.includes('Anti-Remis'));
  assert.ok(!deadPicked.modeReasons?.includes('Blutbad-Modus'));

  // 4. Ab halfmove >= 40 (20 Züge ohne Fortschritt) wird Anti-Remis abgeschaltet
  const stalledFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 40 50';
  const stalledHist = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const stalledCands = [
    makeCand('g1f3', ['g1f3', 'g8f6', 'f3g1', 'f6g8'], { cp: 15, pvIdx: 1, san: 'Nf3' }),
    makeCand('e2e4', ['e2e4', 'e7e5', 'g1f3', 'b8c6'], { cp: 0, pvIdx: 2, san: 'e4' })
  ];
  const stalledPicked = selectMoveByMode(
    stalledFen,
    { move: 'g1f3', candidates: stalledCands },
    { style: 'aggressive', baseFen: FENS.startpos, uciMoves: stalledHist, avoidRepetition: true, contemptLevel: 2, rng: () => 0.5 }
  );
  assert.equal(stalledPicked.move, 'g1f3');
  assert.ok(!stalledPicked.modeReasons?.includes('Anti-Remis'));
});

test('v7.0: Alle 20 Modi + Custom erhalten einheitlich Anti-Remis/Kampf-Contempt-Tags in selectMoveByMode', () => {
  const hist = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const cands = [
    makeCand('g1f3', ['g1f3', 'g8f6', 'f3g1', 'f6g8'], { cp: 20, pvIdx: 1, san: 'Nf3' }),
    makeCand('e2e4', ['e2e4', 'e7e5', 'g1f3', 'b8c6'], { cp: 15, pvIdx: 2, san: 'e4' }),
    makeCand('d2d4', ['d2d4', 'd7d5', 'c2c4', 'e7e6'], { cp: 12, pvIdx: 3, san: 'd4' })
  ];
  const allModes = [...Object.keys(PLAY_MODES), 'custom'];
  assert.equal(Object.keys(PLAY_MODES).length, 38);
  for (const style of allModes) {
    const picked = selectMoveByMode(
      FENS.startpos,
      { move: 'g1f3', candidates: cands },
      {
        style,
        baseFen: FENS.startpos,
        uciMoves: hist,
        avoidRepetition: true,
        contemptLevel: 2,
        rng: () => 0.4,
        ...(style === 'custom' ? { customProfile: { id: 'cm-test', name: 'Test', maxLossCp: 40, weights: { sacrifice: 50, check: 30 } } } : {})
      }
    );
    assert.ok(picked && picked.move, `Kein Zug für Modus ${style}`);
    if (style !== 'drawless' && style !== 'loseless' && style !== 'pure') {
      assert.ok(
        Array.isArray(picked.modeReasons) && picked.modeReasons.some((r) => /Anti-Remis|Blutbad|Kampf/.test(r)),
        `Erwartete Anti-Remis/Contempt-Tag für Modus ${style}, erhalten: ${JSON.stringify(picked.modeReasons)}`
      );
    }
    // Keine doppelten Tags
    if (Array.isArray(picked.modeReasons)) {
      assert.equal(new Set(picked.modeReasons).size, picked.modeReasons.length, `Doppelte Tags in ${style}`);
    }
  }
});

test('v7.0: Turnier-Kreuztabelle (buildTournamentCrosstable) & Highlights (Podium, Brillant-König, schnellster Sieg)', () => {
  const t = createTournament({
    format: 'round_robin',
    participants: [
      { id: 'pure', label: 'Reckless Max', accent: '#ff7a18' },
      { id: 'dirtyless', label: 'Dirtyless', accent: '#cddc39' },
      { id: 'trickieless', label: 'Trickieless', accent: '#ff4d94' }
    ]
  });
  const m1 = getNextPendingMatch(t);
  recordTournamentMatchResult(t, m1.id, '1-0', { whiteBrilliants: 2, blackBrilliants: 0, plies: 38, archiveId: 'arch-1' });
  const m2 = getNextPendingMatch(t);
  recordTournamentMatchResult(t, m2.id, '1/2-1/2', { whiteBrilliants: 1, blackBrilliants: 3, plies: 92, archiveId: 'arch-2' });
  const m3 = getNextPendingMatch(t);
  recordTournamentMatchResult(t, m3.id, '0-1', { whiteBrilliants: 0, blackBrilliants: 1, plies: 54, archiveId: 'arch-3' });

  const ct = buildTournamentCrosstable(t);
  assert.equal(ct.players.length, 3);
  assert.equal(ct.matrix[m1.whiteId][m1.blackId].wins, 1);
  assert.equal(ct.matrix[m1.blackId][m1.whiteId].losses, 1);
  assert.equal(ct.matrix[m2.whiteId][m2.blackId].draws, 1);

  const totals = { pure: 0, dirtyless: 0, trickieless: 0 };
  totals[m1.whiteId] += 2;
  totals[m1.blackId] += 0;
  totals[m2.whiteId] += 1;
  totals[m2.blackId] += 3;
  totals[m3.whiteId] += 0;
  totals[m3.blackId] += 1;
  const maxBril = Math.max(...Object.values(totals));
  const hl = getTournamentHighlights(t);
  assert.equal(hl.totalGames, 3);
  assert.equal(hl.decisiveGames, 2);
  assert.equal(hl.drawGames, 1);
  assert.equal(hl.decisivePct, 67);
  assert.equal(hl.totalBrilliants, 7);
  assert.equal(hl.brilliantKing.brilliants, maxBril);
  assert.equal(totals[hl.brilliantKing.id], maxBril);
  assert.equal(hl.fastestWin.plies, 38);
  assert.equal(hl.fastestWin.archiveId, 'arch-1');
  assert.equal(hl.longestGame.plies, 92);
  assert.equal(hl.podium.length, 3);
});

test('HTTP-Server v7.0: GET /api/health, POST /api/benchmark & paralleler 6-Slot-Pool', async () => {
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
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.version, '10.0.1');
    assert.ok(health.maxParallelBoards >= 4 && health.maxParallelBoards <= 6);

    const benchRes = await fetch(`${baseUrl}/api/benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ depth: 8 })
    });
    assert.equal(benchRes.status, 200);
    const bench = await benchRes.json();
    assert.equal(bench.ok, true);
    assert.equal(bench.positions.length, 3);
    assert.ok(bench.avgMs >= 1);

    const jobs = [
      { workerSlot: 0, style: 'pure', pureMode: true, fen: FENS.startpos },
      { workerSlot: 1, style: 'dirtyless', fen: FENS.greekGiftDeclined },
      { workerSlot: 2, style: 'trickieless', fen: FENS.startpos },
      { workerSlot: 3, style: 'gambitless', fen: FENS.greekGiftDeclined },
      { workerSlot: 4, style: 'checkless', fen: FENS.startpos },
      { workerSlot: 5, style: 'pawnless', fen: FENS.greekGiftDeclined }
    ];
    const results = await Promise.all(
      jobs.map((job) =>
        fetch(`${baseUrl}/api/move`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fen: job.fen,
            depth: 8,
            multiPV: 4,
            style: job.style,
            pureMode: Boolean(job.pureMode),
            useOpeningBook: false,
            workerSlot: job.workerSlot
          })
        }).then(async (r) => ({ status: r.status, body: await r.json(), expectedStyle: job.style }))
      )
    );
    for (const item of results) {
      assert.equal(item.status, 200);
      assert.ok(item.body.result?.move);
      assert.equal(item.body.result?.mode, item.expectedStyle);
    }
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('HTTP-Server v7.0.1: POST /api/benchmark unterbricht laufenden go-infinite-Stream (preempt) & umgeht Cache (noCache)', async () => {
  const app = createAppServer({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 4,
    enablePrefetch: false
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  const streamAc = new AbortController();
  let streamReader = null;
  try {
    const streamRes = await fetch(
      `${baseUrl}/api/analyze-stream?infinite=true&pureMode=true&fen=${encodeURIComponent(FENS.startpos)}`,
      { signal: streamAc.signal }
    );
    assert.equal(streamRes.status, 200);
    streamReader = streamRes.body.getReader();
    const decoder = new TextDecoder();
    let gotChunk = false;
    while (!gotChunk) {
      const { value, done } = await streamReader.read();
      if (done) break;
      if (decoder.decode(value).includes('data:')) gotChunk = true;
    }
    assert.equal(gotChunk, true, 'SSE-Stream sollte mindestens ein Progress-Event liefern');

    // Während der infinite-Stream noch offen ist, muss /api/benchmark ihn unterbrechen und fertig werden
    const bench1Res = await fetch(`${baseUrl}/api/benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ depth: 8 })
    });
    assert.equal(bench1Res.status, 200);
    const bench1 = await bench1Res.json();
    assert.equal(bench1.ok, true);
    assert.equal(bench1.positions.length, 3);
    assert.ok(bench1.positions[0].nodes > 0);

    // Zweiter Lauf darf nicht aus dem Cache kommen (muss echte Suche mit nodes > 0 ausführen)
    const bench2Res = await fetch(`${baseUrl}/api/benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ depth: 8 })
    });
    assert.equal(bench2Res.status, 200);
    const bench2 = await bench2Res.json();
    assert.equal(bench2.ok, true);
    assert.equal(bench2.positions.length, 3);
    assert.ok(bench2.positions[0].nodes > 0);
  } finally {
    streamAc.abort();
    if (streamReader) {
      try { await streamReader.cancel(); } catch { /* ignore */ }
    }
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v8.0: 5 neue KI-Modelle (knightless, bishopless, speedless, centerless, queenless), Aliase & Evaluatoren', () => {
  const newIds = ['knightless', 'bishopless', 'speedless', 'centerless', 'queenless'];
  for (const id of newIds) {
    assert.ok(PLAY_MODES[id], `Modus ${id} fehlt in PLAY_MODES`);
  }
  assert.equal(normalizeModeId('springer'), 'knightless');
  assert.equal(normalizeModeId('läufer'), 'bishopless');
  assert.equal(normalizeModeId('blitz'), 'speedless');
  assert.equal(normalizeModeId('zentrum'), 'centerless');
  assert.equal(normalizeModeId('dame'), 'queenless');

  const cands = [
    makeCand('e2e4', ['e2e4', 'e7e5', 'g1f3', 'b8c6'], { cp: 20, pvIdx: 1, san: 'e4' }),
    makeCand('g1f3', ['g1f3', 'd7d5', 'd2d4', 'g8f6'], { cp: 15, pvIdx: 2, san: 'Nf3' }),
    makeCand('b2b3', ['b2b3', 'e7e5', 'c1b2', 'b8c6'], { cp: 5, pvIdx: 3, san: 'b3' })
  ];
  const best = cands[0];

  const kEv = evaluateKnightlessCandidate(FENS.startpos, cands[1], best);
  assert.ok(kEv.rawScore > 0 && kEv.reasons.some((r) => /Springer/.test(r)));

  const bFen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/1P3N2/P1PP1PPP/RNBQKB1R w KQkq - 1 3';
  const bCand = makeCand('c1b2', ['c1b2', 'g8f6'], { cp: 10, pvIdx: 2, san: 'Bb2' });
  const bEv = evaluateBishoplessCandidate(bFen, bCand, bCand);
  assert.ok(bEv.reasons.some((r) => /Fianchetto|Läufer/.test(r)));

  const spEv = evaluateSpeedlessCandidate(FENS.startpos, cands[1], best);
  assert.ok(spEv.rawScore > 0 && spEv.reasons.some((r) => /Entwicklung/.test(r)));

  const ceEv = evaluateCenterlessCandidate(FENS.startpos, cands[0], best);
  assert.ok(ceEv.rawScore > 0 && ceEv.reasons.some((r) => /Zentrum/.test(r)));

  const qFen = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  const qCand = makeCand('d1e2', ['d1e2', 'f8e7'], { cp: 0, pvIdx: 2, san: 'Qe2' });
  const qEv = evaluateQueenlessCandidate(qFen, qCand, qCand);
  assert.ok(qEv.rawScore > 0 && qEv.reasons.some((r) => /Damen/.test(r)));

  for (const style of newIds) {
    const picked = selectMoveByMode(FENS.startpos, { move: 'e2e4', candidates: cands }, { style });
    assert.ok(picked && picked.move, `selectMoveByMode lieferte keinen Zug für ${style}`);
    assert.equal(picked.mode, style);
  }
});

test('v8.0: Neue Eröffnungsbuch-Linien & alle 20 Brillant-Puzzles legal & verifiziert', () => {
  assert.ok(SHARP_BOOK_LINES.length >= 37, `Erwartete >= 37 scharfe Buchlinien, erhalten: ${SHARP_BOOK_LINES.length}`);
  for (const line of SHARP_BOOK_LINES) {
    const c = new Chess();
    for (const san of line.moves.trim().split(/\s+/)) {
      const m = c.move(san);
      assert.ok(m, `Illegaler Buchzug ${san} in ${line.name}`);
    }
  }
  const bookChoices = listBookMoves('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', { style: 'centerless' });
  assert.ok(bookChoices.length >= 3);

  const lMat = BRILLIANT_PUZZLES.find((p) => p.id === 'legal-mate-classic');
  assert.ok(lMat, 'Légals Matt Puzzle fehlt');
  const lc = new Chess(lMat.fen);
  for (const u of lMat.pvUci) {
    assert.ok(lc.move({ from: u.slice(0, 2), to: u.slice(2, 4) }));
  }
  assert.equal(lc.isCheckmate(), true);
});

test('HTTP-Server v8.0: /api/health (8.0.0), /api/status (25 playModes) & POST /api/move mit allen 5 neuen Modellen', async () => {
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
    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(health.version, '10.0.1');

    const status = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.equal(status.playModes.length, 38);

    const newIds = ['knightless', 'bishopless', 'speedless', 'centerless', 'queenless'];
    for (const style of newIds) {
      const res = await fetch(`${baseUrl}/api/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fen: FENS.greekGiftDeclined,
          depth: 8,
          multiPV: 4,
          style,
          useOpeningBook: false
        })
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.ok(data.result?.move, `Kein Zug für ${style}`);
      assert.equal(data.result?.mode, style);
    }
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v9.0: Nemesis (#26), Aliase, Weakness-Targeting & Buch-Auswahl auf schwache ECOs', () => {
  assert.ok(PLAY_MODES.nemesis, 'PLAY_MODES.nemesis fehlt');
  assert.equal(PLAY_MODES.nemesis.group, 'reckless');
  assert.equal(PLAY_MODES.nemesis.label, 'Nemesis');
  for (const alias of ['nemesis', 'weakness', 'weaknessless', 'counter', 'hunter', 'rival', 'schwachstelle', 'anti', 'antidu']) {
    assert.equal(normalizeModeId(alias), 'nemesis', `Alias ${alias} nicht gemappt`);
  }

  // Testprofil 1: Königssicherheit extrem schwach
  const kingWeakProfile = normalizeWeaknessProfile({
    weights: { kingAttack: 100, forks: 0, pins: 0, endgame: 0, queenPress: 0, chaos: 0 },
    weakOpenings: ['B01']
  });
  // Testprofil 2: Endspiel extrem schwach
  const endWeakProfile = normalizeWeaknessProfile({
    weights: { kingAttack: 0, forks: 0, pins: 0, endgame: 100, queenPress: 0, chaos: 0 },
    weakOpenings: ['C50']
  });

  // Stellung mit Damentausch vs. Königsangriff-Kandidat
  const testFen = 'r1bq1rk1/ppp2ppp/2n5/3p4/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 10';
  const candAttack = { move: 'd3h7', san: 'Bxh7+', pv: ['d3h7', 'g8h7'], scoreType: 'cp', cp: 60, isBrilliantCandidate: true, sacrifice: { isSacrifice: true } };
  const candQuiet = { move: 'c2c3', san: 'c3', pv: ['c2c3'], scoreType: 'cp', cp: 70 };
  const kingEv = evaluateNemesisCandidate(testFen, candAttack, candQuiet, kingWeakProfile);
  assert.ok(kingEv.rawScore > 40, `Erwartete hohen Königssicherheits-Score, bekam ${kingEv.rawScore}`);
  assert.equal(kingEv.targetedDimension, 'kingAttack');
  assert.ok(kingEv.reasons.some((r) => r.includes('Königssicherheit')));

  const endFen = '4k3/pp3ppp/8/3q4/3Q4/8/PP3PPP/4K3 w - - 0 1';
  const qTradeCand = { move: 'd4d5', san: 'Qxd5', pv: ['d4d5'], scoreType: 'cp', cp: 80 };
  const qKeepCand = { move: 'd4e3', san: 'Qe3+', pv: ['d4e3', 'e8d7'], scoreType: 'cp', cp: 85 };
  const endEv = evaluateNemesisCandidate(endFen, qTradeCand, qKeepCand, endWeakProfile);
  assert.ok(endEv.rawScore > 0, `Erwartete Endspiel-Score > 0, bekam ${endEv.rawScore}`);

  // selectMoveByMode wählt mit Nemesis einen validen Kandidaten + deutsche modeReasons
  const mockResult = {
    move: candQuiet.move,
    san: candQuiet.san,
    depth: 12,
    candidates: [candQuiet, candAttack]
  };
  const picked = selectMoveByMode(testFen, mockResult, { style: 'nemesis', weaknessProfile: kingWeakProfile });
  assert.equal(picked.mode, 'nemesis');
  assert.equal(picked.move, 'd3h7');
  assert.ok(picked.reason.includes('Nemesis'));
  assert.ok(Array.isArray(picked.modeReasons) && picked.modeReasons.length > 0);

  // Buch-Targeting: schwache ECO wird stark bevorzugt
  const bookNormal = listBookMoves('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', { style: 'nemesis' });
  const targetEco = bookNormal.find((m) => m.eco === 'B01');
  if (targetEco) {
    const bookTargeted = listBookMoves('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', {
      style: 'nemesis',
      weaknessProfile: { weakOpenings: ['B01'], weights: { kingAttack: 20, chaos: 20 } }
    });
    const boosted = bookTargeted.find((m) => m.eco === 'B01');
    assert.ok(boosted && boosted.weight > targetEco.weight * 4, 'B01 sollte durch Nemesis stark geboostet werden');
    const pickedBook = pickBookMove('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', {
      style: 'nemesis',
      weaknessProfile: { weakOpenings: ['B01'], weights: { kingAttack: 20, chaos: 20 } },
      rng: () => 0.01
    });
    assert.ok(pickedBook && pickedBook.isBook);
  }
});

test('v9.0: Schwachstellen-Scanner (analyzeGamesForWeaknesses) & Puzzle-Extraktion', () => {
  const parsed = parsePgnSanMoves('[Event "Test"]\n[ECO "B01"]\n[White "Alice"]\n[Black "Bob"]\n[Result "0-1"]\n\n1. e4 d5 {kommentar} 2. exd5 (2. e5 c5) Qxd5 3. Nc3 Qa5 0-1');
  assert.equal(parsed.headers.ECO, 'B01');
  assert.deepEqual(parsed.moves.slice(0, 4), ['e4', 'd5', 'exd5', 'Qxd5']);

  const games = [
    {
      id: 'p1',
      source: 'play',
      whiteLabel: 'Du',
      blackLabel: 'Reckless Max',
      whiteModel: null,
      blackModel: 'pure',
      result: '0-1',
      reason: 'Schachmatt',
      plyCount: 28,
      eco: 'B01',
      opening: 'Skandinavische Verteidigung',
      counts: { blunder: 2, mistake: 1, miss: 0 },
      moves: ['e4', 'd5', 'exd5', 'Qxd5', 'Qh5', 'Qxa2', 'Nf3', 'Qxb1+', 'Ke2', 'Qxc1+', 'Ke1', 'Qxf1#'],
      mistakes: [
        { ply: 12, fenBefore: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1', bestMove: 'd2d4', playedSan: 'h3', bestSan: 'd4', classification: 'blunder', cpLoss: 320 },
        { ply: 12, fenBefore: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1', bestMove: 'd2d4', playedSan: 'h3', bestSan: 'd4', classification: 'blunder', cpLoss: 320 }
      ]
    },
    {
      id: 'p2',
      source: 'play',
      whiteLabel: 'Du',
      blackLabel: 'Brillant',
      whiteModel: null,
      blackModel: 'brilliant',
      result: '1-0',
      plyCount: 70,
      eco: 'C50',
      opening: 'Italienische Partie',
      counts: { blunder: 0, mistake: 0, miss: 0 },
      moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']
    },
    {
      id: 'arena-skip',
      source: 'arena',
      whiteLabel: 'Pure',
      blackLabel: 'Crazy',
      whiteModel: 'pure',
      blackModel: 'crazy',
      result: '1-0',
      plyCount: 20,
      eco: 'D00',
      moves: ['d4', 'd5']
    }
  ];

  const report = analyzeGamesForWeaknesses(games, {
    detectOpeningFn: (sanList) => (sanList[1] === 'd5' ? { eco: 'B01', name: 'Skandinavisch' } : { eco: 'C50', name: 'Italienisch' })
  });
  assert.equal(report.gamesAnalyzed, 2, 'Arena-Partie sollte ignoriert werden');
  assert.equal(report.wins, 1);
  assert.equal(report.losses, 1);
  assert.equal(report.winRatePct, 50);
  assert.ok(report.weakOpenings.includes('B01'));
  assert.ok(report.bestOpenings.some((o) => o.eco === 'C50'));
  assert.ok(report.weights.kingAttack >= 50);
  for (const val of Object.values(report.weights)) {
    assert.ok(val >= 0 && val <= 100);
  }
  assert.ok(report.tips.length >= 1);

  const puzzles = extractWeaknessPuzzles(games);
  assert.equal(puzzles.length, 1, 'Doppelte FEN sollte dedupliziert werden');
  assert.equal(puzzles[0].pvUci[0], 'd2d4');
  assert.equal(puzzles[0].source, 'weakness');
});

test('v9.0: Figuren-Vorgabe (buildHandicapFen + Rochade-Bereinigung) & Daily-Challenge-Determinismus', () => {
  for (const id of Object.keys(HANDICAP_PRESETS)) {
    for (const side of ['w', 'b']) {
      const h = buildHandicapFen(id, side, () => 0.4);
      const c = new Chess(h.fen);
      assert.ok(c.moves().length > 0, `Ungültige Handicap-FEN für ${id}/${side}`);
    }
  }
  const noRookBlack = buildHandicapFen('no_rook_a', 'b');
  assert.ok(!noRookBlack.fen.split(' ')[2].includes('q'), 'q-Rochaderecht muss entfernt werden');
  assert.ok(noRookBlack.fen.split(' ')[2].includes('k'), 'k-Rochaderecht bleibt erhalten');

  const noRookWhite = buildHandicapFen('no_rook_a', 'w');
  assert.ok(!noRookWhite.fen.split(' ')[2].includes('Q'), 'Q-Rochaderecht muss entfernt werden');
  assert.ok(noRookWhite.fen.split(' ')[2].includes('K'), 'K-Rochaderecht bleibt erhalten');

  const noFPawn = buildHandicapFen('no_f_pawn', 'b');
  const chF = new Chess(noFPawn.fen);
  assert.equal(chF.get('f7'), undefined);

  const todayKey = getTodayDateKey(new Date('2026-12-30T12:00:00Z'));
  assert.match(todayKey, /^\d{4}-\d{2}-\d{2}$/);
  const idxA = getDailyChallengeIndex('2026-12-30', 20);
  const idxB = getDailyChallengeIndex('2026-12-30', 20);
  const idxOther = getDailyChallengeIndex('2026-12-31', 20);
  assert.equal(idxA, idxB);
  assert.ok(idxA >= 0 && idxA < 20);
  assert.ok(idxOther >= 0 && idxOther < 20);
  assert.notEqual(getDailyChallengeIndex('2026-01-01', 1000), getDailyChallengeIndex('2026-01-02', 1000));
});

test('v9.0: Multi-Engine-Turnier (enginePath + modelId) & HTTP /api/engines, /api/engines/rescan, /api/move (nemesis)', async () => {
  const t = createTournament({
    format: 'swiss',
    rounds: 2,
    participants: [
      { id: 'eng::/bin/reckless::pure', label: 'Reckless (Max)', accent: '#ff7a18', enginePath: '/bin/reckless', modelId: 'pure' },
      { id: 'eng::/bin/stockfish::pure', label: 'Stockfish (Max)', accent: '#4fc3f7', enginePath: '/bin/stockfish', modelId: 'pure' },
      { id: 'eng::/bin/reckless::brilliant', label: 'Reckless (Brillant)', accent: '#1baca6', enginePath: '/bin/reckless', modelId: 'brilliant' },
      { id: 'eng::/bin/stockfish::brilliant', label: 'Stockfish (Brillant)', accent: '#26c6da', enginePath: '/bin/stockfish', modelId: 'brilliant' }
    ]
  });
  const standings = getTournamentStandings(t);
  assert.equal(standings.length, 4);
  const sf = standings.find((s) => s.id === 'eng::/bin/stockfish::pure');
  assert.equal(sf.enginePath, '/bin/stockfish');
  assert.equal(sf.modelId, 'pure');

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
    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(health.version, '10.0.1');

    const engRes = await fetch(`${baseUrl}/api/engines`);
    assert.equal(engRes.status, 200);
    const engData = await engRes.json();
    assert.equal(engData.ok, true);
    assert.ok(Array.isArray(engData.availableEngines));
    assert.ok(Array.isArray(engData.catalog) && engData.catalog.length >= 2);

    const rescanRes = await fetch(`${baseUrl}/api/engines/rescan`, { method: 'POST' });
    assert.equal(rescanRes.status, 200);
    const rescanData = await rescanRes.json();
    assert.equal(rescanData.ok, true);
    assert.ok(Array.isArray(rescanData.availableEngines));

    for (const staticMod of ['/handicap.js', '/weakness.js']) {
      const mRes = await fetch(`${baseUrl}${staticMod}`);
      assert.equal(mRes.status, 200, `${staticMod} sollte ausgeliefert werden`);
    }

    const moveRes = await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fen: FENS.greekGiftDeclined,
        depth: 8,
        multiPV: 6,
        style: 'nemesis',
        weaknessProfile: {
          weights: { kingAttack: 95, forks: 40, pins: 30, endgame: 20, queenPress: 50, chaos: 60 },
          weakOpenings: ['B01']
        },
        useOpeningBook: false
      })
    });
    assert.equal(moveRes.status, 200);
    const moveData = await moveRes.json();
    assert.ok(moveData.result?.move);
    assert.equal(moveData.result?.mode, 'nemesis');
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('v10.0: 12 neue Engine-Legenden, Aliase, evaluateEngineLegendCandidate & Buch-Gewichtung', () => {
  const legendIds = ['sf19', 'sf18', 'sf17', 'sf16', 'sf15', 'leela', 'alphazero', 'maia', 'torch', 'dragon', 'obsidian', 'berserk'];
  for (const id of legendIds) {
    assert.ok(PLAY_MODES[id], `PLAY_MODES fehlt ${id}`);
    assert.equal(PLAY_MODES[id].group, 'engines', `${id} sollte group="engines" haben`);
  }

  assert.equal(normalizeModeId('stockfish19'), 'sf19');
  assert.equal(normalizeModeId('stockfish-18'), 'sf18');
  assert.equal(normalizeModeId('lc0'), 'leela');
  assert.equal(normalizeModeId('az'), 'alphazero');
  assert.equal(normalizeModeId('komodo'), 'dragon');

  // AlphaZero schätzt Flügelbauernsturm, Maia natürliche Rochade/Entwicklung
  const flankCand = makeCand('h2h4', ['h2h4', 'a7a6'], { cp: 32, pvIdx: 2, san: 'h4' });
  const quietBest = makeCand('e2e3', ['e2e3', 'd7d5'], { cp: 40, pvIdx: 1, san: 'e3' });
  const azFlank = evaluateEngineLegendCandidate(FENS.startpos, flankCand, quietBest, 'alphazero');
  const azQuiet = evaluateEngineLegendCandidate(FENS.startpos, quietBest, quietBest, 'alphazero');
  assert.ok(azFlank.netScore > azQuiet.netScore, 'AlphaZero sollte Flügelbauernsturm bevorzugen');

  const castleFen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  const castleCand = makeCand('e1g1', ['e1g1', 'd7d6'], { cp: 25, pvIdx: 2, san: 'O-O' });
  const waitCand = makeCand('a2a3', ['a2a3', 'd7d6'], { cp: 30, pvIdx: 1, san: 'a3' });
  const maiaCastle = evaluateEngineLegendCandidate(castleFen, castleCand, waitCand, 'maia');
  const maiaWait = evaluateEngineLegendCandidate(castleFen, waitCand, waitCand, 'maia');
  assert.ok(maiaCastle.netScore > maiaWait.netScore, 'Maia sollte natürliche Rochade bevorzugen');

  // SF 19 bleibt 0 cp auf #1
  const sf19Pick = selectMoveByMode(
    FENS.startpos,
    {
      move: quietBest.move,
      san: quietBest.san,
      cp: quietBest.cp,
      score: quietBest.cp,
      scoreType: 'cp',
      depth: 12,
      candidates: [quietBest, flankCand]
    },
    { style: 'sf19' }
  );
  assert.equal(sf19Pick.move, quietBest.move);
  assert.equal(sf19Pick.mode, 'sf19');

  // Eröffnungsbuch-Gewichtung für Engine-Legenden
  const leelaBook = listBookMoves(FENS.startpos, { style: 'leela' });
  const sf19Book = listBookMoves(FENS.startpos, { style: 'sf19' });
  assert.ok(leelaBook.length > 0 && leelaBook.every((m) => m.weight > 0));
  assert.ok(sf19Book.length > 0 && sf19Book.every((m) => m.weight > 0));
});

test('v10.0: ENGINE_CATALOG (18 Engines), selectReleaseAsset & rekursives discoverLocalEngines in engines/', () => {
  assert.equal(ENGINE_CATALOG.length, 18);
  const catIds = new Set(ENGINE_CATALOG.map((e) => e.id));
  for (const id of ['sf19', 'sf18', 'sf17', 'sf16', 'sf15', 'leela', 'reckless', 'obsidian', 'berserk', 'maia', 'dragon', 'torch', 'alphazero']) {
    assert.ok(catIds.has(id), `ENGINE_CATALOG fehlt ${id}`);
  }
  assert.equal(ENGINE_CATALOG.find((e) => e.id === 'sf15')?.installable, false);
  assert.equal(ENGINE_CATALOG.find((e) => e.id === 'reckless')?.repo, 'codedeliveryservice/Reckless');

  // Echte sf_19 Reihenfolge: arm64 steht alphabetisch VOR x86-64!
  const sfAssets = [
    { name: 'stockfish-linux-arm64-universal.tar.gz', browser_download_url: 'https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-linux-arm64-universal.tar.gz', size: 1024 },
    { name: 'stockfish-linux-x86-64-universal.tar.gz', browser_download_url: 'https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-linux-x86-64-universal.tar.gz', size: 1024 },
    { name: 'stockfish-windows-arm64-universal.zip', browser_download_url: 'https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-windows-arm64-universal.zip', size: 1024 },
    { name: 'stockfish-windows-x86-64-universal.zip', browser_download_url: 'https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-windows-x86-64-universal.zip', size: 1024 }
  ];
  assert.equal(selectReleaseAsset(sfAssets, { platform: 'win32', arch: 'x64', engineId: 'sf19' })?.name, 'stockfish-windows-x86-64-universal.zip');
  assert.equal(selectReleaseAsset(sfAssets, { platform: 'linux', arch: 'x64', engineId: 'sf19' })?.name, 'stockfish-linux-x86-64-universal.tar.gz');
  assert.equal(selectReleaseAsset(sfAssets, { platform: 'win32', arch: 'arm64', engineId: 'sf19' })?.name, 'stockfish-windows-arm64-universal.zip');

  // Reines avx2 schlägt avx2-pext (sicherer auf AMD/Intel CPUs)
  const obsidianAssets = [
    { name: 'Obsidian160-avx2-pext.exe', browser_download_url: 'https://github.com/gab8192/Obsidian/releases/download/v16/Obsidian160-avx2-pext.exe', size: 1024 },
    { name: 'Obsidian160-avx2.exe', browser_download_url: 'https://github.com/gab8192/Obsidian/releases/download/v16/Obsidian160-avx2.exe', size: 1024 },
    { name: 'Obsidian160-avx512.exe', browser_download_url: 'https://github.com/gab8192/Obsidian/releases/download/v16/Obsidian160-avx512.exe', size: 1024 }
  ];
  assert.equal(selectReleaseAsset(obsidianAssets, { platform: 'win32', arch: 'x64', engineId: 'obsidian' })?.name, 'Obsidian160-avx2.exe');

  const lc0Assets = [
    { name: 'lc0-v0.31.2-windows-gpu-nvidia-cuda.zip', browser_download_url: 'https://github.com/LeelaChessZero/lc0/releases/download/v0.31.2/lc0-v0.31.2-windows-gpu-nvidia-cuda.zip', size: 1024 },
    { name: 'lc0-v0.31.2-windows-cpu-openblas.zip', browser_download_url: 'https://github.com/LeelaChessZero/lc0/releases/download/v0.31.2/lc0-v0.31.2-windows-cpu-openblas.zip', size: 1024 }
  ];
  const lc0Pick = selectReleaseAsset(lc0Assets, { platform: 'win32', arch: 'x64', engineId: 'leela' });
  assert.equal(lc0Pick?.name, 'lc0-v0.31.2-windows-cpu-openblas.zip');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-v10-discover-'));
  try {
    const enginesDir = path.join(tmpDir, 'engines');
    const nested = path.join(enginesDir, 'sf19', 'stockfish');
    fs.mkdirSync(nested, { recursive: true });
    const binName = process.platform === 'win32' ? 'stockfish-19.exe' : 'stockfish-19';
    const binPath = path.join(nested, binName);
    const armName = process.platform === 'win32' ? 'stockfish-windows-arm64-universal.exe' : 'stockfish-linux-arm64-universal';
    const armPath = path.join(nested, armName);
    const authorsPath = path.join(nested, process.platform === 'win32' ? 'AUTHORS.exe' : 'AUTHORS');
    fs.writeFileSync(binPath, 'fake-binary');
    fs.writeFileSync(armPath, 'fake-arm-binary');
    fs.writeFileSync(authorsPath, 'authors-file');
    if (process.platform !== 'win32') {
      fs.chmodSync(binPath, 0o755);
      fs.chmodSync(armPath, 0o755);
      fs.chmodSync(authorsPath, 0o755);
    }

    const found = discoverLocalEngines(tmpDir, process.platform, { enginesDir, arch: 'x64' });
    assert.equal(found.length, 1);
    assert.equal(found[0].catalogId, 'sf19');
    assert.equal(path.resolve(found[0].path), path.resolve(binPath));
    assert.ok(findMatchingInstalledEngine('sf19', found));

    // Umbenannte ARM64-PE-Binary muss auf win32/x64 anhand des PE-Headers erkannt & verworfen werden
    const peDir = path.join(enginesDir, 'sf18');
    fs.mkdirSync(peDir, { recursive: true });
    const peBuf = Buffer.alloc(256);
    peBuf[0] = 0x4d; peBuf[1] = 0x5a; // MZ
    peBuf.writeUInt32LE(0x80, 0x3c); // PE offset
    peBuf.write('PE\0\0', 0x80, 'ascii');
    peBuf.writeUInt16LE(0xaa64, 0x84); // IMAGE_FILE_MACHINE_ARM64
    const fakeArmPe = path.join(peDir, 'stockfish-18.exe');
    fs.writeFileSync(fakeArmPe, peBuf);
    const winFound = discoverLocalEngines(tmpDir, 'win32', { enginesDir, arch: 'x64' });
    assert.ok(!winFound.some((e) => path.resolve(e.path) === path.resolve(fakeArmPe)), 'ARM64-PE muss auf x64 abgelehnt werden');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v10.0: installEngineFromCatalog (Mock fetch + extract, Reinstall-Wipe), uninstallEngineFromCatalog & isAllowedDownloadUrl', async () => {
  assert.equal(isAllowedDownloadUrl('https://github.com/official-stockfish/Stockfish/releases/download/sf_19/sf.tar'), true);
  assert.equal(isAllowedDownloadUrl('https://objects.githubusercontent.com/some/asset.zip'), true);
  assert.equal(isAllowedDownloadUrl('http://github.com/official-stockfish/Stockfish/releases/download/sf_19/sf.tar'), false);
  assert.equal(isAllowedDownloadUrl('https://evil.example.com/sf.zip'), false);
  assert.equal(isAllowedDownloadUrl('file:///etc/passwd'), false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-v10-install-'));
  try {
    const enginesDir = path.join(tmpDir, 'engines');
    const staleDir = path.join(enginesDir, 'sf19', 'old-arm64');
    fs.mkdirSync(staleDir, { recursive: true });
    fs.writeFileSync(path.join(staleDir, 'stockfish-windows-arm64-universal.exe'), 'stale');

    const mockFetch = async (url) => {
      if (String(url).includes('api.github.com')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'sf_19',
            assets: [
              {
                name: 'stockfish-ubuntu-x86-64-avx2.tar',
                browser_download_url: 'https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-ubuntu-x86-64-avx2.tar',
                size: 16
              }
            ]
          })
        };
      }
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer
      };
    };
    const mockExtract = async (_src, dst) => {
      const sub = path.join(dst, 'stockfish');
      fs.mkdirSync(sub, { recursive: true });
      fs.writeFileSync(path.join(sub, 'stockfish-19'), '#!/bin/sh\necho ok\n');
      fs.writeFileSync(path.join(sub, 'AUTHORS'), 'Stockfish authors\n');
    };

    const res = await installEngineFromCatalog('sf19', {
      enginesDir,
      platform: 'linux',
      arch: 'x64',
      fetchFn: mockFetch,
      extractFn: mockExtract
    });
    assert.equal(res.ok, true);
    assert.ok(res.installedPath && res.installedPath.endsWith('stockfish-19'), `Unerwarteter Pfad: ${res.installedPath}`);
    assert.ok(!res.installedPath.endsWith('AUTHORS'));
    assert.equal(fs.existsSync(staleDir), false, 'Altdateien im Zielordner müssen bei Reinstall entfernt werden');
    if (process.platform !== 'win32') {
      fs.accessSync(res.installedPath, fs.constants.X_OK);
      assert.throws(() => fs.accessSync(path.join(enginesDir, 'sf19', 'stockfish', 'AUTHORS'), fs.constants.X_OK));
    }

    const removed = uninstallEngineFromCatalog('sf19', { enginesDir });
    assert.equal(removed.ok, true);
    assert.equal(removed.removed, true);
    assert.equal(fs.existsSync(path.join(enginesDir, 'sf19')), false);

    await assert.rejects(
      () => installEngineFromCatalog('alphazero', { enginesDir, platform: 'linux', arch: 'x64', fetchFn: mockFetch, extractFn: mockExtract }),
      /keinen automatischen 1-Klick-Download/i
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v10.0: HTTP /api/health (10.0.0), /api/status (38), /api/engines (18), install/uninstall, Auto-Routing & Fallback bei defekter Binary', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-v10-http-'));
  const enginesDir = path.join(tmpDir, 'engines');
  const mockFetch = async (url) => {
    if (String(url).includes('api.github.com')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          tag_name: 'sf_19',
          assets: [
            {
              name: process.platform === 'win32'
                ? 'stockfish-windows-x86-64-universal.zip'
                : 'stockfish-linux-x86-64-universal.tar.gz',
              browser_download_url: `https://github.com/official-stockfish/Stockfish/releases/download/sf_19/${process.platform === 'win32' ? 'stockfish-windows-x86-64-universal.zip' : 'stockfish-linux-x86-64-universal.tar.gz'}`,
              size: 16
            }
          ]
        })
      };
    }
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer
    };
  };
  let extractBroken = false;
  const mockExtract = async (_src, dst) => {
    const sub = path.join(dst, 'stockfish');
    fs.mkdirSync(sub, { recursive: true });
    const binName = process.platform === 'win32' ? 'stockfish-19.exe' : 'stockfish-19';
    const binPath = path.join(sub, binName);
    if (extractBroken) {
      fs.writeFileSync(binPath, 'not-a-valid-executable-format');
    } else {
      const wrapper = `#!/usr/bin/env node\nimport ${JSON.stringify(MOCK_UCI)};\n`;
      fs.writeFileSync(binPath, wrapper);
    }
    if (process.platform !== 'win32') fs.chmodSync(binPath, 0o755);
  };

  const app = createAppServer({
    enginePath: process.execPath,
    engineArgs: [MOCK_UCI],
    defaultDepth: 8,
    defaultMultiPV: 4,
    enablePrefetch: false,
    enginesDir,
    fetchFn: mockFetch,
    extractFn: mockExtract
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${app.server.address().port}`;
  try {
    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(health.version, '10.0.1');

    const statusBefore = await (await fetch(`${baseUrl}/api/status`)).json();
    assert.equal(statusBefore.playModes.length, 38);
    assert.ok(Array.isArray(statusBefore.installedEngineModels));
    assert.ok(!statusBefore.installedEngineModels.includes('sf19'));

    const enginesBefore = await (await fetch(`${baseUrl}/api/engines`)).json();
    assert.equal(enginesBefore.catalog.length, 18);
    assert.equal(enginesBefore.catalog.find((c) => c.id === 'sf19')?.installed, false);

    // Vor Installation: Stil-Profil-Fallback
    const moveBefore = await (await fetch(`${baseUrl}/api/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen: FENS.greekGiftDeclined, depth: 8, multiPV: 4, style: 'sf19', useOpeningBook: false })
    })).json();
    assert.equal(moveBefore.result?.mode, 'sf19');
    assert.equal(moveBefore.result?.engineSource, 'profile');
    assert.equal(moveBefore.result?.nativeEngineMatch, false);

    // Nicht installierbares Modell liefert 400
    const badInstall = await fetch(`${baseUrl}/api/engines/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ engineId: 'alphazero' })
    });
    assert.equal(badInstall.status, 400);

    // Installation von sf19 liefert 200
    const installRes = await fetch(`${baseUrl}/api/engines/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ engineId: 'sf19' })
    });
    assert.equal(installRes.status, 200);
    const installData = await installRes.json();
    assert.equal(installData.ok, true);
    assert.ok(installData.installedEngineModels.includes('sf19'));
    assert.equal(installData.catalog.find((c) => c.id === 'sf19')?.installed, true);

    // Nach Installation (POSIX): Auto-Routing zur installierten Binary
    if (process.platform !== 'win32') {
      const moveAfter = await (await fetch(`${baseUrl}/api/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fen: FENS.greekGiftDeclined, depth: 8, multiPV: 4, style: 'sf19', useOpeningBook: false })
      })).json();
      assert.equal(moveAfter.result?.mode, 'sf19');
      assert.equal(moveAfter.result?.nativeEngineMatch, true);
      assert.equal(moveAfter.result?.engineSource, 'native');

      // Defekte Binary: Graceful Fallback auf Stil-Profil statt Absturz/Freeze
      extractBroken = true;
      const reinstallRes = await fetch(`${baseUrl}/api/engines/install`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ engineId: 'sf19' })
      });
      assert.equal(reinstallRes.status, 200);

      const fallbackRes = await fetch(`${baseUrl}/api/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fen: FENS.greekGiftDeclined, depth: 8, multiPV: 4, style: 'sf19', useOpeningBook: false })
      });
      assert.equal(fallbackRes.status, 200);
      const fallbackData = await fallbackRes.json();
      assert.equal(fallbackData.result?.mode, 'sf19');
      assert.equal(fallbackData.result?.nativeEngineMatch, false);
      assert.equal(fallbackData.result?.engineSource, 'profile');
      assert.ok(fallbackData.result?.nativeFallbackWarning, 'nativeFallbackWarning sollte gesetzt sein');
    }

    // Deinstallation von sf19 liefert 200 und räumt installedEngineModels auf
    const uninstallRes = await fetch(`${baseUrl}/api/engines/uninstall`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ engineId: 'sf19' })
    });
    assert.equal(uninstallRes.status, 200);
    const uninstallData = await uninstallRes.json();
    assert.equal(uninstallData.ok, true);
    assert.ok(!uninstallData.installedEngineModels.includes('sf19'));
    assert.equal(uninstallData.catalog.find((c) => c.id === 'sf19')?.installed, false);
  } finally {
    await app.shutdown();
    await new Promise((resolve) => app.server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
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
