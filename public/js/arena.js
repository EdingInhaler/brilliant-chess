import { PLAY_MODE_META, el, showToast, state } from './state.js';
import { pickArenaStartPosition } from './arenaPresets.js';
import { recordArenaGameResult, saveGameToArchive } from './archive.js';

let cbs = {
  executeMoveObject: () => false,
  renderAll: () => {},
  startReview: () => {},
  stopStream: () => {},
  startNewGame: () => {},
  openLeaderboard: () => {}
};

function clearArenaTimer() {
  if (state.arena.timerId) {
    clearTimeout(state.arena.timerId);
    state.arena.timerId = null;
  }
}

export function resolveModelMeta(id) {
  if (typeof id === 'string' && id.startsWith('custom:')) {
    const cid = id.slice(7);
    const prof = (state.customModels || []).find((m) => m.id === cid);
    if (prof) {
      return {
        id,
        isCustom: true,
        profile: prof,
        label: prof.name || 'Eigenes Modell',
        limitLabel: `≤ ${prof.maxLossCp ?? 35} cp`,
        accent: prof.accent || '#ec407a',
        description: `Benutzerdefiniertes Modell (Opfer ${prof.weights?.sacrifice ?? 0}, Schach ${prof.weights?.check ?? 0}, König ${prof.weights?.kingWalk ?? 0}).`
      };
    }
  }
  return PLAY_MODE_META[id] || { id, label: id, limitLabel: '', description: '' };
}

