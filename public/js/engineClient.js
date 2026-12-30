import {
  el,
  formatSanDe,
  getCachedAnalysis,
  getSearchSettings,
  isHumanTurn,
  makeAnalysisCacheKey,
  setCachedAnalysis,
  showToast,
  state
} from './state.js';
import { getClockRemainingMs } from './clock.js';
import { resetLiveEval } from './liveEval.js';

let cbs = {
  renderAll: () => {},
  renderProgress: () => {},
  renderOverlay: () => {},
  updateStatusPill: () => {},
  renderEvalChart: () => {},
  renderMoveHistory: () => {},
  executeMoveObject: () => {}
};

export function setEngineCallbacks(callbacks) {
  cbs = { ...cbs, ...callbacks };
}

export function stopAnalysisStream() {
  state.streamId += 1;
  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }
  state.streaming = false;
}

export async function fetchThreat({ preemptStream = false } = {}) {
  if (!state.showThreat || state.chess.isGameOver() || state.mode === 'trainer' || state.editorActive) {
    state.threatMove = null;
    cbs.renderOverlay();
    return;
  }
  const shouldResume = preemptStream && state.streaming && !state.analysisPaused;
  if (shouldResume) {
    stopAnalysisStream();
  }
  const fen = state.chess.fen();
  try {
    const res = await fetch('/api/threat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fen, depth: 10 })
    });
    const data = await res.json();
    if (state.chess.fen() !== fen || !state.showThreat) return;
    state.threatMove = data.threat || null;
    cbs.renderOverlay();
  } catch {
    state.threatMove = null;
    cbs.renderOverlay();
  } finally {
    if (shouldResume && state.mode !== 'trainer' && !state.busy && !state.analysisPaused) {
      startAnalysisStream({ skipThreatPreFetch: true });
    }
  }
}

