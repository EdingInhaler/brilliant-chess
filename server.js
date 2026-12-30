import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Chess } from 'chess.js';
import {
  BrilliantEngine,
  ENGINE_CATALOG,
  START_FEN,
  buildKeyMoments,
  classifyMove,
  computeAccuracy,
  computePhaseRatings,
  createEmptyCounts,
  discoverLocalEngines,
  enrichCatalogWithInstalled,
  estimateGameRating,
  fetchOnlineGames,
  findMatchingInstalledEngine,
  getCatalogEntry,
  getMaxHardware,
  getModeConfig,
  getRecommendedHardware,
  installEngineFromCatalog,
  listBookMoves,
  listPlayModes,
  normalizeModeId,
  pickBookMove,
  pickMoveForStyle,
  resolveEnginePath,
  uninstallEngineFromCatalog
} from './brilliantEngine.js';
import { detectOpening, isBookPosition } from './openings.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const CHESS_JS_ESM = path.join(__dirname, 'node_modules', 'chess.js', 'dist', 'esm', 'chess.js');
const OPENINGS_JS = path.join(__dirname, 'openings.js');
const PUZZLES_JS = path.join(__dirname, 'puzzles.js');
const CHESS960_JS = path.join(__dirname, 'engine', 'chess960.js');
const TOURNAMENT_JS = path.join(__dirname, 'engine', 'tournament.js');
const HANDICAP_JS = path.join(__dirname, 'engine', 'handicap.js');
const WEAKNESS_JS = path.join(__dirname, 'engine', 'weakness.js');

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
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string' && value.trim() === '') return fallback;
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
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