export function populateArenaModelSelects() {
  const builtInKeys = Object.keys(PLAY_MODE_META);
  const customList = Array.isArray(state.customModels) ? state.customModels : [];
  for (const sel of [el.arenaWhiteModel, el.arenaBlackModel]) {
    if (!sel) continue;
    sel.innerHTML = '';
    for (const k of builtInKeys) {
      const m = PLAY_MODE_META[k];
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.label} (${m.limitLabel})`;
      sel.appendChild(opt);
    }
    if (customList.length > 0) {
      const og = document.createElement('optgroup');
      og.label = 'Eigene Modelle';
      for (const cm of customList) {
        const opt = document.createElement('option');
        opt.value = `custom:${cm.id}`;
        opt.textContent = `🛠 ${cm.name} (≤ ${cm.maxLossCp ?? 35} cp)`;
        og.appendChild(opt);
      }
      sel.appendChild(og);
    }
  }
  if (el.arenaWhiteModel) el.arenaWhiteModel.value = state.arena.whiteModel;
  if (el.arenaBlackModel) el.arenaBlackModel.value = state.arena.blackModel;
}

export function populateArenaEngineSelects() {
  if (!el.arenaEnginesRow || !el.arenaWhiteEngine || !el.arenaBlackEngine) return;
  const list = Array.isArray(state.availableEngines) ? state.availableEngines : [];
  if (list.length < 2) {
    el.arenaEnginesRow.hidden = true;
    return;
  }
  el.arenaEnginesRow.hidden = false;
  for (const sel of [el.arenaWhiteEngine, el.arenaBlackEngine]) {
    const prev = sel.value;
    sel.innerHTML = '';
    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = 'Standard-Engine';
    sel.appendChild(defOpt);
    for (const eng of list) {
      const opt = document.createElement('option');
      opt.value = eng.path;
      opt.textContent = eng.name;
      sel.appendChild(opt);
    }
    sel.value = prev;
  }
  el.arenaWhiteEngine.value = state.arena.whiteEngine || '';
  el.arenaBlackEngine.value = state.arena.blackEngine || '';
}

export function stopArena({ keepPaused = false } = {}) {
  state.arena.runToken += 1;
  clearArenaTimer();
  if (state.arena.abortController) {
    try { state.arena.abortController.abort(); } catch { /* ignore */ }
    state.arena.abortController = null;
  }
  state.arena.running = false;
  if (!keepPaused) {
    state.arena.paused = false;
    state.arena.tournamentQueue = null;
  }
  renderArenaPanel();
}

export function renderArenaPanel() {
  if (!el.arenaControls) return;
  const a = state.arena;
  if (el.arenaWhiteModel && el.arenaWhiteModel.value !== a.whiteModel) {
    el.arenaWhiteModel.value = a.whiteModel;
  }
  if (el.arenaBlackModel && el.arenaBlackModel.value !== a.blackModel) {
    el.arenaBlackModel.value = a.blackModel;
  }
  const wMeta = resolveModelMeta(a.whiteModel);
  const bMeta = resolveModelMeta(a.blackModel);
  if (el.arenaWhiteModel && wMeta) el.arenaWhiteModel.title = `${wMeta.label} (${wMeta.limitLabel}): ${wMeta.description}`;
  if (el.arenaBlackModel && bMeta) el.arenaBlackModel.title = `${bMeta.label} (${bMeta.limitLabel}): ${bMeta.description}`;
  if (el.arenaWhiteDesc) el.arenaWhiteDesc.textContent = wMeta ? `${wMeta.label}: ${wMeta.description}` : '';
  if (el.arenaBlackDesc) el.arenaBlackDesc.textContent = bMeta ? `${bMeta.label}: ${bMeta.description}` : '';
  if (el.arenaDepth && el.arenaDepth.value !== String(a.depth)) el.arenaDepth.value = String(a.depth);
  if (el.arenaDelay && el.arenaDelay.value !== String(a.delayMs)) el.arenaDelay.value = String(a.delayMs);
  if (el.arenaStartPack && el.arenaStartPack.value !== a.startPack) el.arenaStartPack.value = a.startPack;
  if (el.arenaSeriesTotal && el.arenaSeriesTotal.value !== String(a.seriesTotal)) el.arenaSeriesTotal.value = String(a.seriesTotal);
  if (el.arenaUseBook) el.arenaUseBook.checked = Boolean(a.useBook);
  if (el.arenaAntiDraw) el.arenaAntiDraw.checked = Boolean(a.antiDraw);

  if (el.arenaScoreboard) {
    const aMeta = resolveModelMeta(a.baseWhiteModel || a.whiteModel);
    const bMeta2 = resolveModelMeta(a.baseBlackModel || a.blackModel);
    const sc = a.seriesScore || { aWins: 0, bWins: 0, draws: 0 };
    if (a.tournamentQueue) {
      el.arenaScoreboard.textContent = `🏆 Turnier läuft · noch ${a.tournamentQueue.length + (a.running ? 1 : 0)} Partien`;
    } else if (a.seriesPlayed > 0 || a.seriesTotal > 1) {
      el.arenaScoreboard.textContent = `${aMeta.label} ${sc.aWins} : ${sc.bWins} ${bMeta2.label} (${sc.draws} Remis · ${a.seriesPlayed}/${a.seriesTotal})`;
    } else {
      el.arenaScoreboard.textContent = a.currentStartName ? `Start: ${a.currentStartName}` : '';
    }
  }

  if (el.btnArenaStart) {
    el.btnArenaStart.disabled = a.running;
    el.btnArenaStart.textContent = a.paused ? '▶ Fortsetzen' : '▶ Match starten';
  }
  if (el.btnArenaTournament) el.btnArenaTournament.disabled = a.running;
  if (el.btnArenaPause) {
    el.btnArenaPause.disabled = !a.running;
    el.btnArenaPause.textContent = a.paused ? '▶ Weiter' : '⏸ Pause';
  }
  if (el.btnArenaStop) el.btnArenaStop.disabled = !a.running && !a.paused;
  if (el.btnArenaReview) {
    el.btnArenaReview.hidden = !(state.moves.length > 0 && !a.running);
  }

  if (el.arenaStatus) {
    const moveNum = Math.floor(state.moves.length / 2) + 1;
    if (state.chess.isGameOver()) {
      el.arenaStatus.textContent = `Beendet nach ${state.moves.length} HZ · ${wMeta.label} vs. ${bMeta.label}`;
    } else if (a.running) {
      const turnSide = state.chess.turn() === 'w' ? `Weiß (${wMeta.label})` : `Schwarz (${bMeta.label})`;
      const st = a.currentStartName ? ` · ${a.currentStartName}` : '';
      el.arenaStatus.textContent = `Läuft · Zug ${moveNum} · ${turnSide} denkt…${st}`;
    } else if (a.paused) {
      el.arenaStatus.textContent = `Pausiert · Zug ${moveNum} · ${wMeta.label} vs. ${bMeta.label}`;
    } else {
      el.arenaStatus.textContent = `Bereit: ${wMeta.label} (W) vs. ${bMeta.label} (S)`;
    }
  }
}

function getCurrentGameResult() {
  if (state.chess.isCheckmate()) {
    return {
      result: state.chess.turn() === 'w' ? '0-1' : '1-0',
      reason: 'Schachmatt'
    };
  }
  if (state.chess.isStalemate()) return { result: '1/2-1/2', reason: 'Patt' };
  if (state.chess.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'Zugwiederholung' };
  if (state.chess.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'Materialmangel' };
  return { result: '1/2-1/2', reason: 'Remis' };
}

async function handleArenaGameEnded(token) {
  const a = state.arena;
  const { result, reason } = getCurrentGameResult();
  const wMeta = resolveModelMeta(a.whiteModel);
  const bMeta = resolveModelMeta(a.blackModel);
  const brilliants = state.moves.filter((m) => m.isBrilliant).length;

  recordArenaGameResult({
    whiteModel: a.whiteModel,
    blackModel: a.blackModel,
    whiteLabel: wMeta.label,
    blackLabel: bMeta.label,
    result
  });
  saveGameToArchive({
    id: `arena-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    source: 'arena',
    whiteLabel: wMeta.label,
    blackLabel: bMeta.label,
    whiteModel: a.whiteModel,
    blackModel: a.blackModel,
    result,
    reason,
    plyCount: state.moves.length,
    brilliants,
    baseFen: state.baseFen,
    moves: [...state.moves]
  });

  if (result === '1/2-1/2') a.seriesScore.draws += 1;
  else {
    const winnerModel = result === '1-0' ? a.whiteModel : a.blackModel;
    if (winnerModel === a.baseWhiteModel) a.seriesScore.aWins += 1;
    else a.seriesScore.bWins += 1;
  }
  a.seriesPlayed += 1;

  // Turnier-Warteschlange
  if (Array.isArray(a.tournamentQueue) && a.tournamentQueue.length > 0 && token === a.runToken && a.running) {
    const nextPair = a.tournamentQueue.shift();
    a.whiteModel = nextPair.w;
    a.blackModel = nextPair.b;
    const start = pickArenaStartPosition(a.startPack === 'current' ? 'gambits' : a.startPack, a.seriesPlayed);
    a.currentStartName = start.name;
    showToast(`${wMeta.label} vs. ${bMeta.label}: ${result} (${reason}) — Nächstes Turniermatch!`);
    await cbs.startNewGame(start.fen, { preserveArena: true });
    renderArenaPanel();
    clearArenaTimer();
    a.timerId = setTimeout(() => stepArenaMove(token), 900);
    return;
  }

  // Mehrpartien-Serie mit automatischem Farbtausch
  if (!a.tournamentQueue && a.seriesPlayed < a.seriesTotal && token === a.runToken && a.running) {
    const tmp = a.whiteModel;
    a.whiteModel = a.blackModel;
    a.blackModel = tmp;
    const nextPack = a.startPack === 'current' ? 'gambits' : a.startPack;
    const start = pickArenaStartPosition(nextPack, Math.floor(a.seriesPlayed / 2));
    a.currentStartName = start.name;
    showToast(`${wMeta.label} vs. ${bMeta.label}: ${result} (${reason}) — Farbtausch!`);
    await cbs.startNewGame(start.fen, { preserveArena: true });
    renderArenaPanel();
    clearArenaTimer();
    a.timerId = setTimeout(() => stepArenaMove(token), 900);
    return;
  }

  stopArena();
  showToast(`Arena beendet: ${wMeta.label} vs. ${bMeta.label} → ${result} (${reason})`);
  cbs.renderAll();
}