export function startAnalysisStream({ force = false, skipThreatPreFetch = false } = {}) {
  if (state.mode === 'trainer' || state.busy || state.reviewing || state.editorActive || state.retryMode || state.showMoves || state.chess.isGameOver()) return;
  if (state.mode === 'play' && (!state.showHintArrows || !isHumanTurn())) return;
  if (state.analysisPaused && !force) return;

  if (force) state.analysisPaused = false;

  const fen = state.chess.fen();
  const ply = state.viewPly;
  const s = getSearchSettings();
  const cacheKey = makeAnalysisCacheKey(fen, s);

  if (!force && !s.infinite) {
    const cached = getCachedAnalysis(cacheKey, s.depth);
    if (cached) {
      stopAnalysisStream();
      state.analysis = { ...cached, fromCache: true };
      const ev = {
        scoreType: cached.scoreType,
        scoreWhite: cached.scoreWhite,
        mateWhite: cached.mateWhite,
        wdlWhite: cached.wdlWhite || null
      };
      state.displayedEval = ev;
      state.evalHistory.set(ply, ev);
      cbs.renderAll();
      return;
    }
  }

  // Bei aktiver Drohung zuerst schnellen Drohungspfeil holen, damit er nicht hinter Tiefe 20+ hängt
  if (state.showThreat && !state.threatMove && !skipThreatPreFetch) {
    fetchThreat({ preemptStream: false }).then(() => {
      if (state.chess.fen() === fen && !state.analysisPaused && !state.busy) {
        startAnalysisStream({ force, skipThreatPreFetch: true });
      }
    });
    return;
  }

  stopAnalysisStream();
  const sid = ++state.streamId;
  const uciMoves = state.moves.slice(0, ply).map((m) => m.uci);
  const qs = new URLSearchParams({
    fen,
    baseFen: state.baseFen,
    depth: String(s.depth),
    multiPV: String(s.multiPV),
    brilliantToleranceCp: String(s.brilliantToleranceCp),
    brilliantHunt: String(s.brilliantHunt),
    deepVerify: String(s.deepVerify),
    infinite: String(Boolean(s.infinite)),
    architectMode: String(Boolean(s.architectMode)),
    sacrificeProbe: String(s.sacrificeProbe !== false),
    brilliantLookahead: String(s.brilliantLookahead !== false)
  });
  if (s.style && s.style !== 'human') qs.set('style', s.style);
  if (s.pureMode) qs.set('pureMode', 'true');
  if (s.customProfile) qs.set('customProfile', JSON.stringify(s.customProfile));
  if (s.weaknessProfile) qs.set('weaknessProfile', JSON.stringify(s.weaknessProfile));
  if (uciMoves.length > 0) qs.set('moves', uciMoves.join(','));

  state.streaming = true;
  cbs.updateStatusPill();

  const es = new EventSource(`/api/analyze-stream?${qs.toString()}`);
  state.eventSource = es;

  const applyResult = (payload, isFinal) => {
    if (sid !== state.streamId || state.chess.fen() !== fen) return;
    state.engineStatus = {
      ...state.engineStatus,
      ready: true,
      engineName: payload.engineName || state.engineStatus.engineName,
      supportsMultiPV: payload.supportsMultiPV,
      error: null
    };
    if (payload.result) {
      state.analysis = payload.result;
      setCachedAnalysis(cacheKey, payload.result);
      const ev = {
        scoreType: payload.result.scoreType,
        scoreWhite: payload.result.scoreWhite,
        mateWhite: payload.result.mateWhite,
        wdlWhite: payload.result.wdlWhite || null
      };
      state.displayedEval = ev;
      state.evalHistory.set(ply, ev);
    }
    if (isFinal) {
      es.close();
      if (state.eventSource === es) state.eventSource = null;
      state.streaming = false;
      cbs.renderAll();
    } else {
      cbs.renderProgress();
    }
  };

  es.addEventListener('progress', (e) => {
    try { applyResult(JSON.parse(e.data), false); } catch { /* ignore */ }
  });
  es.addEventListener('done', (e) => {
    try { applyResult(JSON.parse(e.data), true); } catch { /* ignore */ }
  });
  es.addEventListener('error', (e) => {
    if (sid !== state.streamId) return;
    es.close();
    if (state.eventSource === es) state.eventSource = null;
    state.streaming = false;
    if (e.data) {
      try {
        const d = JSON.parse(e.data);
        state.engineStatus = { ...state.engineStatus, ready: false, error: d.error || 'Analyse-Fehler' };
      } catch { /* ignore */ }
    }
    cbs.updateStatusPill();
  });
}

