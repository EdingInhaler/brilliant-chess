import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Chess } from 'chess.js';
import {
  BrilliantEngine,
  START_FEN,
  classifyMove,
  computeAccuracy,
  discoverLocalEngines,
  fetchOnlineGames,
  getRecommendedHardware,
  pickBookMove,
  pickMoveForStyle,
  resolveEnginePath
} from './brilliantEngine.js';
import { isBookPosition } from './openings.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const CHESS_JS_ESM = path.join(__dirname, 'node_modules', 'chess.js', 'dist', 'esm', 'chess.js');
const OPENINGS_JS = path.join(__dirname, 'openings.js');
const PUZZLES_JS = path.join(__dirname, 'puzzles.js');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function parseEngineArgs(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.map(String);
    } catch {
      // Fallback auf Whitespace-Splitting
    }
  }
  return trimmed.split(/\s+/);
}

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function fenCore4(fen) {
  return String(fen || '').trim().split(/\s+/).slice(0, 4).join(' ');
}

function readJsonBody(req, maxBytes = 262144) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new Error('Anfrage ist zu groß'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Ungültiges JSON im Request-Body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function writeSse(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function serveFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        sendJson(res, 404, { error: 'Datei nicht gefunden' });
      } else {
        sendJson(res, 500, { error: 'Fehler beim Lesen der Datei' });
      }
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
  });
}