async function stepArenaMove(token) {
  const a = state.arena;
  if (!a.running || a.paused || token !== a.runToken || state.mode !== 'arena') return;
  if (state.chess.isGameOver()) {
    await handleArenaGameEnded(token);
    return;
  }

  const turn = state.chess.turn();
  const activeModel = turn === 'w' ? a.whiteModel : a.blackModel;
  const activeMeta = resolveModelMeta(activeModel);
  const apiStyle = activeMeta.isCustom ? 'custom' : activeModel;
  const activeEnginePath = turn === 'w' ? (a.whiteEngine || '') : (a.blackEngine || '');
  const fen = state.chess.fen();
  const uciMoves = state.moves.slice(0, state.viewPly).map((m) => m.uci);
  const ac = new AbortController();
  a.abortController = ac;
  renderArenaPanel();

  try {
    const res = await fetch('/api/move', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fen,
        baseFen: state.baseFen,
        uciMoves,
        depth: a.depth,
        multiPV: apiStyle === 'pure' ? 1 : (apiStyle === 'loseless' ? 20 : 8),
        style: apiStyle,
        pureMode: apiStyle === 'pure',
        ...(activeMeta.isCustom ? { customProfile: activeMeta.profile } : {}),
        ...(activeEnginePath ? { enginePath: activeEnginePath } : {}),
        avoidRepetition: Boolean(a.antiDraw),
        useOpeningBook: Boolean(a.useBook) && !['pure', 'loseless', 'kingless', 'randomless', 'custom'].includes(apiStyle),
        elo: state.elo
      }),
      signal: ac.signal
    });
    const data = await res.json();
    if (token !== a.runToken || !a.running || a.paused || state.mode !== 'arena') return;
    a.abortController = null;
    if (!res.ok || !data.result) {
      stopArena();
      showToast(data.error || 'Arena-Fehler');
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
    cbs.executeMoveObject(
      { from: data.result.from, to: data.result.to, promotion: data.result.promotion || undefined },
      { fromEngine: true, brilliantFlag: Boolean(data.result.isBrilliant) }
    );
    if (state.chess.isGameOver()) {
      await handleArenaGameEnded(token);
      return;
    }
    renderArenaPanel();
    clearArenaTimer();
    a.timerId = setTimeout(() => stepArenaMove(token), Math.max(100, a.delayMs || 500));
  } catch (err) {
    if (err?.name === 'AbortError' || token !== a.runToken) return;
    stopArena();
    showToast(`Arena abgebrochen: ${err.message}`);
  }
}