export async function requestEngineMove() {
  if (state.chess.isGameOver() || state.mode === 'trainer' || state.clock.flagged) {
    return;
  }
  stopAnalysisStream();
  const reqId = ++state.requestId;
  state.busy = true;
  cbs.renderAll();

  const fen = state.chess.fen();
  const uciMoves = state.moves.slice(0, state.viewPly).map((m) => m.uci);
  const settings = getSearchSettings();
  const payload = {
    fen,
    baseFen: state.baseFen,
    uciMoves,
    ...settings,
    infinite: false
  };
  if (state.clock.baseMs > 0 && state.mode === 'play') {
    const remMs = getClockRemainingMs(state.chess.turn());
    payload.softTimeMs = Math.max(500, Math.min(8000, Math.round(remMs / 25)));
  }

  try {
    const res = await fetch('/api/move', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (reqId !== state.requestId) return;
    if (!res.ok) {
      state.engineStatus = { ...state.engineStatus, ready: false, error: data.error || 'Engine-Fehler' };
      showToast(data.error || 'Engine-Fehler');
      return;
    }
    state.engineStatus = {
      ...state.engineStatus,
      ready: true,
      engineName: data.engineName || state.engineStatus.engineName,
      supportsMultiPV: data.supportsMultiPV,
      error: null
    };
    if (data.gameOver || !data.result) {
      showToast('Stellung beendet');
      return;
    }
    state.analysis = data.result;
    if (!data.result.isBook) {
      state.displayedEval = {
        scoreType: data.result.scoreType,
        scoreWhite: data.result.scoreWhite,
        mateWhite: data.result.mateWhite,
        wdlWhite: data.result.wdlWhite || null
      };
    }
    state.busy = false;
    cbs.executeMoveObject(
      { from: data.result.from, to: data.result.to, promotion: data.result.promotion || undefined },
      { fromEngine: true, brilliantFlag: data.result.isBrilliant }
    );
    if (data.result.isBrilliant) {
      showToast(`${formatSanDe(data.result.san)}!! — ${data.result.motif || 'Brillantes Opfer'}`);
    } else if (data.result.isBook) {
      showToast(data.result.reason);
    }
  } catch (err) {
    if (reqId !== state.requestId) return;
    showToast(`Verbindungsfehler: ${err.message}`);
  } finally {
    if (reqId === state.requestId) {
      state.busy = false;
      cbs.renderAll();
    }
  }
}

export async function runGameReview() {
  if (state.reviewing || state.moves.length === 0) return;
  resetLiveEval();
  stopAnalysisStream();
  state.showMoves = null;
  state.retryMode = null;
  state.analyzeSubtab = 'review';
  state.reviewing = true;
  state.reviewSummary = null;
  state.reviewByPly.clear();
  el.reviewProgressBar.style.width = '0%';
  el.reviewProgressText.textContent = `0 / ${state.moves.length}`;
  cbs.renderAll();

  const fens = [state.baseFen, ...state.moves.map((m) => m.fenAfter)];
  const moves = state.moves.map((m) => m.uci);
  const s = getSearchSettings();
  const reviewDepth = Math.max(14, Math.min(18, s.depth));
  const reviewMultiPV = 3;
  const ac = new AbortController();
  state.reviewAbort = ac;

  try {
    const res = await fetch('/api/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fens,
        moves,
        speed: state.reviewSpeed || 'standard',
        multiPV: reviewMultiPV
      }),
      signal: ac.signal
    });
    if (!res.ok) throw new Error('Game Review fehlgeschlagen');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const processReviewLine = (line) => {
      if (!line.trim()) return;
      const msg = JSON.parse(line);
      if (msg.type === 'progress') {
        const pct = Math.round(((msg.index + 1) / msg.total) * 100);
        el.reviewProgressBar.style.width = `${pct}%`;
        el.reviewProgressText.textContent = `${msg.index + 1} / ${msg.total}`;
        const mvRef = state.moves[msg.ply.ply - 1];
        if (mvRef && msg.ply.classification) {
          mvRef.classification = msg.ply.classification.type;
          mvRef.symbol = msg.ply.classification.symbol;
          if (msg.ply.classification.type === 'brilliant') mvRef.isBrilliant = true;
        }
        state.reviewByPly.set(msg.ply.ply, {
          ply: msg.ply.ply,
          color: msg.ply.color,
          move: msg.ply.move,
          san: msg.ply.san,
          fenBefore: msg.ply.fenBefore,
          fenAfter: msg.ply.fenAfter,
          scoreWhite: msg.ply.scoreWhite,
          mateWhite: msg.ply.mateWhite,
          wdlWhite: msg.ply.bestAnalysis?.wdlWhite || null,
          classification: msg.ply.classification,
          bestAnalysis: msg.ply.bestAnalysis
        });
        state.evalHistory.set(msg.ply.ply, {
          scoreType: msg.ply.mateWhite !== null ? 'mate' : 'cp',
          scoreWhite: msg.ply.scoreWhite,
          mateWhite: msg.ply.mateWhite,
          wdlWhite: msg.ply.bestAnalysis?.wdlWhite || null
        });
        cbs.renderEvalChart();
        cbs.renderMoveHistory();
      } else if (msg.type === 'done') {
        state.reviewSummary = msg.summary;
        cbs.onReviewComplete?.(msg.summary);
      } else if (msg.type === 'error') {
        showToast(msg.error);
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        processReviewLine(line);
      }
    }
    const tail = buffer.trim();
    if (tail) {
      processReviewLine(tail);
    }
    showToast('Partie-Auswertung abgeschlossen!');
  } catch (err) {
    if (err.name !== 'AbortError') showToast(`Review-Fehler: ${err.message}`);
  } finally {
    state.reviewing = false;
    state.reviewAbort = null;
    cbs.renderAll();
  }
}

