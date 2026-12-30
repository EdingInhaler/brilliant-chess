import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { Chess } from 'chess.js';
import {
  START_FEN,
  buildPositionCommand,
  compareCandidates,
  createAbortError,
  fenCorePrefix,
  getRecommendedHardware,
  makeOpponentTurnFen,
  parseInfoLine,
  parseInfoTelemetry,
  resolveEnginePath,
  toUci
} from './utils.js';
import { findTacticalSacrificeMoves } from './sacrifice.js';
import { findPlannedSacrificeInPv, selectBrilliantOrBest } from './setup.js';
import { buildPureEngineResult, normalizeModeId, selectMoveByMode } from './modes.js';

function createUciProcess(enginePath, engineArgs = []) {
  const spawnCwd = engineArgs.length === 0 && path.isAbsolute(enginePath) && fs.existsSync(path.dirname(enginePath))
    ? path.dirname(enginePath)
    : undefined;
  const engine = spawn(enginePath, engineArgs, {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    ...(spawnCwd ? { cwd: spawnCwd } : {})
  });

  let stdoutBuffer = '';
  const stderrChunks = [];
  const MAX_STDERR_LINES = 30;
  let closed = false;
  let exitInfo = null;
  let lastSpawnError = null;
  let activeWait = null;
  const pendingLines = [];

  const getStderrTail = () => stderrChunks.join('\n').trim();

  const rejectActive = (err) => {
    if (!activeWait) return;
    const wait = activeWait;
    activeWait = null;
    if (wait.timer) clearTimeout(wait.timer);
    wait.reject(err);
  };

  const resolveActive = (value) => {
    if (!activeWait) return;
    const wait = activeWait;
    activeWait = null;
    if (wait.timer) clearTimeout(wait.timer);
    wait.resolve(value);
  };

  const processLine = (line) => {
    if (!activeWait) {
      pendingLines.push(line);
      if (pendingLines.length > 500) pendingLines.shift();
      return;
    }
    try {
      activeWait.collect(line);
      if (activeWait.predicate(line)) {
        resolveActive(line);
      }
    } catch (err) {
      rejectActive(err);
    }
  };

  const drainPending = () => {
    while (activeWait && pendingLines.length > 0) {
      const next = pendingLines.shift();
      processLine(next);
    }
  };

  if (engine.stdin) {
    engine.stdin.on('error', () => {
      // EPIPE beim Beenden oder Engine-Crash sauber abfangen
    });
  }

  if (engine.stdout) {
    engine.stdout.on('data', (chunk) => {
      stdoutBuffer += chunk.toString('utf8');
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? '';
      for (const raw of lines) {
        const line = raw.trim();
        if (line) processLine(line);
      }
    });
  }

  if (engine.stderr) {
    engine.stderr.on('data', (chunk) => {
      const lines = chunk.toString('utf8').split(/\r?\n/).filter((l) => l.trim());
      for (const l of lines) {
        stderrChunks.push(l);
        if (stderrChunks.length > MAX_STDERR_LINES) stderrChunks.shift();
      }
    });
  }

  engine.on('error', (err) => {
    closed = true;
    const tail = getStderrTail();
    const message = tail ? `${err.message} (stderr: ${tail})` : err.message;
    lastSpawnError = message;
    rejectActive(new Error(`UCI-Engine-Fehler: ${message}`));
  });

  engine.on('exit', (code, signal) => {
    closed = true;
    exitInfo = { code, signal };
    const tail = getStderrTail();
    const details = `code=${code ?? 'null'}, signal=${signal ?? 'null'}${tail ? `, stderr: ${tail}` : ''}`;
    rejectActive(new Error(`UCI-Engine unerwartet beendet (${details})`));
  });

  const send = (cmd) => {
    if (closed || !engine.stdin || !engine.stdin.writable || engine.stdin.destroyed) {
      return false;
    }
    try {
      engine.stdin.write(`${cmd}\n`);
      return true;
    } catch {
      return false;
    }
  };

  const waitFor = (predicate, { collect = () => {}, timeoutMs = 30000, onTimeout = null } = {}) => {
    if (closed) {
      const tail = getStderrTail();
      const suffix = exitInfo
        ? ` (code=${exitInfo.code ?? 'null'}, signal=${exitInfo.signal ?? 'null'})`
        : (lastSpawnError ? ` (${lastSpawnError})` : '');
      return Promise.reject(
        new Error(`UCI-Engine ist nicht aktiv${suffix}${tail ? ` – stderr: ${tail}` : ''}`)
      );
    }

    return new Promise((resolve, reject) => {
      const wait = { predicate, collect, resolve, reject, timer: null };
      if (timeoutMs > 0) {
        wait.timer = setTimeout(() => {
          if (activeWait !== wait) return;
          activeWait = null;
          if (onTimeout) {
            try { onTimeout(); } catch { /* ignore */ }
          }
          const tail = getStderrTail();
          reject(new Error(`UCI-Zeitüberschreitung nach ${timeoutMs} ms${tail ? ` (stderr: ${tail})` : ''}`));
        }, timeoutMs);
      }
      activeWait = wait;
      drainPending();
    });
  };

  const isAlive = () => !closed && engine.exitCode === null;

  const close = async (graceMs = 500) => {
    if (closed) return;
    send('quit');
    await new Promise((resolve) => {
      if (closed) return resolve();
      const timer = setTimeout(() => {
        try { engine.kill(); } catch { /* ignore */ }
        resolve();
      }, graceMs);
      engine.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    closed = true;
  };

  const clearPending = () => {
    pendingLines.length = 0;
  };

  return { engine, send, waitFor, isAlive, close, clearPending, getStderrTail };
}

function selectBestDepthCandidates(byDepth, fallbackBestMove, multiPV, legalMoveCount) {
  const targetCount = Math.min(multiPV, legalMoveCount);
  const depthsDesc = [...byDepth.keys()].sort((a, b) => b - a);

  // 1. Höchste vollständig abgeschlossene Tiefe (alle MultiPV-Zeilen vorhanden)
  for (const depth of depthsDesc) {
    const pvMap = byDepth.get(depth);
    if (pvMap.size >= targetCount) {
      return [...pvMap.values()].sort(compareCandidates);
    }
  }

  // 2. Fallback: höchste Tiefe, die den von der Engine gemeldeten bestmove enthält
  if (fallbackBestMove) {
    for (const depth of depthsDesc) {
      const pvMap = byDepth.get(depth);
      const entries = [...pvMap.values()];
      if (entries.some((e) => e.move === fallbackBestMove)) {
        return entries.sort(compareCandidates);
      }
    }
  }

  // 3. Letzter Fallback: höchste überhaupt beobachtete Tiefe
  if (depthsDesc.length > 0) {
    return [...byDepth.get(depthsDesc[0]).values()].sort(compareCandidates);
  }

  return [];
}

/**
 * Persistente UCI-Engine-Session mit Serialisierung, MultiPV-Tiefensynchronisierung,
 * WDL, nativem UCI_Elo, go infinite und konfigurierbarer Opfer-Erkennung.
 */
export class BrilliantEngine {
  constructor(options = {}) {
    const hw = getRecommendedHardware();
    this.enginePath = resolveEnginePath(options.enginePath);
    this.engineArgs = Array.isArray(options.engineArgs) ? options.engineArgs : [];
    this.threads = Math.max(1, Number(options.threads) || hw.threads || 1);
    this.hash = Math.max(1, Number(options.hash) || hw.hash || 64);
    this.syzygyPath = typeof (options.syzygyPath ?? process.env.SYZYGY_PATH) === 'string'
      ? String(options.syzygyPath ?? process.env.SYZYGY_PATH).trim()
      : '';
    this.defaultDepth = Math.max(1, Number(options.defaultDepth) || 20);
    this.defaultMultiPV = Math.max(1, Number(options.defaultMultiPV) || 6);
    this.timeoutMs = Math.max(100, Number(options.timeoutMs) || 60000);
    this.brilliantHunt = options.brilliantHunt !== false;
    this.brilliantToleranceCp = Number.isFinite(options.brilliantToleranceCp)
      ? Number(options.brilliantToleranceCp)
      : 35;
    this.minEvalCp = Number.isFinite(options.minEvalCp) ? Number(options.minEvalCp) : -60;
    this.maxBestEvalCp = Number.isFinite(options.maxBestEvalCp) ? Number(options.maxBestEvalCp) : 450;
    this.maxMateDelay = Number.isFinite(options.maxMateDelay) ? Number(options.maxMateDelay) : 0;

    this._session = null;
    this._initPromise = null;
    this._queue = Promise.resolve();
    this._currentMultiPV = null;
    this._currentLimitStrength = false;
    this._currentUciElo = null;
    this._closed = false;
    this._preemptGen = 0;
    this._activeSearch = null;
    this._analysisCache = new Map();
    this._analysisCacheMax = 200;

    this.engineName = null;
    this.supportsMultiPV = false;
    this.supportsWDL = false;
    this.supportsLimitStrength = false;
    this.supportsSyzygy = false;
    this.supportsClearHash = false;
    this.uciOptions = new Map();
  }

  clearCache() {
    this._analysisCache.clear();
  }

  _makeCacheKey(fen, { multiPV, selectionOptions, deepVerify, skipSetup, architectMode = false, architectMaxLossCp = 10, sacrificeProbe = true, brilliantLookahead = true, style = '', pureMode = false }) {
    return `${fenCorePrefix(fen)}|mpv:${multiPV}|tol:${selectionOptions.brilliantToleranceCp}|hunt:${selectionOptions.brilliantHunt ? 1 : 0}|min:${selectionOptions.minEvalCp}|max:${selectionOptions.maxBestEvalCp}|md:${selectionOptions.maxMateDelay}|dv:${deepVerify ? 1 : 0}|ss:${skipSetup ? 1 : 0}|arch:${architectMode ? 1 : 0}|aml:${architectMode ? architectMaxLossCp : 0}|sp:${sacrificeProbe ? 1 : 0}|la:${brilliantLookahead ? 1 : 0}|st:${style || ''}|pure:${pureMode ? 1 : 0}`;
  }

  _hasRepeatedPosition(baseFen, uciMoves) {
    if (!Array.isArray(uciMoves) || uciMoves.length < 4) return false;
    try {
      const replay = new Chess(baseFen || START_FEN);
      const seen = new Set([fenCorePrefix(replay.fen())]);
      for (const uci of uciMoves) {
        if (typeof uci !== 'string' || uci.length < 4) return false;
        const m = replay.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          ...(uci[4] ? { promotion: uci[4] } : {})
        });
        if (!m) return false;
        const key = fenCorePrefix(replay.fen());
        if (seen.has(key)) return true;
        seen.add(key);
      }
      return false;
    } catch {
      return false;
    }
  }

  _clampOption(name, value) {
    const opt = this.uciOptions.get(name.toLowerCase());
    if (!opt || opt.type !== 'spin') return value;
    let v = Math.round(Number(value));
    if (Number.isFinite(opt.min)) v = Math.max(opt.min, v);
    if (Number.isFinite(opt.max)) v = Math.min(opt.max, v);
    return v;
  }

  get ready() {
    return Boolean(this._session && this._session.isAlive() && !this._closed);
  }

  _enqueue(fn) {
    const run = this._queue.then(fn, fn);
    this._queue = run.catch(() => {});
    return run;
  }

  async init() {
    if (this._closed) {
      throw new Error('BrilliantEngine wurde bereits geschlossen');
    }
    if (this._session && this._session.isAlive()) {
      return this;
    }
    if (this._initPromise) {
      return this._initPromise;
    }

    this._initPromise = this._startSession().finally(() => {
      this._initPromise = null;
    });
    return this._initPromise;
  }

  async _startSession() {
    if (this._session) {
      await this._session.close(200);
      this._session = null;
    }

    const session = createUciProcess(this.enginePath, this.engineArgs);
    this._session = session;
    this.engineName = null;
    this.supportsMultiPV = false;
    this.supportsWDL = false;
    this.supportsLimitStrength = false;
    this.supportsSyzygy = false;
    this.supportsClearHash = false;
    this.uciOptions = new Map();
    this._currentMultiPV = null;
    this._currentLimitStrength = false;
    this._currentUciElo = null;

    try {
      const uciOk = session.waitFor(
        (line) => line === 'uciok',
        {
          timeoutMs: Math.min(this.timeoutMs, 10000),
          collect: (line) => {
            if (line.startsWith('id name ')) {
              this.engineName = line.slice(8).trim();
            }
            const optMatch = line.match(/^option name (.+?) type (\S+)(.*)$/i);
            if (optMatch) {
              const optName = optMatch[1].trim();
              const optType = optMatch[2].toLowerCase();
              const rest = optMatch[3] || '';
              const minMatch = rest.match(/\bmin\s+(-?\d+)/i);
              const maxMatch = rest.match(/\bmax\s+(-?\d+)/i);
              this.uciOptions.set(optName.toLowerCase(), {
                name: optName,
                type: optType,
                min: minMatch ? parseInt(minMatch[1], 10) : null,
                max: maxMatch ? parseInt(maxMatch[1], 10) : null
              });
              if (optName.toLowerCase() === 'multipv') {
                this.supportsMultiPV = true;
              }
            }
          }
        }
      );

      if (!session.send('uci')) {
        throw new Error(`Konnte 'uci' nicht an ${this.enginePath} senden`);
      }
      await uciOk;

      this.supportsWDL = this.uciOptions.has('uci_showwdl');
      this.supportsLimitStrength = this.uciOptions.has('uci_limitstrength') && this.uciOptions.has('uci_elo');
      this.supportsSyzygy = this.uciOptions.has('syzygypath');
      this.supportsClearHash = this.uciOptions.has('clear hash');

      this.threads = Math.max(1, this._clampOption('threads', this.threads));
      this.hash = Math.max(1, this._clampOption('hash', this.hash));
      session.send(`setoption name Threads value ${this.threads}`);
      session.send(`setoption name Hash value ${this.hash}`);
      if (this.supportsWDL) {
        session.send('setoption name UCI_ShowWDL value true');
      }
      if (this.syzygyPath && this.supportsSyzygy) {
        session.send(`setoption name SyzygyPath value ${this.syzygyPath}`);
      }
      if (this.supportsMultiPV) {
        const clampedMultiPV = Math.max(1, this._clampOption('multipv', this.defaultMultiPV));
        session.send(`setoption name MultiPV value ${clampedMultiPV}`);
        this._currentMultiPV = clampedMultiPV;
      }

      const readyOk = session.waitFor((line) => line === 'readyok', {
        timeoutMs: Math.min(this.timeoutMs, 10000)
      });
      session.send('isready');
      await readyOk;

      return this;
    } catch (err) {
      await session.close(200);
      if (this._session === session) this._session = null;
      throw err;
    }
  }

  async newGame() {
    this._cancelActivePreemptible();
    return this._enqueue(async () => {
      await this.init();
      const session = this._session;
      session.clearPending();
      const readyOk = session.waitFor((line) => line === 'readyok', {
        timeoutMs: Math.min(this.timeoutMs, 10000)
      });
      session.send('ucinewgame');
      session.send('isready');
      await readyOk;
    });
  }

  async configure({ threads, hash, syzygyPath } = {}) {
    this._cancelActivePreemptible();
    return this._enqueue(async () => {
      let changed = false;
      let syzygyChanged = false;
      if (threads !== undefined && Number.isFinite(Number(threads))) {
        const rawThreads = Math.max(1, Math.min(128, Math.round(Number(threads))));
        this.threads = Math.max(1, this._clampOption('threads', rawThreads));
        changed = true;
      }
      if (hash !== undefined && Number.isFinite(Number(hash))) {
        const rawHash = Math.max(1, Math.min(16384, Math.round(Number(hash))));
        this.hash = Math.max(1, this._clampOption('hash', rawHash));
        changed = true;
      }
      if (syzygyPath !== undefined && typeof syzygyPath === 'string') {
        this.syzygyPath = syzygyPath.trim();
        changed = true;
        syzygyChanged = true;
      }
      if (changed && this._session && this._session.isAlive()) {
        this.clearCache();
        const session = this._session;
        session.clearPending();
        const readyOk = session.waitFor((line) => line === 'readyok', {
          timeoutMs: Math.min(this.timeoutMs, 10000)
        });
        session.send(`setoption name Threads value ${this.threads}`);
        session.send(`setoption name Hash value ${this.hash}`);
        if (syzygyChanged && this.supportsSyzygy) {
          session.send(`setoption name SyzygyPath value ${this.syzygyPath}`);
        }
        session.send('isready');
        await readyOk;
      } else if (changed) {
        this.clearCache();
      }
      const out = { threads: this.threads, hash: this.hash };
      if (syzygyPath !== undefined) out.syzygyPath = this.syzygyPath;
      return out;
    });
  }

  async clearHash() {
    this._cancelActivePreemptible();
    return this._enqueue(async () => {
      await this.init();
      this.clearCache();
      const session = this._session;
      session.clearPending();
      const method = this.supportsClearHash ? 'Clear Hash' : 'ucinewgame';
      const readyOk = session.waitFor((line) => line === 'readyok', {
        timeoutMs: Math.min(this.timeoutMs, 10000)
      });
      if (this.supportsClearHash) {
        session.send('setoption name Clear Hash');
      } else {
        session.send('ucinewgame');
      }
      session.send('isready');
      await readyOk;
      return { ok: true, cleared: true, method };
    });
  }

  async switchEngine(newEnginePath) {
    if (!newEnginePath || typeof newEnginePath !== 'string') {
      throw new Error('Ungültiger Engine-Pfad');
    }
    this._cancelActivePreemptible();
    return this._enqueue(async () => {
      this.clearCache();
      this.enginePath = newEnginePath;
      this.engineArgs = [];
      if (this._session) {
        await this._session.close(300);
        this._session = null;
      }
      await this._startSession();
      return {
        ready: this.ready,
        engineName: this.engineName,
        enginePath: this.enginePath,
        supportsMultiPV: this.supportsMultiPV,
        supportsWDL: this.supportsWDL,
        supportsLimitStrength: this.supportsLimitStrength,
        supportsSyzygy: this.supportsSyzygy,
        supportsClearHash: this.supportsClearHash,
        threads: this.threads,
        hash: this.hash,
        syzygyPath: this.syzygyPath
      };
    });
  }

  _cancelActivePreemptible() {
    this._preemptGen += 1;
    if (this._activeSearch && this._activeSearch.preemptible) {
      this._activeSearch.cancel();
    }
    return this._preemptGen;
  }

  async analyzeStream(fen, options = {}, onProgress = null) {
    if (typeof fen !== 'string' || !fen.trim()) {
      throw new Error('Ungültige FEN: leerer String');
    }

    let chess;
    try {
      chess = new Chess(fen);
    } catch (err) {
      throw new Error(`Ungültige FEN: ${err.message}`);
    }

    const legalMoves = chess.moves({ verbose: true });
    if (legalMoves.length === 0) {
      return null;
    }

    const rawStyle = normalizeModeId(options.style);
    const engineStyle = rawStyle && rawStyle !== 'human' && rawStyle !== 'tal' ? rawStyle : null;
    const pureMode = Boolean(options.pureMode || engineStyle === 'pure');
    const isLoseless = engineStyle === 'loseless';
    const isRandomless = engineStyle === 'randomless';
    const infinite = Boolean(options.infinite);
    const depth = Math.max(1, Number(options.depth) || this.defaultDepth);
    const movetime = options.movetime ? Math.max(50, Number(options.movetime)) : null;
    const multiPV = pureMode
      ? Math.max(1, Number(options.multiPV) || 1)
      : Math.max(1, Number(options.multiPV) || this.defaultMultiPV);
    const timeoutMs = Math.max(100, Number(options.timeoutMs) || this.timeoutMs);
    const effectiveTimeoutMs = infinite ? 0 : timeoutMs;
    const softTimeMs = !infinite && Number(options.softTimeMs) > 0
      ? Math.max(100, Number(options.softTimeMs))
      : null;
    const deepVerify = !pureMode && !isLoseless && !infinite && Boolean(options.deepVerify);
    const skipSetup = (pureMode || isLoseless) ? true : Boolean(options.skipSetup);
    const skipSetupVerify = Boolean(options.skipSetupVerify);
    const architectMode = (pureMode || isLoseless) ? false : Boolean(options.architectMode || engineStyle === 'architect');
    const architectMaxLossCp = Number.isFinite(options.architectMaxLossCp)
      ? Math.max(0, Math.min(30, Number(options.architectMaxLossCp)))
      : 10;
    const reqSacrificeProbe = (pureMode || isLoseless) ? false : options.sacrificeProbe !== false;
    const reqBrilliantLookahead = (pureMode || isLoseless) ? false : options.brilliantLookahead !== false;
    const probeMaxMoves = Math.max(2, Math.min(12, Number(options.probeMaxMoves) || (architectMode ? 10 : 8)));
    const lookaheadWidth = Math.max(1, Math.min(5, Number(options.lookaheadWidth) || (architectMode ? 4 : 3)));
    const fastForcedMove = !pureMode && Boolean(options.fastForcedMove) && legalMoves.length === 1;
    const effDepth = fastForcedMove
      ? Math.min(depth, 8)
      : (isLoseless && !infinite ? Math.min(depth, 10) : depth);
    const effMultiPV = fastForcedMove
      ? 1
      : (isLoseless ? Math.max(multiPV, Math.min(legalMoves.length, 64)) : multiPV);
    const effDeepVerify = fastForcedMove ? false : deepVerify;
    const effSoftTimeMs = fastForcedMove
      ? 250
      : (isLoseless && !infinite && !movetime ? Math.min(softTimeMs || 2000, 2000) : softTimeMs);
    const smartStop = !pureMode && !isLoseless && Boolean(options.smartStop) && Boolean(effSoftTimeMs);
    const isPrefetch = Boolean(options.isPrefetch);
    const avoidRepetition = Boolean(options.avoidRepetition);
    const contemptLevel = Math.max(0, Math.min(2, parseInt(options.contemptLevel, 10) || 0));
    const customProfile = options.customProfile && typeof options.customProfile === 'object' ? options.customProfile : null;
    const weaknessProfile = options.weaknessProfile && typeof options.weaknessProfile === 'object' ? options.weaknessProfile : null;
    const noCache = Boolean(options.noCache || isRandomless || avoidRepetition || contemptLevel > 0 || customProfile || weaknessProfile);
    const baseFen = options.baseFen || null;
    const uciMoves = Array.isArray(options.uciMoves) ? options.uciMoves : null;
    const preempt = Boolean(options.preempt);
    const signal = options.signal || null;

    const reqLimitEnabled = Boolean(
      !pureMode &&
      options.limitStrength &&
      (options.limitStrength === true || options.limitStrength.enabled)
    );
    const reqLimitElo = typeof options.limitStrength === 'object' && options.limitStrength
      ? Number(options.limitStrength.elo) || 1600
      : Number(options.elo) || 1600;

    if (signal?.aborted) {
      throw createAbortError();
    }

    const selectionOptions = {
      brilliantHunt: (pureMode || isLoseless)
        ? false
        : (typeof options.brilliantHunt === 'boolean' ? options.brilliantHunt : this.brilliantHunt),
      brilliantToleranceCp: pureMode
        ? 0
        : (Number.isFinite(options.brilliantToleranceCp)
            ? Number(options.brilliantToleranceCp)
            : this.brilliantToleranceCp),
      minEvalCp: Number.isFinite(options.minEvalCp) ? Number(options.minEvalCp) : this.minEvalCp,
      maxBestEvalCp: Number.isFinite(options.maxBestEvalCp)
        ? Number(options.maxBestEvalCp)
        : this.maxBestEvalCp,
      maxMateDelay: Number.isFinite(options.maxMateDelay)
        ? Number(options.maxMateDelay)
        : this.maxMateDelay,
      architectMode,
      architectMaxLossCp
    };

    const hasRepetition = !noCache && !infinite && !reqLimitEnabled && !movetime && !fastForcedMove
      ? this._hasRepeatedPosition(baseFen, uciMoves)
      : false;
    const canUseCache = !infinite && !reqLimitEnabled && !noCache && !movetime && !fastForcedMove && !hasRepetition;
    const cacheKey = canUseCache
      ? this._makeCacheKey(fen, {
          multiPV: effMultiPV,
          selectionOptions,
          deepVerify: effDeepVerify,
          skipSetup,
          architectMode,
          architectMaxLossCp,
          sacrificeProbe: reqSacrificeProbe,
          brilliantLookahead: reqBrilliantLookahead,
          style: engineStyle || '',
          pureMode
        })
      : null;

    const isCacheSufficient = (entry) => Boolean(
      entry &&
      entry.depth >= effDepth &&
      (!effDeepVerify || entry.verified || (!entry.isBrilliant && !(!skipSetupVerify && (entry.isBrilliantSetup || architectMode) && entry.move !== entry.bestMove)))
    );

    if (canUseCache) {
      const cached = this._analysisCache.get(cacheKey);
      if (isCacheSufficient(cached)) {
        if (preempt || (!isPrefetch && this._activeSearch?.isPrefetch)) {
          this._cancelActivePreemptible();
        }
        this._analysisCache.delete(cacheKey);
        this._analysisCache.set(cacheKey, cached);
        const hit = { ...cached, fromCache: true };
        if (onProgress) {
          try { onProgress(hit); } catch { /* ignore */ }
        }
        return hit;
      }
    }

    const myGen = (preempt || (!isPrefetch && this._activeSearch?.isPrefetch))
      ? this._cancelActivePreemptible()
      : this._preemptGen;

    return this._enqueue(async () => {
      if (((preempt || isPrefetch) && myGen !== this._preemptGen) || signal?.aborted) {
        throw createAbortError();
      }
      if (canUseCache) {
        const cachedInner = this._analysisCache.get(cacheKey);
        if (isCacheSufficient(cachedInner)) {
          this._analysisCache.delete(cacheKey);
          this._analysisCache.set(cacheKey, cachedInner);
          const hit = { ...cachedInner, fromCache: true };
          if (onProgress) {
            try { onProgress(hit); } catch { /* ignore */ }
          }
          return hit;
        }
      }

      await this.init();
      const session = this._session;
      session.clearPending();

      const setMultiPV = async (val) => {
        if (!this.supportsMultiPV) return;
        const clamped = Math.max(1, this._clampOption('multipv', val));
        if (this._currentMultiPV === clamped) return;
        const readyOk = session.waitFor((line) => line === 'readyok', {
          timeoutMs: Math.min(timeoutMs, 10000)
        });
        session.send(`setoption name MultiPV value ${clamped}`);
        session.send('isready');
        await readyOk;
        this._currentMultiPV = clamped;
      };

      const setStrengthLimit = async (enabled, eloVal = 1600) => {
        if (!this.supportsLimitStrength) return false;
        const clampedElo = Math.max(800, this._clampOption('uci_elo', eloVal));
        if (
          this._currentLimitStrength === enabled &&
          (!enabled || this._currentUciElo === clampedElo)
        ) {
          return enabled;
        }
        const readyOk = session.waitFor((line) => line === 'readyok', {
          timeoutMs: Math.min(timeoutMs, 10000)
        });
        session.send(`setoption name UCI_LimitStrength value ${enabled ? 'true' : 'false'}`);
        if (enabled) {
          session.send(`setoption name UCI_Elo value ${clampedElo}`);
          this._currentUciElo = clampedElo;
        }
        session.send('isready');
        await readyOk;
        this._currentLimitStrength = enabled;
        return enabled;
      };

      let strengthWasEnabled = false;
      await setMultiPV(effMultiPV);
      if (reqLimitEnabled && this.supportsLimitStrength) {
        strengthWasEnabled = await setStrengthLimit(true, reqLimitElo);
      } else if (this._currentLimitStrength) {
        await setStrengthLimit(false);
      }

      const posCmd = buildPositionCommand(fen, baseFen, uciMoves);
      const goCmd = infinite
        ? 'go infinite'
        : movetime
          ? `go movetime ${movetime}`
          : `go depth ${effDepth}`;
      let sorted = [];
      let aborted = false;
      let stopSent = false;
      let softStopSent = false;
      let postStopTimer = null;
      let softTimer = null;

      const telemetry = { nodes: null, nps: null, hashfull: null, seldepth: null, timeMs: null, tbhits: null, currmove: null };
      let stageBaseNodes = 0;
      let stageMaxNodes = 0;
      const advanceTelemetryStage = () => {
        stageBaseNodes += stageMaxNodes;
        stageMaxNodes = 0;
      };
      const mergeTelemetry = (line) => {
        const t = parseInfoTelemetry(line);
        if (!t) return;
        if (t.nodes !== null) {
          stageMaxNodes = Math.max(stageMaxNodes, t.nodes);
          telemetry.nodes = stageBaseNodes + stageMaxNodes;
        }
        if (t.nps !== null) telemetry.nps = t.nps;
        if (t.hashfull !== null) telemetry.hashfull = t.hashfull;
        if (t.seldepth !== null) {
          telemetry.seldepth = Math.max(telemetry.seldepth || 0, t.seldepth);
        }
        if (t.timeMs !== null) telemetry.timeMs = t.timeMs;
        if (t.tbhits !== undefined) telemetry.tbhits = t.tbhits;
        if (t.currmove !== undefined) telemetry.currmove = t.currmove;
      };

      const searchStats = {
        candidatesEvaluated: 0,
        sacrificeProbed: 0,
        lookaheadBranches: 0,
        lookaheadLines: 0,
        pvMaxPlies: 0,
        totalMovesScanned: 0
      };

      const effSacrificeProbe = Boolean(
        !pureMode &&
        reqSacrificeProbe &&
        selectionOptions.brilliantHunt &&
        !skipSetup &&
        !infinite &&
        !fastForcedMove &&
        !movetime &&
        !reqLimitEnabled &&
        this.supportsMultiPV
      );
      const effBrilliantLookahead = Boolean(
        !pureMode &&
        reqBrilliantLookahead &&
        selectionOptions.brilliantHunt &&
        !skipSetup &&
        !infinite &&
        !fastForcedMove &&
        !movetime &&
        !reqLimitEnabled &&
        this.supportsMultiPV
      );

      const applyEngineMode = (res, isProg = false) => {
        if (engineStyle && res && (isLoseless || !skipSetup) && (!isProg || (res.depth || 0) >= 8)) {
          return selectMoveByMode(fen, res, {
            style: engineStyle,
            baseFen,
            uciMoves,
            avoidRepetition,
            contemptLevel,
            customProfile,
            weaknessProfile,
            ...(typeof options.rng === 'function' ? { rng: options.rng } : {})
          });
        }
        return res;
      };

      const buildResult = (entries, isProg = false) => {
        if (pureMode) {
          const pureRes = buildPureEngineResult(fen, entries, { telemetry: { ...telemetry }, isProgress: isProg });
          if ((avoidRepetition || contemptLevel > 0) && pureRes) {
            return selectMoveByMode(fen, pureRes, {
              style: 'pure',
              baseFen,
              uciMoves,
              avoidRepetition,
              contemptLevel
            });
          }
          return pureRes;
        }
        return applyEngineMode(
          selectBrilliantOrBest(fen, entries, { ...selectionOptions, isProgress: isProg, skipSetup }),
          isProg
        );
      };

      const sendStopOnce = () => {
        if (stopSent) return;
        stopSent = true;
        aborted = true;
        session.send('stop');
        // Sicherheitsnetz: nur schließen, falls die Engine gar kein bestmove mehr sendet
        postStopTimer = setTimeout(() => {
          session.close(150).catch(() => {});
          if (this._session === session) this._session = null;
        }, 1500);
        postStopTimer.unref?.();
      };

      const clearPostStop = () => {
        if (postStopTimer) {
          clearTimeout(postStopTimer);
          postStopTimer = null;
        }
      };

      const clearSoftTimer = () => {
        if (softTimer) {
          clearTimeout(softTimer);
          softTimer = null;
        }
      };

      const onSignalAbort = () => sendStopOnce();
      if (signal) {
        signal.addEventListener('abort', onSignalAbort, { once: true });
      }

      this._activeSearch = {
        gen: myGen,
        preemptible: preempt || isPrefetch,
        isPrefetch,
        cancel: sendStopOnce
      };

      const runSingleMoveVerify = async (targetMove, verifyDepth, verifySoftMs) => {
        if (aborted || !this.supportsMultiPV || !session.isAlive()) return null;
        advanceTelemetryStage();
        await setMultiPV(1);
        if (aborted) return null;

        let deepestExact = null;
        let vTimer = null;
        let vStopped = false;
        const clearVTimer = () => {
          if (vTimer) {
            clearTimeout(vTimer);
            vTimer = null;
          }
        };

        const armVTimer = (ms) => {
          clearVTimer();
          vTimer = setTimeout(() => {
            if (aborted || vStopped) return;
            if (deepestExact) {
              vStopped = true;
              session.send('stop');
            } else {
              armVTimer(250);
            }
          }, ms);
          vTimer.unref?.();
        };

        const searchDone = session.waitFor(
          (line) => line.startsWith('bestmove '),
          {
            timeoutMs: Math.max(2500, Math.min(timeoutMs, verifySoftMs + 4000)),
            onTimeout: () => {
              session.send('stop');
            },
            collect: (line) => {
              if (aborted) return;
              mergeTelemetry(line);
              const parsed = parseInfoLine(line);
              if (!parsed || parsed.move !== targetMove) return;
              if (!deepestExact || parsed.depth >= deepestExact.depth) {
                deepestExact = parsed;
              }
            }
          }
        );

        session.send(posCmd);
        session.send(`go depth ${verifyDepth} searchmoves ${targetMove}`);
        armVTimer(verifySoftMs);

        try {
          await searchDone;
        } catch {
          clearVTimer();
          clearPostStop();
          if (aborted) throw createAbortError();
          return null;
        } finally {
          clearVTimer();
          clearPostStop();
        }
        return deepestExact;
      };

      const runMultiMoveProbe = async (probeMoves, probeDepth, probeMultiPV, probeSoftMs) => {
        if (aborted || !this.supportsMultiPV || !session.isAlive() || !Array.isArray(probeMoves) || probeMoves.length === 0) {
          return [];
        }
        advanceTelemetryStage();
        const targetMpv = Math.max(1, Math.min(probeMultiPV, probeMoves.length));
        await setMultiPV(targetMpv);
        if (aborted) return [];

        const allowed = new Set(probeMoves);
        const byDepth = new Map();
        let pTimer = null;
        let pStopped = false;
        let pRetries = 0;

        const clearPTimer = () => {
          if (pTimer) {
            clearTimeout(pTimer);
            pTimer = null;
          }
        };

        const armPTimer = (ms) => {
          clearPTimer();
          pTimer = setTimeout(() => {
            if (aborted || pStopped) return;
            if (byDepth.size > 0 || pRetries >= 2) {
              pStopped = true;
              session.send('stop');
            } else {
              pRetries += 1;
              armPTimer(200);
            }
          }, ms);
          pTimer.unref?.();
        };

        const searchDone = session.waitFor(
          (line) => line.startsWith('bestmove '),
          {
            timeoutMs: Math.max(2000, Math.min(timeoutMs, probeSoftMs + 3000)),
            onTimeout: () => {
              session.send('stop');
            },
            collect: (line) => {
              if (aborted) return;
              mergeTelemetry(line);
              const parsed = parseInfoLine(line);
              if (!parsed || !allowed.has(parsed.move)) return;
              let pvMap = byDepth.get(parsed.depth);
              if (!pvMap) {
                pvMap = new Map();
                byDepth.set(parsed.depth, pvMap);
              }
              pvMap.set(parsed.pvIdx, parsed);
            }
          }
        );

        session.send(posCmd);
        session.send(`go depth ${probeDepth} searchmoves ${probeMoves.join(' ')}`);
        armPTimer(probeSoftMs);

        let bestLine = null;
        try {
          bestLine = await searchDone;
        } catch {
          clearPTimer();
          clearPostStop();
          if (aborted) throw createAbortError();
          return [];
        } finally {
          clearPTimer();
          clearPostStop();
        }
        if (aborted) throw createAbortError();
        const bestMove = bestLine ? bestLine.split(/\s+/)[1] : null;
        return selectBestDepthCandidates(byDepth, bestMove, targetMpv, probeMoves.length);
      };

      const runPositionLookahead = async (subPosCmd, subLegalCount, lookDepth, lookMultiPV, lookSoftMs) => {
        if (aborted || !this.supportsMultiPV || !session.isAlive() || subLegalCount <= 0) {
          return [];
        }
        advanceTelemetryStage();
        const targetMpv = Math.max(1, Math.min(lookMultiPV, subLegalCount));
        await setMultiPV(targetMpv);
        if (aborted) return [];

        const byDepth = new Map();
        let lTimer = null;
        let lStopped = false;
        let lRetries = 0;

        const clearLTimer = () => {
          if (lTimer) {
            clearTimeout(lTimer);
            lTimer = null;
          }
        };

        const armLTimer = (ms) => {
          clearLTimer();
          lTimer = setTimeout(() => {
            if (aborted || lStopped) return;
            if (byDepth.size > 0 || lRetries >= 2) {
              lStopped = true;
              session.send('stop');
            } else {
              lRetries += 1;
              armLTimer(200);
            }
          }, ms);
          lTimer.unref?.();
        };

        const searchDone = session.waitFor(
          (line) => line.startsWith('bestmove '),
          {
            timeoutMs: Math.max(1800, Math.min(timeoutMs, lookSoftMs + 2500)),
            onTimeout: () => {
              session.send('stop');
            },
            collect: (line) => {
              if (aborted) return;
              mergeTelemetry(line);
              const parsed = parseInfoLine(line);
              if (!parsed) return;
              let pvMap = byDepth.get(parsed.depth);
              if (!pvMap) {
                pvMap = new Map();
                byDepth.set(parsed.depth, pvMap);
              }
              pvMap.set(parsed.pvIdx, parsed);
            }
          }
        );

        session.send(subPosCmd);
        session.send(`go depth ${lookDepth}`);
        armLTimer(lookSoftMs);

        let bestLine = null;
        try {
          bestLine = await searchDone;
        } catch {
          clearLTimer();
          clearPostStop();
          if (aborted) throw createAbortError();
          return [];
        } finally {
          clearLTimer();
          clearPostStop();
        }
        if (aborted) throw createAbortError();
        const bestMove = bestLine ? bestLine.split(/\s+/)[1] : null;
        return selectBestDepthCandidates(byDepth, bestMove, targetMpv, subLegalCount);
      };

      const searchStartMs = Date.now();
      try {
        if (this.supportsMultiPV) {
          const byDepth = new Map();
          const targetCount = Math.min(effMultiPV, legalMoves.length);
          const minProgressDepth = pureMode ? 1 : (infinite ? 2 : (effDepth <= 6 ? 2 : 3));
          let lastEmittedDepth = 0;
          let lastEmitMs = 0;
          let lastPureResult = null;
          let lastHeartbeatNodes = null;
          let lastHeartbeatMove = null;
          let earlyStopSent = false;
          let lastCompletedDepth = 0;
          let lastTopMove = null;
          let lastTopScore = null;
          let stableDepths = 0;
          let lastStableKind = null;

          const armSoftTimer = (ms) => {
            clearSoftTimer();
            softTimer = setTimeout(() => {
              if (aborted || softStopSent) return;
              if (byDepth.size > 0) {
                softStopSent = true;
                session.send('stop');
              } else {
                armSoftTimer(250);
              }
            }, ms);
            softTimer.unref?.();
          };

          const searchDone = session.waitFor(
            (line) => line.startsWith('bestmove '),
            {
              timeoutMs: effectiveTimeoutMs,
              onTimeout: () => {
                session.send('stop');
              },
              collect: (line) => {
                if (aborted) return;
                mergeTelemetry(line);
                const parsed = parseInfoLine(line);
                if (!parsed) {
                  // Live-Telemetrie-Heartbeat im pureMode bei langen Tiefen (z. B. T30 -> T35)
                  if (
                    onProgress &&
                    pureMode &&
                    lastPureResult &&
                    lastEmittedDepth > 0 &&
                    (telemetry.nodes !== lastHeartbeatNodes || telemetry.currmove !== lastHeartbeatMove)
                  ) {
                    const hbNow = Date.now();
                    if ((hbNow - lastEmitMs) >= 180) {
                      lastEmitMs = hbNow;
                      lastHeartbeatNodes = telemetry.nodes;
                      lastHeartbeatMove = telemetry.currmove;
                      try {
                        onProgress({ ...lastPureResult, telemetry: { ...telemetry } });
                      } catch { /* ignore */ }
                    }
                  }
                  return;
                }
                let pvMap = byDepth.get(parsed.depth);
                if (!pvMap) {
                  pvMap = new Map();
                  byDepth.set(parsed.depth, pvMap);
                }
                pvMap.set(parsed.pvIdx, parsed);

                if (pvMap.size < targetCount) return;

                let sortedEntries = null;
                const getEntries = () => {
                  if (!sortedEntries) {
                    sortedEntries = [...pvMap.values()].sort(compareCandidates);
                  }
                  return sortedEntries;
                };

                // Early-Stop: erzwungenes Matt (<=5) oder stabile Top-Linie bei smartStop (nie in pureMode)
                if (!infinite && !movetime && !pureMode && !earlyStopSent && parsed.depth > lastCompletedDepth) {
                  lastCompletedDepth = parsed.depth;
                  const entries = getEntries();
                  const top = entries[0];
                  if (
                    effDepth > 12 &&
                    top &&
                    top.scoreType === 'mate' &&
                    top.mateIn > 0 &&
                    top.mateIn <= 5 &&
                    parsed.depth >= Math.max(12, top.mateIn * 2 + 6)
                  ) {
                    earlyStopSent = true;
                    session.send('stop');
                  } else if (smartStop && top) {
                    const topScore = top.scoreType === 'cp' ? (top.cp ?? top.score ?? 0) : null;
                    const scoreStable = lastTopScore !== null && topScore !== null && Math.abs(topScore - lastTopScore) < 15;
                    if (top.move === lastTopMove && scoreStable) {
                      stableDepths += 1;
                    } else {
                      stableDepths = 1;
                    }
                    lastTopMove = top.move;
                    lastTopScore = topScore;

                    const minSmartDepth = architectMode
                      ? Math.min(effDepth, 19)
                      : (selectionOptions.brilliantHunt ? Math.min(effDepth, 18) : Math.min(effDepth, 16));
                    const minSmartMs = architectMode
                      ? 2400
                      : (selectionOptions.brilliantHunt ? 2000 : 1400);
                    const reqStable = selectionOptions.brilliantHunt ? 5 : 4;
                    const closeTopTwo = entries.length >= 2 &&
                      top.scoreType === 'cp' &&
                      entries[1].scoreType === 'cp' &&
                      Math.abs((top.cp ?? top.score ?? 0) - (entries[1].cp ?? entries[1].score ?? 0)) <= 25;

                    let flip = false;
                    if (parsed.depth >= minSmartDepth - 4) {
                      try {
                        const checkRes = selectBrilliantOrBest(fen, entries, { ...selectionOptions, isProgress: true, skipSetup });
                        const curKind = checkRes
                          ? `${checkRes.move}|${checkRes.isBrilliant ? 1 : 0}|${checkRes.isBrilliantSetup ? 1 : 0}`
                          : '';
                        if (lastStableKind !== null && curKind !== lastStableKind) flip = true;
                        lastStableKind = curKind;
                      } catch { /* ignore */ }
                    }
                    if (flip) stableDepths = 1;
                    if (
                      !flip &&
                      !(closeTopTwo && parsed.depth < effDepth - 1) &&
                      parsed.depth >= minSmartDepth &&
                      (Date.now() - searchStartMs) >= minSmartMs &&
                      stableDepths >= reqStable
                    ) {
                      earlyStopSent = true;
                      session.send('stop');
                    }
                  }
                }

                const now = Date.now();
                if (
                  onProgress &&
                  parsed.depth >= minProgressDepth &&
                  parsed.depth > lastEmittedDepth &&
                  (lastEmittedDepth === 0 || (now - lastEmitMs) >= 30 || parsed.depth >= effDepth - 1)
                ) {
                  lastEmittedDepth = parsed.depth;
                  lastEmitMs = now;
                  lastHeartbeatNodes = telemetry.nodes;
                  lastHeartbeatMove = telemetry.currmove;
                  try {
                    const partial = buildResult(getEntries(), true);
                    if (partial) {
                      if (pureMode) lastPureResult = partial;
                      onProgress({ ...partial, telemetry: { ...telemetry } });
                    }
                  } catch {
                    // Stream-Fehler dürfen die laufende UCI-Suche nicht stören
                  }
                } else if (
                  onProgress &&
                  pureMode &&
                  lastPureResult &&
                  lastEmittedDepth > 0 &&
                  (telemetry.nodes !== lastHeartbeatNodes || telemetry.currmove !== lastHeartbeatMove) &&
                  (now - lastEmitMs) >= 180
                ) {
                  lastEmitMs = now;
                  lastHeartbeatNodes = telemetry.nodes;
                  lastHeartbeatMove = telemetry.currmove;
                  try {
                    onProgress({ ...lastPureResult, telemetry: { ...telemetry } });
                  } catch { /* ignore */ }
                }
              }
            }
          );

          session.send(posCmd);
          session.send(goCmd);
          if (effSoftTimeMs) {
            armSoftTimer(effSoftTimeMs);
          }

          let bestLine = null;
          try {
            bestLine = await searchDone;
          } catch (err) {
            clearSoftTimer();
            clearPostStop();
            const isTimeout = /Zeitüberschreitung/i.test(err?.message || '');
            // Graceful Timeout: wenn bereits mindestens 1 Tiefe vorliegt, Hash & Session erhalten
            if (isTimeout && !aborted && byDepth.size > 0 && session.isAlive()) {
              try {
                bestLine = await session.waitFor((l) => l.startsWith('bestmove '), { timeoutMs: 1000 });
              } catch {
                bestLine = null;
              }
            } else {
              await session.close(200);
              if (this._session === session) this._session = null;
              if (aborted) throw createAbortError();
              throw err;
            }
          }
          clearSoftTimer();
          clearPostStop();

          if (aborted) {
            throw createAbortError();
          }

          const bestMove = bestLine ? bestLine.split(/\s+/)[1] : null;
          if (bestLine && (!bestMove || bestMove === '(none)')) {
            return null;
          }

          sorted = selectBestDepthCandidates(byDepth, bestMove, effMultiPV, legalMoves.length);
          if (sorted.length === 0 && bestMove && bestMove !== '(none)') {
            sorted = [{
              pvIdx: 1,
              depth: 0,
              move: bestMove.toLowerCase(),
              scoreType: 'cp',
              cp: 0,
              mateIn: null,
              score: 0,
              pv: [bestMove.toLowerCase()]
            }];
          }
        } else {
          // Fallback für Engines ohne MultiPV: iterative Suche mit `searchmoves`
          let remainingMoves = legalMoves.map(toUci);
          const found = [];

          for (let i = 0; i < effMultiPV && remainingMoves.length > 0; i++) {
            if (aborted) throw createAbortError();

            let lastInfo = null;
            const lastExactByMove = new Map();

            const searchDone = session.waitFor(
              (line) => line.startsWith('bestmove '),
              {
                timeoutMs: effectiveTimeoutMs,
                onTimeout: () => {
                  session.send('stop');
                },
                collect: (line) => {
                  if (aborted) return;
                  mergeTelemetry(line);
                  const parsed = parseInfoLine(line);
                  if (!parsed) return;
                  lastInfo = parsed;
                  lastExactByMove.set(parsed.move, parsed);
                }
              }
            );

            session.send(posCmd);
            session.send(`${goCmd} searchmoves ${remainingMoves.join(' ')}`);

            let bestLine;
            try {
              bestLine = await searchDone;
            } catch (err) {
              clearPostStop();
              await session.close(200);
              if (this._session === session) this._session = null;
              if (aborted) throw createAbortError();
              throw err;
            }
            clearPostStop();

            if (aborted) throw createAbortError();

            const move = (bestLine.split(/\s+/)[1] || '').toLowerCase();
            if (!move || move === '(none)' || !remainingMoves.includes(move)) break;

            const exactInfo = lastExactByMove.get(move);
            const entry = exactInfo
              ? { ...exactInfo, pvIdx: i + 1 }
              : {
                  pvIdx: i + 1,
                  depth: lastInfo ? lastInfo.depth : 0,
                  move,
                  scoreType: 'cp',
                  cp: 0,
                  mateIn: null,
                  score: 0,
                  pv: [move]
                };

            found.push(entry);
            remainingMoves = remainingMoves.filter((m) => m !== move);

            if (onProgress && found.length > 0) {
              try {
                const partial = buildResult([...found].sort(compareCandidates), true);
                if (partial) onProgress({ ...partial, telemetry: { ...telemetry } });
              } catch {
                // ignore
              }
            }

            if (
              found.length > 1 &&
              found[0].scoreType === 'cp' &&
              entry.scoreType === 'cp' &&
              (found[0].score - entry.score) > selectionOptions.brilliantToleranceCp
            ) {
              break;
            }
          }

          sorted = found.sort(compareCandidates);
        }

        const finalSelectionOpts = { ...selectionOptions, skipSetup };
        let finalResult = buildResult(sorted, false);

        // Stufe 2: Opfer-Radar (gezielte searchmoves-Probes außerhalb der Top-MultiPV)
        const hasBudgetForProbe = !effSoftTimeMs || (effSoftTimeMs >= 500 && (Date.now() - searchStartMs) < effSoftTimeMs * 0.85);
        const topAfterStage1 = sorted[0] || null;
        if (
          !aborted &&
          effSacrificeProbe &&
          hasBudgetForProbe &&
          finalResult &&
          !finalResult.isBrilliant &&
          topAfterStage1 &&
          !(topAfterStage1.scoreType === 'mate' && topAfterStage1.mateIn > 0) &&
          (topAfterStage1.scoreType !== 'cp' ||
            ((topAfterStage1.cp ?? topAfterStage1.score ?? 0) >= (selectionOptions.minEvalCp - 40) &&
             (topAfterStage1.cp ?? topAfterStage1.score ?? 0) <= (selectionOptions.maxBestEvalCp + 100)))
        ) {
          const existingMoves = new Set(sorted.map((c) => c.move));
          const probeMoves = findTacticalSacrificeMoves(fen, existingMoves, { maxCandidates: probeMaxMoves });
          if (probeMoves.length > 0) {
            searchStats.sacrificeProbed = probeMoves.length;
            const probeDepth = effDepth <= 12 ? effDepth : Math.max(12, effDepth - 2);
            const probeSoftMs = Math.max(450, Math.min(2200, Math.round((effSoftTimeMs || 5000) * 0.30)));
            const probed = await runMultiMoveProbe(probeMoves, probeDepth, Math.min(3, probeMoves.length), probeSoftMs);
            let added = false;
            const topCp1 = topAfterStage1.cp ?? topAfterStage1.score ?? 0;
            for (const pc of probed) {
              if (!pc || !pc.move || existingMoves.has(pc.move)) continue;
              const isMateWin = pc.scoreType === 'mate' && pc.mateIn > 0;
              const pcCp = pc.cp ?? pc.score ?? 0;
              const isCompetitiveCp =
                topAfterStage1.scoreType === 'cp' &&
                pc.scoreType === 'cp' &&
                (topCp1 - pcCp) <= (selectionOptions.brilliantToleranceCp + 25) &&
                pcCp >= (selectionOptions.minEvalCp - 35);
              if (isMateWin || isCompetitiveCp) {
                sorted.push({ ...pc, fromSacrificeProbe: true, pvIdx: sorted.length + 1 });
                existingMoves.add(pc.move);
                added = true;
              }
            }
            if (added && !aborted) {
              sorted.sort(compareCandidates);
              finalResult = applyEngineMode(selectBrilliantOrBest(fen, sorted, finalSelectionOpts));
            }
          }
        }

        // Stufe 3: 2-Zug-Lookahead für versteckte Aufbauzüge in Richtung echter Brilliants
        const hasBudgetForLookahead = !effSoftTimeMs || (effSoftTimeMs >= 500 && (Date.now() - searchStartMs) < effSoftTimeMs * 0.90);
        const topAfterStage2 = sorted[0] || null;
        if (
          !aborted &&
          effBrilliantLookahead &&
          hasBudgetForLookahead &&
          finalResult &&
          !finalResult.isBrilliant &&
          topAfterStage2 &&
          topAfterStage2.scoreType === 'cp' &&
          (topAfterStage2.cp ?? topAfterStage2.score ?? 0) >= -100 &&
          (topAfterStage2.cp ?? topAfterStage2.score ?? 0) <= selectionOptions.maxBestEvalCp
        ) {
          const topCp2 = topAfterStage2.cp ?? topAfterStage2.score ?? 0;
          const maxBranchLoss = architectMode
            ? architectMaxLossCp
            : Math.min(25, selectionOptions.brilliantToleranceCp);
          const alreadyHasNextMoveSac = new Set();
          for (const fc of finalResult.candidates || []) {
            const ps = fc.architect?.plannedSacrifice || fc.setup?.plannedSacrifice || null;
            if (ps && ps.inMoves === 1) alreadyHasNextMoveSac.add(fc.move);
          }

          const branchCandidates = sorted
            .filter((c) =>
              c.scoreType === 'cp' &&
              (topCp2 - (c.cp ?? c.score ?? 0)) <= maxBranchLoss &&
              Array.isArray(c.pv) &&
              c.pv.length >= 2 &&
              !alreadyHasNextMoveSac.has(c.move)
            )
            .slice(0, lookaheadWidth);

          let lookaheadUpdated = false;
          for (const cand of branchCandidates) {
            if (aborted) break;
            if (effSoftTimeMs && (Date.now() - searchStartMs) >= effSoftTimeMs * 1.15) break;

            let c2;
            let m1;
            let m2;
            try {
              c2 = new Chess(fen);
              const u1 = cand.pv[0];
              const u2 = cand.pv[1];
              m1 = c2.move({ from: u1.slice(0, 2), to: u1.slice(2, 4), ...(u1[4] ? { promotion: u1[4] } : {}) });
              m2 = m1 ? c2.move({ from: u2.slice(0, 2), to: u2.slice(2, 4), ...(u2[4] ? { promotion: u2[4] } : {}) }) : null;
            } catch {
              continue;
            }
            if (!m1 || !m2 || c2.isGameOver()) continue;

            const fenAfter2 = c2.fen();
            const subLegalCount = c2.moves().length;
            const subUciMoves = Array.isArray(uciMoves) ? [...uciMoves, cand.pv[0], cand.pv[1]] : null;
            const subPosCmd = buildPositionCommand(fenAfter2, baseFen, subUciMoves);
            const lookDepth = effDepth <= 10 ? Math.max(4, effDepth - 2) : Math.min(14, Math.max(10, effDepth - 6));
            const lookSoftMs = Math.max(250, Math.min(900, Math.round((effSoftTimeMs || 5000) * 0.14)));
            const subCands = await runPositionLookahead(subPosCmd, subLegalCount, lookDepth, Math.min(4, subLegalCount), lookSoftMs);
            searchStats.lookaheadBranches += 1;
            searchStats.lookaheadLines += subCands.length;
            if (subCands.length === 0 || aborted) continue;

            const subEval = selectBrilliantOrBest(fenAfter2, subCands, {
              ...selectionOptions,
              skipSetup: true,
              architectMode: false
            });
            if (!subEval) continue;

            if (subEval.isBrilliant) {
              const combinedUci = [cand.pv[0], cand.pv[1], ...(subEval.pv || [subEval.move])];
              const combinedSan = [m1.san, m2.san, ...(subEval.pvSan || [subEval.san])];
              cand.lookaheadSacrifice = {
                inMoves: 1,
                plyOffset: 2,
                move: subEval.move,
                san: subEval.san,
                motif: subEval.motif,
                reason: subEval.reason,
                netMaterialRisk: subEval.sacrifice?.netMaterialRisk || 2,
                lineUci: combinedUci,
                lineSan: combinedSan,
                verifiedByLookahead: true
              };
              if (combinedUci.length > cand.pv.length) {
                cand.pv = combinedUci;
              }
              lookaheadUpdated = true;
            } else if (Array.isArray(subEval.candidates) && subEval.candidates.length > 0) {
              const subBest = subEval.candidates[0];
              let bestSubPlan = null;
              let bestSubPv = null;
              for (const sc of subEval.candidates) {
                const subLoss = (subBest.scoreType === 'cp' && sc.scoreType === 'cp')
                  ? (subBest.cp - sc.cp)
                  : (sc === subBest ? 0 : 999);
                if (subLoss > 12) continue;
                const sp = findPlannedSacrificeInPv(fenAfter2, sc.pv, { maxMoves: architectMode ? 10 : 5 });
                if (sp && (!bestSubPlan || sp.inMoves < bestSubPlan.inMoves)) {
                  bestSubPlan = sp;
                  bestSubPv = sc.pv;
                }
              }
              if (bestSubPlan) {
                const combinedLineUci = [cand.pv[0], cand.pv[1], ...bestSubPlan.lineUci];
                const combinedLineSan = [m1.san, m2.san, ...bestSubPlan.lineSan];
                const fullPv = [cand.pv[0], cand.pv[1], ...(bestSubPv || bestSubPlan.lineUci)];
                cand.lookaheadSacrifice = {
                  ...bestSubPlan,
                  inMoves: 1 + bestSubPlan.inMoves,
                  plyOffset: 2 + bestSubPlan.plyOffset,
                  lineUci: combinedLineUci,
                  lineSan: combinedLineSan,
                  verifiedByLookahead: true
                };
                if (fullPv.length > cand.pv.length) {
                  cand.pv = fullPv;
                }
                lookaheadUpdated = true;
              }
            }
          }

          if (lookaheadUpdated && !aborted) {
            finalResult = applyEngineMode(selectBrilliantOrBest(fen, sorted, finalSelectionOpts));
          }
        }

        // Stufe 3b: Kurze Fallen-Dichte-Probe für Trickieless & Dirtyless (Only-Move-Druck & verlierende Antworten)
        if (
          (engineStyle === 'trickieless' || engineStyle === 'dirtyless') &&
          !pureMode &&
          !skipSetup &&
          !infinite &&
          !fastForcedMove &&
          !movetime &&
          !reqLimitEnabled &&
          this.supportsMultiPV &&
          !aborted &&
          effDepth >= 8 &&
          sorted.length >= 2 &&
          sorted[0].scoreType === 'cp'
        ) {
          const topCpTrap = sorted[0].cp ?? sorted[0].score ?? 0;
          const maxTrapLoss = engineStyle === 'dirtyless' ? 55 : 28;
          const trapCandidates = sorted
            .filter((c) => c.scoreType === 'cp' && (topCpTrap - (c.cp ?? c.score ?? 0)) <= maxTrapLoss)
            .slice(0, engineStyle === 'dirtyless' ? 4 : 3);
          if (trapCandidates.length >= 2) {
            let trapUpdated = false;
            const trapDepth = Math.min(10, Math.max(6, Math.floor(effDepth * 0.55)));
            const trapSoftMs = 180;
            for (const cand of trapCandidates) {
              if (aborted || signal?.aborted) break;
              try {
                const probeChess = new Chess(fen);
                const mv = probeChess.move({
                  from: cand.move.slice(0, 2),
                  to: cand.move.slice(2, 4),
                  ...(cand.move[4] ? { promotion: cand.move[4] } : {})
                });
                if (!mv || probeChess.isGameOver()) continue;
                const oppLegal = probeChess.moves().length;
                const oppFen = probeChess.fen();
                const oppUciMoves = Array.isArray(uciMoves) ? [...uciMoves, cand.move] : null;
                const oppPosCmd = buildPositionCommand(oppFen, baseFen, oppUciMoves);
                const oppCands = await runPositionLookahead(oppPosCmd, oppLegal, trapDepth, Math.min(4, oppLegal), trapSoftMs);
                if (oppCands.length >= 2 && !aborted) {
                  oppCands.sort(compareCandidates);
                  const bestOpp = oppCands[0].score;
                  const secondOpp = oppCands[1].score;
                  const onlyMoveGapCp = Math.max(0, bestOpp - secondOpp);
                  const losingReplies = oppCands.slice(1).filter((o) => (bestOpp - o.score) >= 120).length;
                  cand.trapProbe = { onlyMoveGapCp, losingReplies };
                  trapUpdated = true;
                }
              } catch {
                // Trap-Probe ist rein opportunistisch
              }
            }
            if (trapUpdated && !aborted) {
              finalResult = applyEngineMode(selectBrilliantOrBest(fen, sorted, finalSelectionOpts));
            }
          }
        }

        // Stufe 4: 2-Stufen Single-PV Deep-Check mit Depth-Guard und dynamischem Zeitbudget
        const needsPvExtend = architectMode && effDeepVerify && !skipSetupVerify && (finalResult?.pv?.length || 0) < 14;
        const needsMoveVerify = finalResult && (
          finalResult.isBrilliant ||
          (!skipSetupVerify && (finalResult.isBrilliantSetup || architectMode) && finalResult.move !== finalResult.bestMove)
        );
        const needsVerify = finalResult && (needsMoveVerify || needsPvExtend);
        if (effDeepVerify && this.supportsMultiPV && !aborted && needsVerify) {
          const onlyPvExtend = !needsMoveVerify && needsPvExtend;
          const verifyDepth = onlyPvExtend
            ? Math.min(26, Math.max((finalResult.depth || effDepth) + 2, 18))
            : finalResult.isBrilliant
              ? Math.min(30, Math.max((finalResult.depth || effDepth) + 3, effDepth + 3))
              : Math.min(28, Math.max((finalResult.depth || effDepth) + 2, effDepth + 2));
          const mainVerifyMs = onlyPvExtend
            ? 1000
            : Math.max(1400, Math.min(4500, verifyDepth * 120));
          const altVerifyMs = Math.max(1000, Math.min(3500, verifyDepth * 90));
          const patched = sorted.map((c) => ({ ...c }));
          let achievedVerifyDepth = 0;

          const applyIfDeepEnough = (moveUci, vRes) => {
            if (!vRes) return false;
            const idx = patched.findIndex((c) => c.move === moveUci);
            if (idx < 0) return false;
            const origDepth = patched[idx].depth || 0;
            const newDepth = vRes.depth || 0;
            // Depth-Guard: niemals ein tieferes Ergebnis durch ein flacheres überschreiben
            if (newDepth < origDepth) return false;
            patched[idx] = {
              ...vRes,
              pvIdx: patched[idx].pvIdx,
              fromSacrificeProbe: patched[idx].fromSacrificeProbe,
              lookaheadSacrifice: patched[idx].lookaheadSacrifice
            };
            if (newDepth > achievedVerifyDepth) achievedVerifyDepth = newDepth;
            return true;
          };

          const vMove = await runSingleMoveVerify(finalResult.move, verifyDepth, mainVerifyMs);
          applyIfDeepEnough(finalResult.move, vMove);

          if (!aborted && onlyPvExtend && architectMode) {
            const topCpV = sorted[0]?.cp ?? sorted[0]?.score ?? 0;
            const extraPvTarget = sorted.find((c) =>
              c.move !== finalResult.move &&
              c.scoreType === 'cp' &&
              sorted[0]?.scoreType === 'cp' &&
              (topCpV - (c.cp ?? c.score ?? 0)) <= architectMaxLossCp &&
              (c.pv?.length || 0) < 14
            );
            if (extraPvTarget) {
              const vExtra = await runSingleMoveVerify(extraPvTarget.move, verifyDepth, mainVerifyMs);
              applyIfDeepEnough(extraPvTarget.move, vExtra);
            }
          } else if (!aborted && !onlyPvExtend) {
            let altMoveToCheck = null;
            if (finalResult.move !== finalResult.bestMove) {
              altMoveToCheck = finalResult.bestMove;
            } else if (finalResult.isBrilliant && sorted.length > 1) {
              altMoveToCheck = sorted[1].move;
            }
            if (altMoveToCheck) {
              const vAlt = await runSingleMoveVerify(altMoveToCheck, verifyDepth, altVerifyMs);
              applyIfDeepEnough(altMoveToCheck, vAlt);
            }
          }

          if (!aborted && achievedVerifyDepth > 0) {
            const verifiedRes = applyEngineMode(selectBrilliantOrBest(fen, patched, finalSelectionOpts));
            if (verifiedRes) {
              finalResult = {
                ...verifiedRes,
                verified: true,
                verifiedDepth: achievedVerifyDepth
              };
            }
          }
        }

        if (finalResult) {
          searchStats.candidatesEvaluated = sorted.length;
          searchStats.pvMaxPlies = sorted.reduce((m, c) => Math.max(m, c.pv?.length || 0), 0);
          searchStats.totalMovesScanned =
            searchStats.candidatesEvaluated + searchStats.sacrificeProbed + searchStats.lookaheadLines;

          finalResult = {
            ...finalResult,
            nativeEloActive: strengthWasEnabled,
            telemetry: { ...telemetry },
            searchStats: { ...searchStats }
          };
          if (canUseCache && !aborted && finalResult.depth >= 1) {
            const toCache = { ...finalResult };
            delete toCache.fromCache;
            if (this._analysisCache.size >= this._analysisCacheMax) {
              const oldestKey = this._analysisCache.keys().next().value;
              if (oldestKey !== undefined) this._analysisCache.delete(oldestKey);
            }
            this._analysisCache.set(cacheKey, toCache);
          }
        }
        return finalResult;
      } finally {
        clearSoftTimer();
        clearPostStop();
        if (strengthWasEnabled && session.isAlive()) {
          try {
            await setStrengthLimit(false);
          } catch {
            // ignore cleanup errors
          }
        }
        if (signal) {
          signal.removeEventListener('abort', onSignalAbort);
        }
        if (this._activeSearch && this._activeSearch.gen === myGen) {
          this._activeSearch = null;
        }
      }
    });
  }

  prefetchPosition(fen, options = {}) {
    if (this._closed || this._activeSearch) return Promise.resolve(null);
    return this.analyze(fen, {
      depth: Math.max(1, Number(options.depth) || 18),
      multiPV: Math.max(1, Number(options.multiPV) || 6),
      brilliantHunt: typeof options.brilliantHunt === 'boolean' ? options.brilliantHunt : this.brilliantHunt,
      brilliantToleranceCp: Number.isFinite(options.brilliantToleranceCp) ? options.brilliantToleranceCp : this.brilliantToleranceCp,
      architectMode: Boolean(options.architectMode),
      architectMaxLossCp: Number.isFinite(options.architectMaxLossCp) ? options.architectMaxLossCp : 10,
      sacrificeProbe: options.sacrificeProbe !== false,
      brilliantLookahead: options.brilliantLookahead !== false,
      style: options.style || undefined,
      pureMode: Boolean(options.pureMode),
      deepVerify: Boolean(options.deepVerify),
      softTimeMs: Math.max(200, Number(options.softTimeMs) || 2500),
      preempt: true,
      isPrefetch: true,
      baseFen: options.baseFen || null,
      uciMoves: Array.isArray(options.uciMoves) ? options.uciMoves : null
    }).catch(() => null);
  }

  async analyze(fen, options = {}) {
    return this.analyzeStream(fen, options, null);
  }

  async analyzeThreat(fen, options = {}) {
    if (typeof fen !== 'string' || !fen.trim()) {
      throw new Error('Ungültige FEN: leerer String');
    }
    let chess;
    try {
      chess = new Chess(fen);
    } catch (err) {
      throw new Error(`Ungültige FEN: ${err.message}`);
    }
    if (chess.inCheck()) return null;

    const oppFen = makeOpponentTurnFen(fen);
    if (!oppFen) return null;
    try {
      const oppChess = new Chess(oppFen);
      if (oppChess.moves().length === 0) return null;
    } catch {
      return null;
    }

    const res = await this.analyze(oppFen, {
      depth: Math.min(Number(options.depth) || 10, 10),
      multiPV: 1,
      softTimeMs: options.softTimeMs || 500,
      timeoutMs: options.timeoutMs || Math.min(this.timeoutMs, 10000),
      preempt: Boolean(options.preempt),
      signal: options.signal || null
    });
    if (!res) return null;
    return {
      move: res.move,
      san: res.san,
      from: res.from,
      to: res.to,
      scoreWhite: res.scoreWhite,
      mateWhite: res.mateWhite,
      pv: res.pv,
      pvSan: res.pvSan
    };
  }

  async getBrilliantOrBestMove(fen, depthOrOptions = this.defaultDepth, multiPV = this.defaultMultiPV) {
    if (typeof depthOrOptions === 'object' && depthOrOptions !== null) {
      return this.analyze(fen, depthOrOptions);
    }
    return this.analyze(fen, { depth: depthOrOptions, multiPV });
  }

  async close() {
    this._closed = true;
    this._cancelActivePreemptible();
    const session = this._session;
    this._session = null;
    if (session) {
      await session.close(500);
    }
  }
}