export function initArena(callbacks) {
  cbs = { ...cbs, ...callbacks };
  if (!el.arenaControls) return;
  populateArenaModelSelects();
  populateArenaEngineSelects();

  el.arenaWhiteModel?.addEventListener('change', () => {
    state.arena.whiteModel = el.arenaWhiteModel.value;
    state.arena.baseWhiteModel = el.arenaWhiteModel.value;
    renderArenaPanel();
  });
  el.arenaBlackModel?.addEventListener('change', () => {
    state.arena.blackModel = el.arenaBlackModel.value;
    state.arena.baseBlackModel = el.arenaBlackModel.value;
    renderArenaPanel();
  });
  el.btnArenaSwap?.addEventListener('click', () => {
    const tmp = state.arena.whiteModel;
    state.arena.whiteModel = state.arena.blackModel;
    state.arena.blackModel = tmp;
    state.arena.baseWhiteModel = state.arena.whiteModel;
    state.arena.baseBlackModel = state.arena.blackModel;
    renderArenaPanel();
  });
  el.arenaStartPack?.addEventListener('change', () => {
    state.arena.startPack = el.arenaStartPack.value || 'gambits';
  });
  el.arenaSeriesTotal?.addEventListener('change', () => {
    state.arena.seriesTotal = Math.max(1, Math.min(20, parseInt(el.arenaSeriesTotal.value, 10) || 4));
    renderArenaPanel();
  });
  el.arenaDepth?.addEventListener('change', () => {
    state.arena.depth = Math.max(6, Math.min(24, parseInt(el.arenaDepth.value, 10) || 12));
  });
  el.arenaDelay?.addEventListener('change', () => {
    state.arena.delayMs = Math.max(100, Math.min(3000, parseInt(el.arenaDelay.value, 10) || 500));
  });
  el.arenaUseBook?.addEventListener('change', () => {
    state.arena.useBook = Boolean(el.arenaUseBook.checked);
  });
  el.arenaAntiDraw?.addEventListener('change', () => {
    state.arena.antiDraw = Boolean(el.arenaAntiDraw.checked);
  });
  el.arenaWhiteEngine?.addEventListener('change', () => {
    state.arena.whiteEngine = el.arenaWhiteEngine.value || '';
  });
  el.arenaBlackEngine?.addEventListener('change', () => {
    state.arena.blackEngine = el.arenaBlackEngine.value || '';
  });

  el.btnArenaStart?.addEventListener('click', async () => {
    cbs.stopStream();
    const a = state.arena;
    if (!a.paused) {
      a.baseWhiteModel = a.whiteModel;
      a.baseBlackModel = a.blackModel;
      a.seriesPlayed = 0;
      a.seriesScore = { aWins: 0, bWins: 0, draws: 0 };
      a.tournamentQueue = null;
      if (a.startPack && a.startPack !== 'current') {
        const start = pickArenaStartPosition(a.startPack, 0);
        a.currentStartName = start.name;
        await cbs.startNewGame(start.fen, { preserveArena: true });
      } else if (state.chess.isGameOver()) {
        showToast('Stellung beendet — bitte Startpaket wählen oder Neues Spiel starten');
        return;
      } else {
        a.currentStartName = 'Aktuelle Stellung';
      }
    }
    a.running = true;
    a.paused = false;
    const token = ++a.runToken;
    renderArenaPanel();
    stepArenaMove(token);
  });

  el.btnArenaTournament?.addEventListener('click', async () => {
    cbs.stopStream();
    const a = state.arena;
    const roster = [...new Set([a.whiteModel, a.blackModel, 'trickieless', 'gambitless', 'checkless', 'pure'])].slice(0, 4);
    const pairings = [];
    for (let i = 0; i < roster.length; i++) {
      for (let j = i + 1; j < roster.length; j++) {
        pairings.push({ w: roster[i], b: roster[j] });
      }
    }
    a.tournamentQueue = pairings.slice(1);
    a.whiteModel = pairings[0].w;
    a.blackModel = pairings[0].b;
    a.baseWhiteModel = pairings[0].w;
    a.baseBlackModel = pairings[0].b;
    a.seriesPlayed = 0;
    a.seriesTotal = pairings.length;
    a.seriesScore = { aWins: 0, bWins: 0, draws: 0 };
    const startPack = a.startPack === 'current' ? 'gambits' : a.startPack;
    const start = pickArenaStartPosition(startPack, 0);
    a.currentStartName = start.name;
    await cbs.startNewGame(start.fen, { preserveArena: true });
    a.running = true;
    a.paused = false;
    const token = ++a.runToken;
    showToast(`🏆 Mini-Turnier gestartet (${pairings.length} Partien)!`);
    renderArenaPanel();
    stepArenaMove(token);
  });

  el.btnArenaPause?.addEventListener('click', () => {
    if (!state.arena.running) return;
    state.arena.paused = true;
    stopArena({ keepPaused: true });
  });

  el.btnArenaStop?.addEventListener('click', () => {
    stopArena({ keepPaused: false });
  });

  el.btnArenaReview?.addEventListener('click', () => {
    stopArena();
    cbs.startReview();
  });

  el.btnArenaLeaderboard?.addEventListener('click', () => {
    cbs.openLeaderboard?.();
  });

  renderArenaPanel();
}