export async function fetchStatus() {
  try {
    const res = await fetch('/api/status');
    const data = await res.json();
    state.engineStatus = data;
    if (Number.isFinite(data.threads)) el.settingThreads.value = String(data.threads);
    if (Number.isFinite(data.hash)) el.settingHash.value = String(data.hash);
    if (typeof data.syzygyPath === 'string' && el.settingSyzygy) {
      el.settingSyzygy.value = data.syzygyPath;
    }
    if (data.hardware && el.hwHint) {
      const caps = [];
      if (data.supportsWDL) caps.push('WDL');
      if (data.supportsLimitStrength) caps.push('UCI-Elo');
      if (data.supportsSyzygy) caps.push('Syzygy');
      const capStr = caps.length > 0 ? ` · ${caps.join('/')}` : '';
      const maxPart = data.maxHardware
        ? ` · Max: ${data.maxHardware.threads}T / ${data.maxHardware.hash} MB`
        : '';
      el.hwHint.textContent = `Auto-Hardware: ${data.hardware.cpuCount} CPU-Kerne · ${data.hardware.totalMemMb} MB RAM → Empfohlen ${data.hardware.threads} Threads, ${data.hardware.hash} MB Hash${maxPart}${capStr}`;
    }
    if (Array.isArray(data.availableEngines)) {
      state.availableEngines = data.availableEngines;
      cbs.onEnginesLoaded?.();
    }
    state.installedEngineModels = Array.isArray(data.installedEngineModels) ? data.installedEngineModels : [];
    if (Array.isArray(data.availableEngines) && el.selectEngine) {
      if (data.availableEngines.length > 1) {
        el.selectEngine.innerHTML = '';
        for (const eng of data.availableEngines) {
          const opt = document.createElement('option');
          opt.value = eng.path;
          opt.textContent = eng.name;
          if (eng.path === data.enginePath) opt.selected = true;
          el.selectEngine.appendChild(opt);
        }
        el.selectEngine.hidden = false;
      } else {
        el.selectEngine.hidden = true;
      }
    }
  } catch (err) {
    state.engineStatus = { ready: false, engineName: null, error: err.message };
  }
  cbs.updateStatusPill();
  cbs.renderAll();
}

const _bookCache = new Map();
export async function fetchBookMoves() {
  if (state.mode === 'trainer' || state.editorActive || state.chess.isGameOver()) {
    state.bookMoves = [];
    cbs.renderBookExplorer?.();
    return [];
  }
  const fen = state.chess.fen();
  const style = state.style || 'brilliant';
  const weaknessProfile = style === 'nemesis' && state.weaknessProfile ? state.weaknessProfile : null;
  const wpKey = weaknessProfile ? `|${(weaknessProfile.weakOpenings || []).join(',')}` : '';
  const cacheKey = `${fen}|${style}${wpKey}`;
  if (_bookCache.has(cacheKey)) {
    state.bookMoves = _bookCache.get(cacheKey);
    cbs.renderBookExplorer?.();
    return state.bookMoves;
  }
  try {
    const qs = new URLSearchParams({ fen, style });
    if (weaknessProfile) qs.set('weaknessProfile', JSON.stringify(weaknessProfile));
    const res = await fetch(`/api/book?${qs.toString()}`);
    if (!res.ok) throw new Error('Book fetch failed');
    const data = await res.json();
    const moves = Array.isArray(data.moves) ? data.moves : [];
    _bookCache.set(cacheKey, moves);
    while (_bookCache.size > 100) {
      const oldest = _bookCache.keys().next().value;
      _bookCache.delete(oldest);
    }
    if (state.chess.fen() === fen) {
      state.bookMoves = moves;
      cbs.renderBookExplorer?.();
    }
    return moves;
  } catch {
    if (state.chess.fen() === fen) {
      state.bookMoves = [];
      cbs.renderBookExplorer?.();
    }
    return [];
  }
}