function writeSse(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function serveFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  fs.stat(filePath, (statErr, stat) => {
    if (statErr) {
      if (statErr.code === 'ENOENT') {
        sendJson(res, 404, { error: 'Datei nicht gefunden' });
      } else {
        sendJson(res, 500, { error: 'Fehler beim Lesen der Datei' });
      }
      return;
    }
    if (!stat.isFile()) {
      sendJson(res, 403, { error: 'Zugriff verweigert' });
      return;
    }
    const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
    const headers = {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
      ETag: etag,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    if (req.method === 'HEAD') {
      res.writeHead(200, { ...headers, 'Content-Length': stat.size });
      res.end();
      return;
    }
    fs.readFile(filePath, (err, content) => {
      if (err) {
        if (err.code === 'ENOENT') {
          sendJson(res, 404, { error: 'Datei nicht gefunden' });
        } else {
          sendJson(res, 500, { error: 'Fehler beim Lesen der Datei' });
        }
        return;
      }
      res.writeHead(200, { ...headers, 'Content-Length': content.length });
      res.end(content);
    });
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
  const maxParallelBoards = hw.cpuCount >= 8 ? 6 : 4;
  const fetchFn = typeof options.fetchFn === 'function' ? options.fetchFn : fetch;
  const enginesDir = options.enginesDir || path.join(__dirname, 'engines');
  const scanAvailableEngines = () => discoverLocalEngines(__dirname, process.platform, { enginesDir });
  const getInstalledModelIds = (availableEngines) => ENGINE_CATALOG
    .filter((c) => Boolean(findMatchingInstalledEngine(c.id, availableEngines)))
    .map((c) => c.id);
  const resolveNativeModelMatch = (style, explicitEnginePath) => {
    if (typeof explicitEnginePath === 'string' && explicitEnginePath.trim()) {
      return null;
    }
    const modeCfg = getModeConfig(style);
    if (!modeCfg || modeCfg.group !== 'engines') return null;
    return findMatchingInstalledEngine(style, scanAvailableEngines());
  };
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
    const available = scanAvailableEngines();
    const matched = available.find((e) => e.path === persisted.enginePath.trim());
    if (matched) resolvedEnginePath = matched.path;
  }

  const engineArgs = parseEngineArgs(options.engineArgs ?? process.env.ENGINE_ARGS);
  const defaultDepth = clampInt(options.defaultDepth ?? process.env.ENGINE_DEPTH, 1, 35, 20);
  const defaultMultiPV = clampInt(options.defaultMultiPV ?? process.env.ENGINE_MULTIPV, 1, 20, 6);
  const timeoutMs = clampInt(options.timeoutMs ?? process.env.ENGINE_TIMEOUT_MS, 500, 120000, 60000);
  const initThreads = clampInt(process.env.ENGINE_THREADS ?? persisted.threads, 1, 128, hw.threads);
  const initHash = clampInt(process.env.ENGINE_HASH ?? persisted.hash, 1, 16384, hw.hash);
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
  const extraEngines = new Map();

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

  async function getEngineForRequest(reqEnginePath) {
    const clean = typeof reqEnginePath === 'string' ? reqEnginePath.trim() : '';
    if (!clean || clean === engine.enginePath) {
      return ensureEngine();
    }
    const available = scanAvailableEngines();
    const matched = available.find((e) => e.path === clean || e.name === clean);
    if (!matched) {
      throw new Error(`Unbekannte lokale Engine: ${clean}`);
    }
    if (matched.path === engine.enginePath) {
      return ensureEngine();
    }
    let sub = extraEngines.get(matched.path);
    if (!sub) {
      sub = new BrilliantEngine({
        enginePath: matched.path,
        defaultDepth,
        defaultMultiPV,
        timeoutMs,
        threads: Math.max(1, Math.floor((engine.threads || 2) / 2)),
        hash: Math.min(256, engine.hash || 128),
        syzygyPath: engine.syzygyPath
      });
      extraEngines.set(matched.path, sub);
    }
    try {
      await sub.init();
      return sub;
    } catch (err) {
      extraEngines.delete(matched.path);
      await sub.close().catch(() => {});
      throw err;
    }
  }

  const arenaWorkers = new Map();
  const arenaWorkerInitPromises = new Map();

  async function closeArenaWorkers() {
    const closers = [...arenaWorkers.values()].map((w) => w.close());
    arenaWorkers.clear();
    arenaWorkerInitPromises.clear();
    await Promise.allSettled(closers);
  }

  async function evictEnginePaths(prefixOrPath) {
    if (!prefixOrPath) return;
    const target = path.resolve(prefixOrPath);
    const matchesTarget = (engPath) => {
      const resolved = path.resolve(String(engPath || ''));
      return resolved === target || resolved.startsWith(target + path.sep);
    };
    const closers = [];
    for (const [k, sub] of extraEngines.entries()) {
      if (matchesTarget(k)) {
        extraEngines.delete(k);
        closers.push(sub.close());
      }
    }
    for (const [k, sub] of arenaWorkers.entries()) {
      const basePath = k.split('#')[0];
      if (matchesTarget(basePath)) {
        arenaWorkers.delete(k);
        arenaWorkerInitPromises.delete(k);
        closers.push(sub.close());
      }
    }
    for (const k of [...arenaWorkerInitPromises.keys()]) {
      const basePath = k.split('#')[0];
      if (matchesTarget(basePath)) {
        arenaWorkerInitPromises.delete(k);
      }
    }
    await Promise.allSettled(closers);
  }

  async function getArenaWorkerEngine(reqEnginePath, workerSlot = 0) {
    const slot = clampInt(workerSlot, 0, 5, 0);
    if (slot === 0) {
      return getEngineForRequest(reqEnginePath);
    }
    const clean = typeof reqEnginePath === 'string' ? reqEnginePath.trim() : '';
    let target;
    if (!clean || clean === engine.enginePath) {
      target = { enginePath: engine.enginePath, engineArgs: engine.engineArgs };
    } else {
      const available = scanAvailableEngines();
      const matched = available.find((e) => e.path === clean || e.name === clean);
      if (!matched) {
        throw new Error(`Unbekannte lokale Engine: ${clean}`);
      }
      target = {
        enginePath: matched.path,
        engineArgs: matched.path === engine.enginePath ? engine.engineArgs : []
      };
    }

    const key = `${target.enginePath}#${slot}`;
    if (arenaWorkers.has(key)) {
      const existing = arenaWorkers.get(key);
      await existing.init();
      return existing;
    }
    if (!arenaWorkerInitPromises.has(key)) {
      const initPromise = (async () => {
        const sub = new BrilliantEngine({
          enginePath: target.enginePath,
          engineArgs: target.engineArgs,
          defaultDepth,
          defaultMultiPV,
          timeoutMs,
          threads: (getMaxHardware().threads || 2) >= 8 ? 2 : 1,
          hash: Math.min(128, Math.max(32, Math.floor((engine.hash || 128) / 2))),
          syzygyPath: engine.syzygyPath
        });
        await sub.init();
        arenaWorkers.set(key, sub);
        return sub;
      })().catch((err) => {
        arenaWorkerInitPromises.delete(key);
        throw err;
      });
      arenaWorkerInitPromises.set(key, initPromise);
    }
    return arenaWorkerInitPromises.get(key);
  }

  let bgEngine = null;
  let bgEngineInitPromise = null;
  const bgEvalCache = new Map();
  const MAX_BG_CACHE = 320;

  async function getBgEngine() {
    if (bgEngine) {
      await bgEngine.init();
      return bgEngine;
    }
    if (!bgEngineInitPromise) {
      bgEngineInitPromise = (async () => {
        const sub = new BrilliantEngine({
          enginePath: engine.enginePath,
          engineArgs: engine.engineArgs,
          defaultDepth: 12,
          defaultMultiPV: 3,
          timeoutMs,
          threads: Math.max(1, Math.min(2, Math.floor((engine.threads || 1) / 2) || 1)),
          hash: Math.min(64, engine.hash || 64),
          syzygyPath: engine.syzygyPath
        });
        await sub.init();
        bgEngine = sub;
        return sub;
      })().catch((err) => {
        bgEngineInitPromise = null;
        throw err;
      });
    }
    return bgEngineInitPromise;
  }

  async function analyzeForBg(fen, { depth = 12, multiPV = 3, baseFen = START_FEN, uciMoves = [], signal = null } = {}) {
    const cached = bgEvalCache.get(fen);
    if (cached && (cached.depth || 0) >= depth) {
      return cached;
    }
    const worker = await getBgEngine();
    const res = await worker.analyze(fen, {
      depth,
      multiPV,
      baseFen,
      uciMoves,
      deepVerify: false,
      skipSetup: true,
      skipSetupVerify: true,
      softTimeMs: 450,
      brilliantHunt: true,
      preempt: false,
      signal
    });
    if (res) {
      if (bgEvalCache.size >= MAX_BG_CACHE) {
        const oldestKey = bgEvalCache.keys().next().value;
        if (oldestKey !== undefined) bgEvalCache.delete(oldestKey);
      }
      bgEvalCache.set(fen, res);
    }
    return res;
  }

  async function handleClassifyMove(req, res) {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: 'Ungültiger JSON-Body' });
    }
    const fenBefore = typeof body.fenBefore === 'string' ? body.fenBefore.trim() : '';
    const playedUci = typeof body.playedUci === 'string' ? body.playedUci.trim().toLowerCase() : '';
    if (!fenBefore || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(playedUci)) {
      return sendJson(res, 400, { error: 'fenBefore und gültiges playedUci erforderlich' });
    }
    let fenAfter = typeof body.fenAfter === 'string' ? body.fenAfter.trim() : '';
    let afterGameOver = false;
    try {
      const c = new Chess(fenBefore);
      const mv = c.move({
        from: playedUci.slice(0, 2),
        to: playedUci.slice(2, 4),
        ...(playedUci[4] ? { promotion: playedUci[4] } : {})
      });
      if (!mv) return sendJson(res, 400, { error: `Illegaler Zug: ${playedUci}` });
      if (!fenAfter) fenAfter = c.fen();
      afterGameOver = c.isGameOver();
    } catch (err) {
      return sendJson(res, 400, { error: `Ungültige Stellung: ${err.message}` });
    }

    const baseFen = typeof body.baseFen === 'string' && body.baseFen.trim() ? body.baseFen.trim() : START_FEN;
    const sanHistory = Array.isArray(body.sanHistory) ? body.sanHistory : [];
    const uciMovesBefore = Array.isArray(body.uciMovesBefore) ? body.uciMovesBefore : [];
    const reqDepth = clampInt(body.depth, 6, 16, 12);
    const reqMultiPV = clampInt(body.multiPV, 2, 5, 3);
    const startsFromStandard = !baseFen || baseFen === START_FEN;
    const isBook = startsFromStandard && sanHistory.length > 0 && isBookPosition(sanHistory);

    if (isBook) {
      const cls = classifyMove({ fenBefore, playedUci, analysisBefore: null, analysisAfter: null, isBook: true });
      return sendJson(res, 200, {
        ok: true,
        isBook: true,
        classification: cls,
        scoreWhite: 0,
        mateWhite: null,
        wdlWhite: null,
        bestAnalysis: null
      });
    }

    try {
      const analysisBefore = await analyzeForBg(fenBefore, {
        depth: reqDepth,
        multiPV: reqMultiPV,
        baseFen,
        uciMoves: uciMovesBefore
      });
      const analysisAfter = afterGameOver
        ? null
        : await analyzeForBg(fenAfter, {
            depth: reqDepth,
            multiPV: reqMultiPV,
            baseFen,
            uciMoves: [...uciMovesBefore, playedUci]
          });
      let cls = classifyMove({ fenBefore, playedUci, analysisBefore, analysisAfter, isBook: false });
      if (body.isKnownBrilliant === true && cls && cls.type !== 'brilliant' && (cls.winLoss ?? 0) <= 5.0) {
        cls = {
          ...cls,
          type: 'brilliant',
          symbol: '!!',
          label: 'Brillant',
          reason: cls.reason || analysisBefore?.reason || 'Brillantes Opfer'
        };
      }
      const scoreWhite = analysisAfter ? analysisAfter.scoreWhite : (analysisBefore?.scoreWhite ?? 0);
      const mateWhite = analysisAfter ? analysisAfter.mateWhite : null;
      const wdlWhite = analysisBefore?.wdlWhite || null;
      return sendJson(res, 200, {
        ok: true,
        isBook: false,
        classification: cls,
        scoreWhite,
        mateWhite,
        wdlWhite,
        bestAnalysis: analysisBefore
      });
    } catch (err) {
      return sendJson(res, 500, { error: `Klassifizierung fehlgeschlagen: ${err.message}` });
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
      depth: clampInt(src.depth, 1, 50, defaultDepth),
      multiPV: clampInt(src.multiPV, 1, 20, defaultMultiPV),
      brilliantToleranceCp: clampInt(src.brilliantToleranceCp, 0, 300, 35),
      brilliantHunt: src.brilliantHunt !== false && src.brilliantHunt !== 'false',
      deepVerify: src.deepVerify !== false && src.deepVerify !== 'false',
      infinite: src.infinite === true || src.infinite === 'true',
      architectMode: src.architectMode === true || src.architectMode === 'true',
      sacrificeProbe: src.sacrificeProbe !== false && src.sacrificeProbe !== 'false',
      brilliantLookahead: src.brilliantLookahead !== false && src.brilliantLookahead !== 'false'
    };
    const normStyle = normalizeModeId(src.style);
    const isPure = src.pureMode === true || src.pureMode === 'true' || normStyle === 'pure';
    if (isPure) {
      searchOpts.pureMode = true;
      searchOpts.style = 'pure';
      searchOpts.multiPV = clampInt(src.multiPV, 1, 5, 1);
      searchOpts.brilliantHunt = false;
      searchOpts.architectMode = false;
      searchOpts.sacrificeProbe = false;
      searchOpts.brilliantLookahead = false;
      searchOpts.deepVerify = false;
      searchOpts.brilliantToleranceCp = 0;
    } else if (normStyle) {
      searchOpts.style = normStyle;
      const mcfg = getModeConfig(normStyle);
      if (normStyle === 'architect') {
        searchOpts.architectMode = true;
        searchOpts.brilliantHunt = true;
        searchOpts.multiPV = Math.max(searchOpts.multiPV, mcfg.minMultiPV);
      } else if (normStyle === 'crazy' || normStyle === 'trickieless' || normStyle === 'dirtyless' || normStyle === 'gambitless') {
        searchOpts.brilliantHunt = true;
        searchOpts.multiPV = Math.max(searchOpts.multiPV, mcfg.minMultiPV);
      } else if (normStyle === 'aggressive' || normStyle === 'brilliant' || normStyle === 'trap') {
        searchOpts.brilliantHunt = true;
        searchOpts.multiPV = Math.max(searchOpts.multiPV, mcfg.minMultiPV);
      } else if (normStyle === 'drawless' || normStyle === 'endgameless' || normStyle === 'fortressless') {
        searchOpts.brilliantHunt = false;
        searchOpts.sacrificeProbe = false;
        searchOpts.brilliantLookahead = false;
        searchOpts.architectMode = false;
        searchOpts.multiPV = Math.max(searchOpts.multiPV, mcfg.minMultiPV);
      } else if (normStyle === 'loseless') {
        searchOpts.brilliantHunt = false;
        searchOpts.sacrificeProbe = false;
        searchOpts.brilliantLookahead = false;
        searchOpts.architectMode = false;
        searchOpts.deepVerify = false;
        searchOpts.multiPV = Math.max(searchOpts.multiPV, 20);
      } else if (normStyle === 'checkless') {
        searchOpts.brilliantHunt = true;
        searchOpts.sacrificeProbe = false;
        searchOpts.brilliantLookahead = false;
        searchOpts.architectMode = false;
        searchOpts.multiPV = Math.max(searchOpts.multiPV, mcfg.minMultiPV);
      } else if (normStyle === 'pawnless' || normStyle === 'tradeless' || normStyle === 'kingless' || normStyle === 'randomless') {
        searchOpts.brilliantHunt = false;
        searchOpts.sacrificeProbe = false;
        searchOpts.brilliantLookahead = false;
        searchOpts.architectMode = false;
        searchOpts.multiPV = Math.max(searchOpts.multiPV, mcfg.minMultiPV);
      } else if (normStyle === 'nemesis') {
        let parsedWeakness = null;
        if (src.weaknessProfile && typeof src.weaknessProfile === 'object') {
          parsedWeakness = src.weaknessProfile;
        } else if (typeof src.weaknessProfile === 'string' && src.weaknessProfile.trim()) {
          try { parsedWeakness = JSON.parse(src.weaknessProfile); } catch { parsedWeakness = null; }
        }
        if (parsedWeakness) searchOpts.weaknessProfile = parsedWeakness;
        searchOpts.brilliantHunt = true;
        searchOpts.sacrificeProbe = true;
        searchOpts.brilliantLookahead = false;
        searchOpts.architectMode = false;
        searchOpts.multiPV = Math.max(searchOpts.multiPV, 8);
      } else if (normStyle === 'custom') {
        let parsedCustom = null;
        if (src.customProfile && typeof src.customProfile === 'object') {
          parsedCustom = src.customProfile;
        } else if (typeof src.customProfile === 'string' && src.customProfile.trim()) {
          try { parsedCustom = JSON.parse(src.customProfile); } catch { parsedCustom = null; }
        }
        if (parsedCustom) searchOpts.customProfile = parsedCustom;
        searchOpts.brilliantHunt = Number(parsedCustom?.weights?.sacrifice || 0) > 20;
        searchOpts.sacrificeProbe = false;
        searchOpts.brilliantLookahead = false;
        searchOpts.architectMode = false;
        searchOpts.multiPV = Math.max(searchOpts.multiPV, 8);
      } else if (mcfg.group === 'engines') {
        searchOpts.brilliantHunt = false;
        searchOpts.sacrificeProbe = false;
        searchOpts.brilliantLookahead = false;
        searchOpts.architectMode = false;
        searchOpts.multiPV = Math.max(searchOpts.multiPV, mcfg.minMultiPV || 6);
      } else if (normStyle === 'gm' || normStyle === 'precise') {
        if (src.architectMode !== true && src.architectMode !== 'true') {
          searchOpts.architectMode = false;
        }
      }
    }
    if (src.avoidRepetition === true || src.avoidRepetition === 'true') {
      searchOpts.avoidRepetition = true;
    }
    const contemptLevel = clampInt(src.contemptLevel, 0, 2, 0);
    if (contemptLevel > 0) {
      searchOpts.contemptLevel = contemptLevel;
    }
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

    const style = normalizeModeId(body.style) || 'brilliant';
    const isPureMove = body.pureMode === true || body.pureMode === 'true' || style === 'pure';
    const modeCfg = getModeConfig(style);
    const matchedNative = !isPureMove ? resolveNativeModelMatch(style, body.enginePath) : null;
    const elo = clampInt(body.elo, 800, 2600, 1600);
    const reqArchitect = !isPureMove && !matchedNative && (body.architectMode === true || body.architectMode === 'true' || style === 'architect');

    let reqWeaknessProfile = null;
    if (body.weaknessProfile && typeof body.weaknessProfile === 'object') {
      reqWeaknessProfile = body.weaknessProfile;
    } else if (typeof body.weaknessProfile === 'string' && body.weaknessProfile.trim()) {
      try { reqWeaknessProfile = JSON.parse(body.weaknessProfile); } catch { reqWeaknessProfile = null; }
    }

    // Optionales eingebautes / lokales Eröffnungsbuch für sofortige, abwechslungsreiche Partien
    const skipBookForStyle = isPureMove || Boolean(matchedNative) || style === 'loseless' || style === 'kingless' || style === 'randomless' || style === 'custom';
    if (isMove && body.useOpeningBook === true && !skipBookForStyle) {
      const book = pickBookMove(fen, { style: reqArchitect ? 'architect' : style, weaknessProfile: reqWeaknessProfile });
      if (book) {
        const bookModeCfg = getModeConfig(reqArchitect ? 'architect' : style);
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
            mode: bookModeCfg.id,
            modeLabel: bookModeCfg.label,
            modeAccent: bookModeCfg.accent,
            ...(bookModeCfg.group === 'engines' ? { nativeEngineMatch: false, engineSource: 'profile' } : {}),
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
    if (style === 'human') {
      delete searchOpts.style;
    } else if (!searchOpts.style) {
      searchOpts.style = style;
    }
    if (matchedNative) {
      searchOpts.pureMode = true;
      searchOpts.style = 'pure';
      searchOpts.multiPV = (searchOpts.avoidRepetition || (searchOpts.contemptLevel || 0) >= 2) ? 2 : 1;
      searchOpts.brilliantHunt = false;
      searchOpts.architectMode = false;
      searchOpts.sacrificeProbe = false;
      searchOpts.brilliantLookahead = false;
      searchOpts.deepVerify = false;
      searchOpts.brilliantToleranceCp = 0;
    } else if (reqArchitect) {
      searchOpts.architectMode = true;
      searchOpts.brilliantHunt = true;
      searchOpts.style = 'architect';
    }
    if (isMove) {
      if (isPureMove || matchedNative) {
        searchOpts.pureMode = true;
        searchOpts.style = 'pure';
        searchOpts.multiPV = (searchOpts.avoidRepetition || (searchOpts.contemptLevel || 0) >= 2) ? 2 : 1;
        if (!searchOpts.movetime && isPureMove) {
          searchOpts.depth = Math.min(40, searchOpts.depth + 2);
        }
        searchOpts.deepVerify = false;
        searchOpts.smartStop = matchedNative ? !searchOpts.movetime : false;
        searchOpts.fastForcedMove = Boolean(matchedNative);
        searchOpts.brilliantHunt = false;
        searchOpts.sacrificeProbe = false;
        searchOpts.brilliantLookahead = false;
        searchOpts.architectMode = false;
        searchOpts.softTimeMs = clampInt(body.softTimeMs, 1000, 60000, matchedNative ? 8000 : 15000);
      } else {
        searchOpts.deepVerify = body.deepVerify !== false;
        searchOpts.softTimeMs = clampInt(body.softTimeMs, 400, 30000, 8000);
        searchOpts.fastForcedMove = true;
        searchOpts.smartStop = !searchOpts.movetime;
        if (searchOpts.architectMode || style === 'crazy' || style === 'trickieless' || style === 'dirtyless' || style === 'gambitless') {
          searchOpts.brilliantHunt = true;
          searchOpts.multiPV = Math.max(searchOpts.multiPV, style === 'dirtyless' ? 10 : 8);
        } else if (style === 'drawless') {
          searchOpts.brilliantHunt = false;
          searchOpts.sacrificeProbe = false;
          searchOpts.brilliantLookahead = false;
          searchOpts.multiPV = Math.max(searchOpts.multiPV, 8);
        } else if (style === 'endgameless' || style === 'fortressless') {
          searchOpts.brilliantHunt = false;
          searchOpts.sacrificeProbe = false;
          searchOpts.brilliantLookahead = false;
          searchOpts.multiPV = Math.max(searchOpts.multiPV, 6);
        } else if (style === 'loseless') {
          searchOpts.deepVerify = false;
          searchOpts.brilliantHunt = false;
          searchOpts.sacrificeProbe = false;
          searchOpts.brilliantLookahead = false;
          searchOpts.multiPV = Math.max(searchOpts.multiPV, 20);
        } else if (style === 'nemesis') {
          searchOpts.brilliantHunt = true;
          searchOpts.sacrificeProbe = true;
          searchOpts.brilliantLookahead = false;
          searchOpts.multiPV = Math.max(searchOpts.multiPV, 8);
        } else if (style === 'custom') {
          searchOpts.sacrificeProbe = false;
          searchOpts.brilliantLookahead = false;
          searchOpts.multiPV = Math.max(searchOpts.multiPV, 8);
        } else if (modeCfg.group === 'engines') {
          searchOpts.brilliantHunt = false;
          searchOpts.sacrificeProbe = false;
          searchOpts.brilliantLookahead = false;
          searchOpts.architectMode = false;
          searchOpts.multiPV = Math.max(searchOpts.multiPV, modeCfg.minMultiPV || 6);
        } else if (style === 'kingless' || style === 'randomless' || style === 'pawnless' || style === 'tradeless') {
          const mcfgMove = getModeConfig(style);
          searchOpts.brilliantHunt = false;
          searchOpts.sacrificeProbe = false;
          searchOpts.brilliantLookahead = false;
          searchOpts.multiPV = Math.max(searchOpts.multiPV, mcfgMove.minMultiPV);
        } else if (style === 'checkless') {
          searchOpts.multiPV = Math.max(searchOpts.multiPV, 8);
        } else if ((style === 'brilliant' || style === 'aggressive' || style === 'tal' || style === 'trap') && searchOpts.brilliantHunt) {
          searchOpts.multiPV = Math.max(searchOpts.multiPV, 6);
          if (style === 'trap') {
            searchOpts.brilliantToleranceCp = Math.max(searchOpts.brilliantToleranceCp, 45);
          }
        } else if (style === 'gm' || style === 'precise' || !searchOpts.brilliantHunt) {
          searchOpts.multiPV = Math.min(searchOpts.multiPV, 3);
        }
      }
    }

    try {
      const workerSlot = isMove ? clampInt(body.workerSlot, 0, 5, 0) : 0;
      let usedNative = Boolean(matchedNative);
      let nativeFallbackWarning = null;
      let eng;
      let result;

      if (matchedNative) {
        try {
          eng = await getArenaWorkerEngine(matchedNative.path, workerSlot);
          result = await eng.analyze(fen, searchOpts);
        } catch (nativeErr) {
          if (nativeErr?.name === 'AbortError' || ac.signal.aborted) throw nativeErr;
          console.warn(`[Native-Engine Fallback] ${matchedNative.name}: ${nativeErr.message || String(nativeErr)}`);
          await evictEnginePaths(matchedNative.path);
          usedNative = false;
          nativeFallbackWarning = `Binary ${matchedNative.name} nicht startbar (${nativeErr.message || String(nativeErr)}) — Stil-Profil aktiv`;
          const fallbackSearchOpts = {
            ...buildSearchOpts(body),
            infinite: false,
            preempt: isMove ? false : body.preempt !== false,
            signal: ac.signal
          };
          if (!fallbackSearchOpts.style && style !== 'human') {
            fallbackSearchOpts.style = style;
          }
          if (isMove) {
            fallbackSearchOpts.deepVerify = body.deepVerify !== false;
            fallbackSearchOpts.softTimeMs = clampInt(body.softTimeMs, 400, 30000, 8000);
            fallbackSearchOpts.fastForcedMove = true;
            fallbackSearchOpts.smartStop = !fallbackSearchOpts.movetime;
            fallbackSearchOpts.brilliantHunt = false;
            fallbackSearchOpts.sacrificeProbe = false;
            fallbackSearchOpts.brilliantLookahead = false;
            fallbackSearchOpts.architectMode = false;
            fallbackSearchOpts.multiPV = Math.max(fallbackSearchOpts.multiPV, modeCfg.minMultiPV || 6);
          }
          eng = await getArenaWorkerEngine(null, workerSlot);
          result = await eng.analyze(fen, fallbackSearchOpts);
        }
      } else {
        eng = await getArenaWorkerEngine(body.enginePath, workerSlot);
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
        result = await eng.analyze(fen, searchOpts);
      }

      if (isMove && result && !result.pureMode && !usedNative && (style === 'human' || style === 'tal' || result.mode !== style)) {
        result = pickMoveForStyle(fen, result, {
          style,
          elo,
          nativeEloActive: Boolean(result.nativeEloActive),
          baseFen: searchOpts.baseFen,
          uciMoves: searchOpts.uciMoves,
          avoidRepetition: Boolean(searchOpts.avoidRepetition),
          contemptLevel: searchOpts.contemptLevel || 0,
          customProfile: searchOpts.customProfile || null,
          weaknessProfile: searchOpts.weaknessProfile || reqWeaknessProfile || null
        });
      }
      if (result) {
        if (usedNative && matchedNative) {
          result = {
            ...result,
            mode: modeCfg.id,
            modeLabel: modeCfg.label,
            modeAccent: modeCfg.accent,
            pureMode: false,
            nativeEngineMatch: true,
            engineSource: 'native',
            reason: `Echte ${modeCfg.label}-Binary (${matchedNative.name})`,
            modeReasons: [`✓ Echte Binary: ${matchedNative.name}`]
          };
        } else if (modeCfg.group === 'engines') {
          result = {
            ...result,
            nativeEngineMatch: false,
            engineSource: 'profile',
            ...(nativeFallbackWarning ? { nativeFallbackWarning } : {})
          };
        }
      }
      if (
        isMove &&
        workerSlot === 0 &&
        !options.enginePath &&
        options.enablePrefetch !== false &&
        !body.enginePath &&
        !matchedNative &&
        !searchOpts.avoidRepetition &&
        !(searchOpts.contemptLevel > 0) &&
        !['loseless', 'randomless', 'custom', 'nemesis'].includes(style) &&
        result &&
        !result.isBook &&
        result.pv?.length >= 2
      ) {
        try {
          const pChess = new Chess(fen);
          const m1 = pChess.move({ from: result.pv[0].slice(0, 2), to: result.pv[0].slice(2, 4), ...(result.pv[0][4] ? { promotion: result.pv[0][4] } : {}) });
          const m2 = m1 ? pChess.move({ from: result.pv[1].slice(0, 2), to: result.pv[1].slice(2, 4), ...(result.pv[1][4] ? { promotion: result.pv[1][4] } : {}) }) : null;
          if (m2 && !pChess.isGameOver()) {
            const nextMoves = Array.isArray(searchOpts.uciMoves)
              ? [...searchOpts.uciMoves, result.pv[0], result.pv[1]]
              : null;
            eng.prefetchPosition(pChess.fen(), {
              depth: Math.min(searchOpts.depth, isPureMove ? 22 : 18),
              multiPV: isPureMove ? 1 : ((searchOpts.architectMode || ['crazy', 'trickieless', 'dirtyless', 'drawless', 'gambitless'].includes(style)) ? Math.max(searchOpts.multiPV, style === 'dirtyless' ? 10 : 8) : Math.min(searchOpts.multiPV, 6)),
              brilliantHunt: searchOpts.brilliantHunt,
              brilliantToleranceCp: searchOpts.brilliantToleranceCp,
              architectMode: searchOpts.architectMode,
              sacrificeProbe: searchOpts.sacrificeProbe,
              brilliantLookahead: searchOpts.brilliantLookahead,
              style: searchOpts.style,
              pureMode: Boolean(searchOpts.pureMode),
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
    const keepalive = setInterval(() => {
      if (!res.writableEnded && !ac.signal.aborted) {
        res.write(': keepalive\n\n');
      }
    }, 15000);
    keepalive.unref?.();

    const params = {
      depth: reqUrl.searchParams.get('depth'),
      multiPV: reqUrl.searchParams.get('multiPV'),
      brilliantToleranceCp: reqUrl.searchParams.get('brilliantToleranceCp'),
      brilliantHunt: reqUrl.searchParams.get('brilliantHunt'),
      deepVerify: reqUrl.searchParams.get('deepVerify'),
      infinite: reqUrl.searchParams.get('infinite'),
      architectMode: reqUrl.searchParams.get('architectMode'),
      architectMaxLossCp: reqUrl.searchParams.get('architectMaxLossCp'),
      sacrificeProbe: reqUrl.searchParams.get('sacrificeProbe'),
      brilliantLookahead: reqUrl.searchParams.get('brilliantLookahead'),
      style: reqUrl.searchParams.get('style'),
      pureMode: reqUrl.searchParams.get('pureMode'),
      customProfile: reqUrl.searchParams.get('customProfile'),
      avoidRepetition: reqUrl.searchParams.get('avoidRepetition'),
      baseFen: reqUrl.searchParams.get('baseFen'),
      moves: reqUrl.searchParams.get('moves'),
      enginePath: reqUrl.searchParams.get('enginePath')
    };
    const searchOpts = {
      ...buildSearchOpts(params),
      preempt: true,
      signal: ac.signal
    };
    const streamStyle = searchOpts.style || normalizeModeId(params.style) || 'brilliant';
    const streamModeCfg = getModeConfig(streamStyle);
    const matchedNative = !searchOpts.pureMode ? resolveNativeModelMatch(streamStyle, params.enginePath) : null;
    if (searchOpts.style === 'human') {
      delete searchOpts.style;
    }
    if (matchedNative) {
      searchOpts.pureMode = true;
      searchOpts.style = 'pure';
      searchOpts.multiPV = clampInt(params.multiPV, 1, 5, 1);
      searchOpts.architectMode = false;
      searchOpts.brilliantHunt = false;
      searchOpts.sacrificeProbe = false;
      searchOpts.brilliantLookahead = false;
      searchOpts.deepVerify = false;
      searchOpts.brilliantToleranceCp = 0;
    } else if (searchOpts.pureMode) {
      searchOpts.architectMode = false;
      searchOpts.brilliantHunt = false;
    } else if (searchOpts.architectMode) {
      searchOpts.brilliantHunt = true;
      searchOpts.multiPV = Math.max(searchOpts.multiPV, 8);
    }

    let usedNativeStream = Boolean(matchedNative);
    let streamFallbackWarning = null;
    const decorateStreamResult = (r) => {
      if (!r) return r;
      if (usedNativeStream && matchedNative) {
        return {
          ...r,
          mode: streamModeCfg.id,
          modeLabel: streamModeCfg.label,
          modeAccent: streamModeCfg.accent,
          pureMode: false,
          nativeEngineMatch: true,
          engineSource: 'native',
          modeReasons: [`✓ Echte Binary: ${matchedNative.name}`]
        };
      }
      if (streamModeCfg?.group === 'engines') {
        return {
          ...r,
          nativeEngineMatch: false,
          engineSource: 'profile',
          ...(streamFallbackWarning ? { nativeFallbackWarning: streamFallbackWarning } : {})
        };
      }
      return r;
    };

    try {
      let eng;
      let finalResult;
      if (matchedNative) {
        try {
          eng = await getEngineForRequest(matchedNative.path);
          finalResult = await eng.analyzeStream(fen, searchOpts, (partial) => {
            writeSse(res, 'progress', {
              result: decorateStreamResult(partial),
              engineName: eng.engineName,
              supportsMultiPV: eng.supportsMultiPV
            });
          });
        } catch (nativeErr) {
          if (nativeErr?.name === 'AbortError' || ac.signal.aborted) throw nativeErr;
          console.warn(`[Native-Engine Fallback SSE] ${matchedNative.name}: ${nativeErr.message || String(nativeErr)}`);
          await evictEnginePaths(matchedNative.path);
          usedNativeStream = false;
          streamFallbackWarning = `Binary ${matchedNative.name} nicht startbar (${nativeErr.message || String(nativeErr)}) — Stil-Profil aktiv`;
          const fallbackStreamOpts = {
            ...buildSearchOpts(params),
            preempt: true,
            signal: ac.signal
          };
          if (fallbackStreamOpts.style === 'human') delete fallbackStreamOpts.style;
          eng = await ensureEngine();
          finalResult = await eng.analyzeStream(fen, fallbackStreamOpts, (partial) => {
            writeSse(res, 'progress', {
              result: decorateStreamResult(partial),
              engineName: eng.engineName,
              supportsMultiPV: eng.supportsMultiPV
            });
          });
        }
      } else {
        eng = await ensureEngine();
        finalResult = await eng.analyzeStream(fen, searchOpts, (partial) => {
          writeSse(res, 'progress', {
            result: decorateStreamResult(partial),
            engineName: eng.engineName,
            supportsMultiPV: eng.supportsMultiPV
          });
        });
      }
      lastError = null;
      if (!ac.signal.aborted && !res.writableEnded) {
        writeSse(res, 'done', {
          gameOver: finalResult === null,
          result: decorateStreamResult(finalResult),
          engineName: eng.engineName,
          supportsMultiPV: eng.supportsMultiPV
        });
        if (!options.enginePath && !matchedNative && !searchOpts.infinite && options.enablePrefetch !== false && !['nemesis', 'custom', 'randomless', 'loseless'].includes(searchOpts.style) && finalResult?.pv?.length >= 1) {
          try {
            const pChess = new Chess(fen);
            const mv = finalResult.pv[0];
            const m1 = pChess.move({ from: mv.slice(0, 2), to: mv.slice(2, 4), ...(mv[4] ? { promotion: mv[4] } : {}) });
            if (m1 && !pChess.isGameOver()) {
              const nextMoves = Array.isArray(searchOpts.uciMoves) ? [...searchOpts.uciMoves, mv] : null;
              eng.prefetchPosition(pChess.fen(), {
                depth: Math.min(searchOpts.depth, searchOpts.pureMode ? 22 : 18),
                multiPV: searchOpts.pureMode ? 1 : ((searchOpts.architectMode || ['crazy', 'trickieless', 'dirtyless', 'drawless', 'gambitless'].includes(searchOpts.style)) ? Math.max(searchOpts.multiPV, searchOpts.style === 'dirtyless' ? 10 : 8) : Math.min(searchOpts.multiPV, 6)),
                brilliantHunt: searchOpts.brilliantHunt,
                brilliantToleranceCp: searchOpts.brilliantToleranceCp,
                architectMode: searchOpts.architectMode,
                sacrificeProbe: searchOpts.sacrificeProbe,
                brilliantLookahead: searchOpts.brilliantLookahead,
                style: searchOpts.style,
                pureMode: Boolean(searchOpts.pureMode),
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
      clearInterval(keepalive);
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

    const speedPreset = String(body.speed || 'standard').toLowerCase();
    const speedDefaults = speedPreset === 'fast'
      ? { depth: 12, softTimeMs: 600 }
      : speedPreset === 'deep'
        ? { depth: 20, softTimeMs: 2200 }
        : { depth: 16, softTimeMs: 1200 };
    const reviewDepth = clampInt(body.depth, 4, 24, speedDefaults.depth);
    const reviewMultiPV = clampInt(body.multiPV, 2, 6, 2);
    const reviewSoftTimeMs = clampInt(body.softTimeMs, 200, 10000, speedDefaults.softTimeMs);
    const autoWorkers = moves.length >= 6 ? Math.min(3, Math.max(1, Math.floor(hw.cpuCount / 2))) : 1;
    const reviewWorkers = clampInt(body.workers, 1, 4, autoWorkers);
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

    const extraWorkers = [];
    try {
      const eng = await ensureEngine();
      const whiteLosses = [];
      const blackLosses = [];
      const counts = {
        w: createEmptyCounts(),
        b: createEmptyCounts()
      };
      const brilliants = [];
      const missedBrilliants = [];
      const plyEntries = [];

      // Synchron vorab Buchstatus & SAN ermitteln
      const sanHistory = [];
      const plyMeta = [];
      const neededIdxSet = new Set();
      for (let i = 0; i < moves.length; i++) {
        const fenBefore = fens[i];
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
        plyMeta.push({ i, fenBefore, fenAfter: fens[i + 1], playedUci, moverColor, san, isBook });
        if (!isBook) {
          neededIdxSet.add(i);
          neededIdxSet.add(i + 1);
        }
      }
      const neededIdx = [...neededIdxSet].sort((a, b) => a - b);
      const evalCache = new Map();
      let nextEmit = 0;

      const flushReadyPlies = () => {
        while (nextEmit < plyMeta.length && !ac.signal.aborted) {
          const meta = plyMeta[nextEmit];
          if (!meta.isBook && (!evalCache.has(meta.i) || !evalCache.has(meta.i + 1))) {
            break;
          }
          const { i, fenBefore, fenAfter, playedUci, moverColor, san, isBook } = meta;
          let cls = null;
          let nextAnalysis = null;
          let analysisForRow = null;

          if (isBook) {
            cls = classifyMove({ fenBefore, playedUci, analysisBefore: null, analysisAfter: null, isBook: true });
            counts[moverColor].book += 1;
          } else {
            const prevAnalysis = evalCache.get(i);
            nextAnalysis = evalCache.get(i + 1);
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
          }

          const scoreWhite = isBook
            ? 0
            : (nextAnalysis ? nextAnalysis.scoreWhite : (analysisForRow?.scoreWhite ?? 0));
          const mateWhite = isBook ? null : (nextAnalysis ? nextAnalysis.mateWhite : null);
          const plyObj = {
            ply: i + 1,
            color: moverColor,
            move: playedUci,
            san,
            fenBefore,
            fenAfter,
            scoreWhite,
            mateWhite,
            classification: cls,
            bestAnalysis: analysisForRow
          };
          plyEntries.push(plyObj);

          writeLine({
            type: 'progress',
            index: i,
            total: moves.length,
            ply: plyObj
          });
          nextEmit += 1;
        }
      };

      const analyzeWith = async (workerEng, idx) => {
        if (evalCache.has(idx)) return evalCache.get(idx);
        const r = await workerEng.analyze(fens[idx], {
          depth: reviewDepth,
          multiPV: reviewMultiPV,
          baseFen: fens[0],
          uciMoves: moves.slice(0, idx),
          deepVerify: reviewDepth >= 10,
          skipSetup: true,
          skipSetupVerify: true,
          softTimeMs: reviewSoftTimeMs,
          brilliantHunt: true,
          preempt: false,
          signal: ac.signal
        });
        evalCache.set(idx, r);
        flushReadyPlies();
        return r;
      };

      let usedWorkers = 1;
      if (reviewWorkers > 1 && neededIdx.length >= 4 && !ac.signal.aborted) {
        const wThreads = Math.max(1, Math.floor((eng.threads || 1) / reviewWorkers));
        const wHash = Math.min(128, Math.max(32, Math.floor((eng.hash || 64) / reviewWorkers)));
        const pool = [eng];
        for (let w = 1; w < reviewWorkers; w++) {
          const worker = new BrilliantEngine({
            enginePath: eng.enginePath,
            engineArgs: eng.engineArgs,
            defaultDepth: reviewDepth,
            defaultMultiPV: reviewMultiPV,
            timeoutMs,
            threads: wThreads,
            hash: wHash,
            syzygyPath: eng.syzygyPath
          });
          extraWorkers.push(worker);
          try {
            await worker.init();
            pool.push(worker);
          } catch {
            // Falls ein Extra-Worker nicht startet, läuft die Review weiter mit den übrigen
            await worker.close().catch(() => {});
          }
        }
        usedWorkers = pool.length;
        let cursor = 0;
        const workerLoop = async (workerEng) => {
          while (!ac.signal.aborted) {
            const pos = cursor++;
            if (pos >= neededIdx.length) break;
            const idx = neededIdx[pos];
            await analyzeWith(workerEng, idx);
          }
        };
        await Promise.all(pool.map((w) => workerLoop(w)));
      } else {
        for (const idx of neededIdx) {
          if (ac.signal.aborted) break;
          await analyzeWith(eng, idx);
        }
      }
      flushReadyPlies();

      if (!ac.signal.aborted) {
        const whiteAccuracy = computeAccuracy(whiteLosses);
        const blackAccuracy = computeAccuracy(blackLosses);
        writeLine({
          type: 'done',
          summary: {
            whiteAccuracy,
            blackAccuracy,
            whiteRating: estimateGameRating({ accuracy: whiteAccuracy, counts: counts.w, moveCount: whiteLosses.length }),
            blackRating: estimateGameRating({ accuracy: blackAccuracy, counts: counts.b, moveCount: blackLosses.length }),
            phases: computePhaseRatings(plyEntries),
            keyMoments: buildKeyMoments(plyEntries),
            counts,
            brilliants,
            missedBrilliants,
            reviewWorkers: usedWorkers,
            reviewDepth
          }
        });
      }
    } catch (err) {
      if (err?.name !== 'AbortError' && !ac.signal.aborted) {
        lastError = err.message || String(err);
        writeLine({ type: 'error', error: lastError });
      }
    } finally {
      if (extraWorkers.length > 0) {
        await Promise.allSettled(extraWorkers.map((w) => w.close()));
      }
      if (!res.writableEnded) res.end();
    }
  }

  const server = http.createServer(async (req, res) => {
    let reqUrl;
    try {
      reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    } catch {
      return sendJson(res, 400, { error: 'Ungültige Anfrage-URL' });
    }
    const pathname = reqUrl.pathname;

    // API-Routen
    if (req.method === 'GET' && pathname === '/api/status') {
      const availableEngines = scanAvailableEngines();
      return sendJson(res, 200, {
        ready: engine.ready,
        engineName: engine.engineName,
        enginePath: engine.enginePath,
        supportsMultiPV: engine.supportsMultiPV,
        supportsWDL: engine.supportsWDL,
        supportsLimitStrength: engine.supportsLimitStrength,
        supportsSyzygy: engine.supportsSyzygy,
        supportsClearHash: engine.supportsClearHash,
        threads: engine.threads,
        hash: engine.hash,
        syzygyPath: engine.syzygyPath,
        hardware: hw,
        maxHardware: getMaxHardware(),
        availableEngines,
        installedEngineModels: getInstalledModelIds(availableEngines),
        recklessEngine: availableEngines.find((e) => /reckless/i.test(e.name)) || null,
        maxParallelBoards,
        playModes: listPlayModes(),
        error: lastError
      });
    }

    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        version: '10.0.1',
        ready: engine.ready,
        engineName: engine.engineName,
        maxParallelBoards
      });
    }

    if (req.method === 'GET' && pathname === '/api/engines') {
      const availableEngines = scanAvailableEngines();
      return sendJson(res, 200, {
        ok: true,
        activeEngine: engine.enginePath,
        activeEngineName: engine.engineName,
        availableEngines,
        installedEngineModels: getInstalledModelIds(availableEngines),
        engineDir: enginesDir,
        catalog: enrichCatalogWithInstalled(availableEngines)
      });
    }

    if (req.method === 'POST' && pathname === '/api/engines/rescan') {
      const availableEngines = scanAvailableEngines();
      return sendJson(res, 200, {
        ok: true,
        count: availableEngines.length,
        activeEngine: engine.enginePath,
        activeEngineName: engine.engineName,
        availableEngines,
        installedEngineModels: getInstalledModelIds(availableEngines),
        catalog: enrichCatalogWithInstalled(availableEngines)
      });
    }

    if (req.method === 'POST' && pathname === '/api/engines/install') {
      let body = {};
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
      const engineId = typeof body.engineId === 'string' ? body.engineId.trim().toLowerCase() : '';
      const entry = getCatalogEntry(engineId);
      if (!entry) {
        return sendJson(res, 400, { ok: false, error: `Unbekannte Engine-ID: ${engineId || '(leer)'}` });
      }
      if (!entry.installable) {
        return sendJson(res, 400, {
          ok: false,
          error: `${entry.name} bietet keinen automatischen 1-Klick-Download (${entry.note || 'nur Stil-Profil oder manueller Download'}).`,
          url: entry.releasesUrl || entry.url
        });
      }
      try {
        await evictEnginePaths(path.join(enginesDir, engineId));
        const installed = await installEngineFromCatalog(engineId, {
          enginesDir,
          fetchFn,
          extractFn: typeof options.extractFn === 'function' ? options.extractFn : null
        });
        const availableEngines = scanAvailableEngines();
        return sendJson(res, 200, {
          ...installed,
          availableEngines,
          installedEngineModels: getInstalledModelIds(availableEngines),
          catalog: enrichCatalogWithInstalled(availableEngines)
        });
      } catch (err) {
        return sendJson(res, 502, {
          ok: false,
          error: err.message || 'Installation fehlgeschlagen',
          url: entry.releasesUrl || entry.url
        });
      }
    }

    if (req.method === 'POST' && pathname === '/api/engines/uninstall') {
      let body = {};
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
      const engineId = typeof body.engineId === 'string' ? body.engineId.trim().toLowerCase() : '';
      const entry = getCatalogEntry(engineId);
      if (!entry) {
        return sendJson(res, 400, { ok: false, error: `Unbekannte Engine-ID: ${engineId || '(leer)'}` });
      }
      try {
        await evictEnginePaths(path.join(enginesDir, engineId));
        const removed = uninstallEngineFromCatalog(engineId, { enginesDir });
        const availableEngines = scanAvailableEngines();
        return sendJson(res, 200, {
          ...removed,
          availableEngines,
          installedEngineModels: getInstalledModelIds(availableEngines),
          catalog: enrichCatalogWithInstalled(availableEngines)
        });
      } catch (err) {
        return sendJson(res, 500, {
          ok: false,
          error: err.message || 'Entfernen fehlgeschlagen'
        });
      }
    }

    if (req.method === 'POST' && pathname === '/api/benchmark') {
      let body = {};
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
      const benchDepth = clampInt(body.depth, 6, 18, 12);
      const benchPositions = [
        { name: 'Startstellung', fen: START_FEN },
        { name: 'Greek Gift', fen: 'r1bq1rk1/pppn1ppp/4p3/3pP3/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 1' },
        { name: 'Sizilianisch Drachen', fen: 'r1bq1rk1/pp2ppbp/2np1np1/8/3NP3/2N1BP2/PPPQ2PP/2KR1B1R w - - 0 9' }
      ];
      try {
        const eng = await ensureEngine();
        const positions = [];
        let totalMs = 0;
        let totalNodes = 0;
        for (const bp of benchPositions) {
          const t0 = Date.now();
          const r = await eng.analyze(bp.fen, {
            pureMode: true,
            style: 'pure',
            multiPV: 1,
            depth: benchDepth,
            deepVerify: false,
            sacrificeProbe: false,
            brilliantLookahead: false,
            softTimeMs: 4000,
            noCache: true,
            preempt: true
          });
          const elapsed = Math.max(1, r?.telemetry?.timeMs || (Date.now() - t0));
          const nodes = r?.telemetry?.nodes || 0;
          const nps = r?.telemetry?.nps || (nodes > 0 ? Math.round((nodes / elapsed) * 1000) : 0);
          totalMs += elapsed;
          totalNodes += nodes;
          positions.push({
            name: bp.name,
            move: r?.move || null,
            san: r?.san || null,
            depth: r?.depth || benchDepth,
            timeMs: elapsed,
            nodes,
            nps
          });
        }
        const avgMs = Math.round(totalMs / positions.length);
        const avgNps = totalMs > 0 && totalNodes > 0 ? Math.round((totalNodes / totalMs) * 1000) : 0;
        return sendJson(res, 200, {
          ok: true,
          engineName: eng.engineName,
          depth: benchDepth,
          totalMs,
          avgMs,
          totalNodes,
          avgNps,
          positions
        });
      } catch (err) {
        return sendJson(res, 503, { ok: false, error: `Benchmark fehlgeschlagen: ${err.message}` });
      }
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

    if (req.method === 'POST' && pathname === '/api/classify-move') {
      return handleClassifyMove(req, res);
    }

    if (req.method === 'GET' && pathname === '/api/book') {
      const fenParam = (reqUrl.searchParams.get('fen') || '').trim() || START_FEN;
      const { fen, error } = validateFenPayload({ fen: fenParam });
      if (error) return sendJson(res, 400, { error });
      const style = normalizeModeId(reqUrl.searchParams.get('style')) || 'brilliant';
      const rawMoves = (reqUrl.searchParams.get('moves') || '').trim();
      const sanMoves = rawMoves ? rawMoves.split(/[,\s]+/).filter(Boolean) : [];
      const opening = sanMoves.length > 0 ? detectOpening(sanMoves) : null;
      let weaknessProfile = null;
      const wpRaw = reqUrl.searchParams.get('weaknessProfile');
      if (wpRaw && wpRaw.trim()) {
        try { weaknessProfile = JSON.parse(wpRaw); } catch { weaknessProfile = null; }
      }
      const moves = listBookMoves(fen, { style, weaknessProfile });
      return sendJson(res, 200, { fen, style, opening, moves });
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
          const available = scanAvailableEngines();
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
        await closeArenaWorkers();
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
                supportsSyzygy: switched.supportsSyzygy,
                supportsClearHash: switched.supportsClearHash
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

    if (req.method === 'POST' && pathname === '/api/clear-hash') {
      try {
        const eng = await ensureEngine();
        const info = await eng.clearHash();
        lastError = null;
        return sendJson(res, 200, { ok: true, ...info });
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
      return serveFile(req, res, CHESS_JS_ESM);
    }
    if (pathname === '/openings.js') {
      return serveFile(req, res, OPENINGS_JS);
    }
    if (pathname === '/puzzles.js') {
      return serveFile(req, res, PUZZLES_JS);
    }
    if (pathname === '/chess960.js') {
      return serveFile(req, res, CHESS960_JS);
    }
    if (pathname === '/tournament.js') {
      return serveFile(req, res, TOURNAMENT_JS);
    }
    if (pathname === '/handicap.js') {
      return serveFile(req, res, HANDICAP_JS);
    }
    if (pathname === '/weakness.js') {
      return serveFile(req, res, WEAKNESS_JS);
    }

    const safePath = pathname === '/' ? '/index.html' : pathname;
    const resolved = path.normalize(path.join(PUBLIC_DIR, safePath));
    if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
      return sendJson(res, 403, { error: 'Zugriff verweigert' });
    }
    return serveFile(req, res, resolved);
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
    const closers = [engine.close(), closeArenaWorkers()];
    if (bgEngine) {
      closers.push(bgEngine.close());
      bgEngine = null;
      bgEngineInitPromise = null;
    }
    bgEvalCache.clear();
    for (const sub of extraEngines.values()) {
      closers.push(sub.close());
    }
    extraEngines.clear();
    await Promise.allSettled(closers);
  };

  return { server, engine, warmUp, shutdown };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  const port = clampInt(process.env.PORT, 1, 65535, 3000);
  const host = process.env.HOST || '127.0.0.1';
  const { server, warmUp, shutdown } = createAppServer();

  server.listen(port, host, () => {
    console.log(`Brilliant Chess v10.0.1 läuft unter http://${host}:${port}`);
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