function loadConfigFile(configFile) {
  if (!configFile) return {};
  try {
    if (!fs.existsSync(configFile)) return {};
    const raw = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function saveConfigFile(configFile, data) {
  if (!configFile) return;
  try {
    fs.writeFileSync(configFile, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  } catch {
    // non-fatal
  }
}

export function createAppServer(options = {}) {
  const hw = getRecommendedHardware();
  const fetchFn = typeof options.fetchFn === 'function' ? options.fetchFn : fetch;
  const configFile = options.configFile !== undefined
    ? options.configFile
    : (options.enginePath ? null : path.join(__dirname, '.engine-config.json'));
  const persisted = loadConfigFile(configFile);

  let resolvedEnginePath = resolveEnginePath(options.enginePath);
  if (
    !options.enginePath &&
    !(process.env.ENGINE_PATH && process.env.ENGINE_PATH.trim()) &&
    typeof persisted.enginePath === 'string' &&
    persisted.enginePath.trim()
  ) {
    const available = discoverLocalEngines(__dirname);
    const matched = available.find((e) => e.path === persisted.enginePath.trim());
    if (matched) resolvedEnginePath = matched.path;
  }

  const engineArgs = parseEngineArgs(options.engineArgs ?? process.env.ENGINE_ARGS);
  const defaultDepth = clampInt(options.defaultDepth ?? process.env.ENGINE_DEPTH, 1, 30, 20);
  const defaultMultiPV = clampInt(options.defaultMultiPV ?? process.env.ENGINE_MULTIPV, 1, 12, 4);
  const timeoutMs = clampInt(options.timeoutMs ?? process.env.ENGINE_TIMEOUT_MS, 500, 120000, 60000);
  const initThreads = clampInt(process.env.ENGINE_THREADS ?? persisted.threads, 1, 64, hw.threads);
  const initHash = clampInt(process.env.ENGINE_HASH ?? persisted.hash, 1, 4096, hw.hash);
  const initSyzygy = typeof (process.env.SYZYGY_PATH ?? persisted.syzygyPath) === 'string'
    ? String(process.env.SYZYGY_PATH ?? persisted.syzygyPath).trim()
    : '';

  const engine = new BrilliantEngine({
    enginePath: resolvedEnginePath,
    engineArgs,
    defaultDepth,
    defaultMultiPV,
    timeoutMs,
    threads: initThreads,
    hash: initHash,
    syzygyPath: initSyzygy
  });

  let lastError = null;

  async function ensureEngine() {
    try {
      await engine.init();
      lastError = null;
      return engine;
    } catch (err) {
      lastError = err.message || String(err);
      throw err;
    }
  }

  function validateFenPayload(body) {
    const fen = typeof body.fen === 'string' ? body.fen.trim() : '';
    if (!fen) {
      return { error: 'Parameter "fen" fehlt oder ist leer.' };
    }
    let chess;
    try {
      chess = new Chess(fen);
    } catch (err) {
      return { error: `Ungültige FEN: ${err.message}` };
    }
    return { fen, chess };
  }

  function parseUciMovesParam(raw) {
    if (Array.isArray(raw)) {
      return raw.map((m) => String(m || '').trim()).filter(Boolean);
    }
    if (typeof raw === 'string' && raw.trim()) {
      return raw.split(/[,\s]+/).map((m) => m.trim()).filter(Boolean);
    }
    return null;
  }

  function buildSearchOpts(src) {
    const searchOpts = {
      depth: clampInt(src.depth, 1, 30, defaultDepth),
      multiPV: clampInt(src.multiPV, 1, 12, defaultMultiPV),
      brilliantToleranceCp: clampInt(src.brilliantToleranceCp, 0, 300, 30),
      brilliantHunt: src.brilliantHunt !== false && src.brilliantHunt !== 'false',
      deepVerify: src.deepVerify !== false && src.deepVerify !== 'false',
      infinite: src.infinite === true || src.infinite === 'true',
      architectMode: src.architectMode === true || src.architectMode === 'true'
    };
    if (src.architectMaxLossCp !== undefined && src.architectMaxLossCp !== null && src.architectMaxLossCp !== '') {
      searchOpts.architectMaxLossCp = clampInt(src.architectMaxLossCp, 0, 25, 10);
    }
    if (typeof src.baseFen === 'string' && src.baseFen.trim()) {
      searchOpts.baseFen = src.baseFen.trim();
    }
    const moves = parseUciMovesParam(src.uciMoves ?? src.moves);
    if (moves && moves.length > 0) {
      searchOpts.uciMoves = moves;
    }
    if (src.movetime !== undefined && src.movetime !== null && src.movetime !== '') {
      searchOpts.movetime = clampInt(src.movetime, 50, 30000, 1500);
    }
    return searchOpts;
  }

  async function handleSearch(req, res, { isMove = false } = {}) {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }

    const { fen, chess, error } = validateFenPayload(body);
    if (error) return sendJson(res, 400, { error });

    if (chess.moves().length === 0) {
      return sendJson(res, 200, { gameOver: true, result: null });
    }

    const style = typeof body.style === 'string' ? body.style : 'tal';
    const elo = clampInt(body.elo, 800, 2600, 1600);
    const reqArchitect = body.architectMode === true || body.architectMode === 'true' || style === 'architect';

    // Optionales eingebautes / lokales Eröffnungsbuch für sofortige, abwechslungsreiche Partien
    if (isMove && body.useOpeningBook === true) {
      const book = pickBookMove(fen, { style: reqArchitect ? 'architect' : style });
      if (book) {
        return sendJson(res, 200, {
          gameOver: false,
          result: {
            move: book.move,
            san: book.san,
            from: book.from,
            to: book.to,
            promotion: book.promotion,
            isBrilliant: false,
            isBrilliantSetup: false,
            isBook: true,
            score: 0,
            scoreType: 'cp',
            cp: 0,
            mateIn: null,
            scoreWhite: 0,
            mateWhite: null,
            wdlWhite: null,
            depth: 0,
            pv: [book.move],
            pvSan: [book.san],
            reason: `Eröffnungsbuch: ${book.eco ? `${book.eco} ` : ''}${book.openingName}`,
            bestMove: book.move,
            candidates: []
          },
          engineName: engine.engineName,
          supportsMultiPV: engine.supportsMultiPV
        });
      }
    }

    const ac = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) ac.abort();
    });

    const searchOpts = {
      ...buildSearchOpts(body),
      infinite: false,
      preempt: isMove ? false : body.preempt !== false,
      signal: ac.signal
    };
    if (reqArchitect) {
      searchOpts.architectMode = true;
      searchOpts.brilliantHunt = true;
    }
    if (isMove) {
      searchOpts.deepVerify = body.deepVerify !== false;
      searchOpts.softTimeMs = clampInt(body.softTimeMs, 400, 30000, 6000);
      searchOpts.fastForcedMove = true;
      searchOpts.smartStop = !searchOpts.movetime;
      if (searchOpts.architectMode) {
        searchOpts.brilliantHunt = true;
        searchOpts.multiPV = Math.max(searchOpts.multiPV, 5);
      } else if (style === 'gm' || !searchOpts.brilliantHunt) {
        searchOpts.multiPV = Math.min(searchOpts.multiPV, 2);
      }
    }

    try {
      const eng = await ensureEngine();
      if (isMove && style === 'human') {
        if (eng.supportsLimitStrength) {
          searchOpts.limitStrength = { enabled: true, elo };
        } else {
          // Realistischer Elo-Fallback für Engines ohne natives UCI_LimitStrength
          if (elo < 1200) {
            searchOpts.depth = Math.min(searchOpts.depth, 8);
            searchOpts.multiPV = Math.max(searchOpts.multiPV, 10);
          } else if (elo < 1700) {
            searchOpts.depth = Math.min(searchOpts.depth, 12);
            searchOpts.multiPV = Math.max(searchOpts.multiPV, 8);
          } else if (elo < 2100) {
            searchOpts.depth = Math.min(searchOpts.depth, 16);
            searchOpts.multiPV = Math.max(searchOpts.multiPV, 6);
          }
        }
      }

      let result = await eng.analyze(fen, searchOpts);
      if (isMove && result) {
        result = pickMoveForStyle(fen, result, {
          style,
          elo,
          nativeEloActive: Boolean(result.nativeEloActive)
        });
      }
      if (isMove && !options.enginePath && options.enablePrefetch !== false && result && !result.isBook && result.pv?.length >= 2) {
        try {
          const pChess = new Chess(fen);
          const m1 = pChess.move({ from: result.pv[0].slice(0, 2), to: result.pv[0].slice(2, 4), ...(result.pv[0][4] ? { promotion: result.pv[0][4] } : {}) });
          const m2 = m1 ? pChess.move({ from: result.pv[1].slice(0, 2), to: result.pv[1].slice(2, 4), ...(result.pv[1][4] ? { promotion: result.pv[1][4] } : {}) }) : null;
          if (m2 && !pChess.isGameOver()) {
            const nextMoves = Array.isArray(searchOpts.uciMoves)
              ? [...searchOpts.uciMoves, result.pv[0], result.pv[1]]
              : null;
            eng.prefetchPosition(pChess.fen(), {
              depth: Math.min(searchOpts.depth, 16),
              multiPV: searchOpts.architectMode ? Math.max(searchOpts.multiPV, 5) : Math.min(searchOpts.multiPV, 4),
              brilliantHunt: searchOpts.brilliantHunt,
              brilliantToleranceCp: searchOpts.brilliantToleranceCp,
              architectMode: searchOpts.architectMode,
              baseFen: searchOpts.baseFen,
              uciMoves: nextMoves
            });
          }
        } catch {
          // Prefetch ist rein opportunistisch
        }
      }
      lastError = null;
      return sendJson(res, 200, {
        gameOver: result === null,
        result,
        engineName: eng.engineName,
        supportsMultiPV: eng.supportsMultiPV
      });
    } catch (err) {
      if (err?.name === 'AbortError' || ac.signal.aborted) {
        if (!res.writableEnded) return sendJson(res, 499, { aborted: true });
        return;
      }
      lastError = err.message || String(err);
      return sendJson(res, 503, { error: lastError });
    }
  }

  async function handleAnalyzeStream(reqUrl, res) {
    const fenParam = (reqUrl.searchParams.get('fen') || '').trim();
    const { fen, chess, error } = validateFenPayload({ fen: fenParam });
    if (error) return sendJson(res, 400, { error });

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.flushHeaders?.();

    if (chess.moves().length === 0) {
      writeSse(res, 'done', { gameOver: true, result: null });
      res.end();
      return;
    }

    const ac = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) ac.abort();
    });

    const params = {
      depth: reqUrl.searchParams.get('depth'),
      multiPV: reqUrl.searchParams.get('multiPV'),
      brilliantToleranceCp: reqUrl.searchParams.get('brilliantToleranceCp'),
      brilliantHunt: reqUrl.searchParams.get('brilliantHunt'),
      deepVerify: reqUrl.searchParams.get('deepVerify'),
      infinite: reqUrl.searchParams.get('infinite'),
      architectMode: reqUrl.searchParams.get('architectMode'),
      architectMaxLossCp: reqUrl.searchParams.get('architectMaxLossCp'),
      baseFen: reqUrl.searchParams.get('baseFen'),
      moves: reqUrl.searchParams.get('moves')
    };
    const searchOpts = {
      ...buildSearchOpts(params),
      preempt: true,
      signal: ac.signal
    };
    if (searchOpts.architectMode) {
      searchOpts.brilliantHunt = true;
      searchOpts.multiPV = Math.max(searchOpts.multiPV, 5);
    }

    try {
      const eng = await ensureEngine();
      const finalResult = await eng.analyzeStream(fen, searchOpts, (partial) => {
        writeSse(res, 'progress', {
          result: partial,
          engineName: eng.engineName,
          supportsMultiPV: eng.supportsMultiPV
        });
      });
      lastError = null;
      if (!ac.signal.aborted && !res.writableEnded) {
        writeSse(res, 'done', {
          gameOver: finalResult === null,
          result: finalResult,
          engineName: eng.engineName,
          supportsMultiPV: eng.supportsMultiPV
        });
        if (!options.enginePath && !searchOpts.infinite && options.enablePrefetch !== false && finalResult?.pv?.length >= 1) {
          try {
            const pChess = new Chess(fen);
            const mv = finalResult.pv[0];
            const m1 = pChess.move({ from: mv.slice(0, 2), to: mv.slice(2, 4), ...(mv[4] ? { promotion: mv[4] } : {}) });
            if (m1 && !pChess.isGameOver()) {
              const nextMoves = Array.isArray(searchOpts.uciMoves) ? [...searchOpts.uciMoves, mv] : null;
              eng.prefetchPosition(pChess.fen(), {
                depth: Math.min(searchOpts.depth, 16),
                multiPV: searchOpts.architectMode ? Math.max(searchOpts.multiPV, 5) : Math.min(searchOpts.multiPV, 4),
                brilliantHunt: searchOpts.brilliantHunt,
                brilliantToleranceCp: searchOpts.brilliantToleranceCp,
                architectMode: searchOpts.architectMode,
                baseFen: searchOpts.baseFen,
                uciMoves: nextMoves
              });
            }
          } catch {
            // Prefetch ist rein opportunistisch
          }
        }
      }
    } catch (err) {
      if (err?.name !== 'AbortError' && !ac.signal.aborted) {
        lastError = err.message || String(err);
        writeSse(res, 'error', { error: lastError });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
  }

  async function handleThreat(req, res) {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }

    const { fen, error } = validateFenPayload(body);
    if (error) return sendJson(res, 400, { error });

    const ac = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) ac.abort();
    });

    try {
      const eng = await ensureEngine();
      const threat = await eng.analyzeThreat(fen, {
        depth: clampInt(body.depth, 4, 12, 10),
        softTimeMs: 450,
        signal: ac.signal
      });
      return sendJson(res, 200, { threat });
    } catch (err) {
      if (err?.name === 'AbortError' || ac.signal.aborted) {
        if (!res.writableEnded) return sendJson(res, 499, { aborted: true });
        return;
      }
      lastError = err.message || String(err);
      return sendJson(res, 503, { error: lastError });
    }
  }

  async function handleReview(req, res) {
    let body;
    try {
      body = await readJsonBody(req, 524288);
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }

    const fens = Array.isArray(body.fens) ? body.fens : [];
    const moves = Array.isArray(body.moves) ? body.moves : [];
    if (fens.length < 2 || moves.length !== fens.length - 1) {
      return sendJson(res, 400, {
        error: 'Ungültige Review-Daten: "fens" muss genau moves.length + 1 Einträge haben.'
      });
    }

    const reviewDepth = clampInt(body.depth, 4, 24, 16);
    const reviewMultiPV = clampInt(body.multiPV, 2, 6, 2);
    const startsFromStandard = fenCore4(fens[0]) === fenCore4(START_FEN);

    res.writeHead(200, {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    });
    res.flushHeaders?.();

    const ac = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) ac.abort();
    });

    const writeLine = (obj) => {
      if (!res.writableEnded) res.write(`${JSON.stringify(obj)}\n`);
    };

    try {
      const eng = await ensureEngine();
      const whiteLosses = [];
      const blackLosses = [];
      const counts = {
        w: { book: 0, brilliant: 0, great: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
        b: { book: 0, brilliant: 0, great: 0, best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 }
      };
      const brilliants = [];
      const missedBrilliants = [];

      const evalCache = new Map();
      const evalPos = async (idx) => {
        if (evalCache.has(idx)) return evalCache.get(idx);
        const r = await eng.analyze(fens[idx], {
          depth: reviewDepth,
          multiPV: reviewMultiPV,
          baseFen: fens[0],
          uciMoves: moves.slice(0, idx),
          deepVerify: reviewDepth >= 10,
          skipSetup: true,
          skipSetupVerify: true,
          softTimeMs: 1200,
          brilliantHunt: true,
          preempt: false,
          signal: ac.signal
        });
        evalCache.set(idx, r);
        return r;
      };

      const sanHistory = [];
      let prevAnalysis = null;

      for (let i = 0; i < moves.length; i++) {
        if (ac.signal.aborted) break;
        const fenBefore = fens[i];
        const fenAfter = fens[i + 1];
        const playedUci = String(moves[i] || '').toLowerCase();

        let moverColor = 'w';
        let san = playedUci;
        try {
          const c = new Chess(fenBefore);
          moverColor = c.turn();
          const m = c.move({
            from: playedUci.slice(0, 2),
            to: playedUci.slice(2, 4),
            ...(playedUci[4] ? { promotion: playedUci[4] } : {})
          });
          if (m) san = m.san;
        } catch {
          // ignore
        }

        sanHistory.push(san);
        const isBook = startsFromStandard && isBookPosition(sanHistory);

        let cls = null;
        let nextAnalysis = null;
        let analysisForRow = null;

        if (isBook) {
          cls = classifyMove({ fenBefore, playedUci, analysisBefore: null, analysisAfter: null, isBook: true });
          counts[moverColor].book += 1;
          prevAnalysis = null;
        } else {
          if (!prevAnalysis) {
            prevAnalysis = await evalPos(i);
            if (ac.signal.aborted) break;
          }
          nextAnalysis = await evalPos(i + 1);
          if (ac.signal.aborted) break;
          analysisForRow = prevAnalysis;

          cls = prevAnalysis
            ? classifyMove({
                fenBefore,
                playedUci,
                analysisBefore: prevAnalysis,
                analysisAfter: nextAnalysis
              })
            : null;

          if (cls) {
            if (moverColor === 'w') whiteLosses.push(cls.winLoss);
            else blackLosses.push(cls.winLoss);
            if (counts[moverColor][cls.type] !== undefined) {
              counts[moverColor][cls.type] += 1;
            }
            if (cls.type === 'brilliant') {
              brilliants.push({
                ply: i + 1,
                color: moverColor,
                san,
                fen: fenBefore,
                move: playedUci,
                motif: cls.motif,
                reason: cls.reason || prevAnalysis?.reason
              });
            } else if (cls.missedBrilliant) {
              missedBrilliants.push({
                ply: i + 1,
                color: moverColor,
                playedSan: san,
                bestSan: cls.bestSan,
                bestMove: cls.bestMove,
                fen: fenBefore
              });
            }
          }
          prevAnalysis = nextAnalysis;
        }

        writeLine({
          type: 'progress',
          index: i,
          total: moves.length,
          ply: {
            ply: i + 1,
            color: moverColor,
            move: playedUci,
            san,
            fenBefore,
            fenAfter,
            scoreWhite: isBook
              ? 0
              : (nextAnalysis ? nextAnalysis.scoreWhite : (analysisForRow?.scoreWhite ?? 0)),
            mateWhite: isBook ? null : (nextAnalysis ? nextAnalysis.mateWhite : null),
            classification: cls,
            bestAnalysis: analysisForRow
          }
        });
      }

      if (!ac.signal.aborted) {
        writeLine({
          type: 'done',
          summary: {
            whiteAccuracy: computeAccuracy(whiteLosses),
            blackAccuracy: computeAccuracy(blackLosses),
            counts,
            brilliants,
            missedBrilliants
          }
        });
      }
    } catch (err) {
      if (err?.name !== 'AbortError' && !ac.signal.aborted) {
        lastError = err.message || String(err);
        writeLine({ type: 'error', error: lastError });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
  }

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = reqUrl.pathname;

    // API-Routen
    if (req.method === 'GET' && pathname === '/api/status') {
      return sendJson(res, 200, {
        ready: engine.ready,
        engineName: engine.engineName,
        enginePath: engine.enginePath,
        supportsMultiPV: engine.supportsMultiPV,
        supportsWDL: engine.supportsWDL,
        supportsLimitStrength: engine.supportsLimitStrength,
        supportsSyzygy: engine.supportsSyzygy,
        threads: engine.threads,
        hash: engine.hash,
        syzygyPath: engine.syzygyPath,
        hardware: hw,
        availableEngines: discoverLocalEngines(__dirname),
        error: lastError
      });
    }

    if (req.method === 'GET' && pathname === '/api/analyze-stream') {
      return handleAnalyzeStream(reqUrl, res);
    }

    if (req.method === 'POST' && pathname === '/api/move') {
      return handleSearch(req, res, { isMove: true });
    }

    if (req.method === 'POST' && pathname === '/api/analyze') {
      return handleSearch(req, res, { isMove: false });
    }

    if (req.method === 'POST' && pathname === '/api/threat') {
      return handleThreat(req, res);
    }

    if (req.method === 'POST' && pathname === '/api/review') {
      return handleReview(req, res);
    }

    if (req.method === 'GET' && pathname === '/api/import/games') {
      const platform = reqUrl.searchParams.get('platform') || '';
      const username = reqUrl.searchParams.get('username') || '';
      const limit = reqUrl.searchParams.get('limit') || '15';
      try {
        const games = await fetchOnlineGames({ platform, username, limit, fetchFn });
        return sendJson(res, 200, {
          platform: platform.trim().toLowerCase(),
          username: username.trim(),
          games
        });
      } catch (err) {
        return sendJson(res, err.statusCode || 502, { error: err.message || 'Import fehlgeschlagen' });
      }
    }

    if (req.method === 'POST' && pathname === '/api/config') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
      try {
        let switched = null;
        if (typeof body.enginePath === 'string' && body.enginePath.trim()) {
          const available = discoverLocalEngines(__dirname);
          const matched = available.find((e) => e.path === body.enginePath.trim() || e.name === body.enginePath.trim());
          if (!matched) {
            return sendJson(res, 400, { ok: false, error: 'Unbekannte lokale Engine' });
          }
          switched = await engine.switchEngine(matched.path);
        }
        const cfg = await engine.configure({
          threads: body.threads,
          hash: body.hash,
          syzygyPath: body.syzygyPath
        });
        saveConfigFile(configFile, {
          threads: engine.threads,
          hash: engine.hash,
          syzygyPath: engine.syzygyPath,
          enginePath: engine.enginePath
        });
        lastError = null;
        return sendJson(res, 200, {
          ok: true,
          ...cfg,
          syzygyPath: engine.syzygyPath,
          ...(switched
            ? {
                engineName: switched.engineName,
                enginePath: switched.enginePath,
                supportsMultiPV: switched.supportsMultiPV,
                supportsWDL: switched.supportsWDL,
                supportsLimitStrength: switched.supportsLimitStrength,
                supportsSyzygy: switched.supportsSyzygy
              }
            : {})
        });
      } catch (err) {
        lastError = err.message || String(err);
        return sendJson(res, 503, { ok: false, error: lastError });
      }
    }

    if (req.method === 'POST' && pathname === '/api/new-game') {
      try {
        const eng = await ensureEngine();
        await eng.newGame();
        return sendJson(res, 200, { ok: true, engineName: eng.engineName });
      } catch (err) {
        lastError = err.message || String(err);
        return sendJson(res, 503, { ok: false, error: lastError });
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'Methode nicht erlaubt' });
    }

    // Statische Dateien & Module
    if (pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === '/vendor/chess.js') {
      return serveFile(res, CHESS_JS_ESM);
    }
    if (pathname === '/openings.js') {
      return serveFile(res, OPENINGS_JS);
    }
    if (pathname === '/puzzles.js') {
      return serveFile(res, PUZZLES_JS);
    }

    const safePath = pathname === '/' ? '/index.html' : pathname;
    const resolved = path.normalize(path.join(PUBLIC_DIR, safePath));
    if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
      return sendJson(res, 403, { error: 'Zugriff verweigert' });
    }
    return serveFile(res, resolved);
  });

  const warmUp = async () => {
    try {
      await ensureEngine();
      console.log(`[Engine] Bereit: ${engine.engineName || path.basename(engine.enginePath)} (MultiPV: ${engine.supportsMultiPV ? 'ja' : 'Fallback'}, WDL: ${engine.supportsWDL ? 'ja' : 'nein'}, UCI_Elo: ${engine.supportsLimitStrength ? 'ja' : 'Fallback'})`);
    } catch (err) {
      console.warn(`[Engine] Konnte noch nicht gestartet werden (${engine.enginePath}): ${err.message}`);
    }
  };

  const shutdown = async () => {
    await engine.close();
  };

  return { server, engine, warmUp, shutdown };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const port = clampInt(process.env.PORT, 1, 65535, 3000);
  const host = process.env.HOST || '127.0.0.1';
  const { server, warmUp, shutdown } = createAppServer();

  server.listen(port, host, () => {
    console.log(`Brilliant Chess v3.4 läuft unter http://${host}:${port}`);
    warmUp();
  });

  const handleExit = async () => {
    console.log('\nBeende Server und Engine...');
    await shutdown();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.on('SIGINT', handleExit);
  process.on('SIGTERM', handleExit);
}
