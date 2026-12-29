import { PLAY_MODE_META, el, showToast, state } from './state.js';

let cbs = {
  executeMoveObject: () => false,
  renderAll: () => {},
  startReview: () => {},
  stopStream: () => {}
};

function clearArenaTimer() {
  if (state.arena.timerId) {
    clearTimeout(state.arena.timerId);
    state.arena.timerId = null;
  }
}

export function stopArena({ keepPaused = false } = {}) {
  state.arena.runToken += 1;
  clearArenaTimer();
  if (state.arena.abortController) {
    try { state.arena.abortController.abort(); } catch { /* ignore */ }
    state.arena.abortController = null;
  }
  state.arena.running = false;
  if (!keepPaused) state.arena.paused = false;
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
  const wMeta = PLAY_MODE_META[a.whiteModel];
  const bMeta = PLAY_MODE_META[a.blackModel];
  if (el.arenaWhiteModel && wMeta) el.arenaWhiteModel.title = `${wMeta.label} (${wMeta.limitLabel}): ${wMeta.description}`;
  if (el.arenaBlackModel && bMeta) el.arenaBlackModel.title = `${bMeta.label} (${bMeta.limitLabel}): ${bMeta.description}`;
  if (el.arenaWhiteDesc) {
    el.arenaWhiteDesc.textContent = wMeta ? `${wMeta.label}: ${wMeta.description}` : '';
  }
  if (el.arenaBlackDesc) {
    el.arenaBlackDesc.textContent = bMeta ? `${bMeta.label}: ${bMeta.description}` : '';
  }
  if (el.arenaDepth && el.arenaDepth.value !== String(a.depth)) {
    el.arenaDepth.value = String(a.depth);
  }
  if (el.arenaDelay && el.arenaDelay.value !== String(a.delayMs)) {
    el.arenaDelay.value = String(a.delayMs);
  }
  if (el.arenaUseBook) el.arenaUseBook.checked = Boolean(a.useBook);

  if (el.btnArenaStart) {
    el.btnArenaStart.disabled = a.running;
    el.btnArenaStart.textContent = a.paused ? '▶ Fortsetzen' : '▶ Match starten';
  }
  if (el.btnArenaPause) {
    el.btnArenaPause.disabled = !a.running;
    el.btnArenaPause.textContent = a.paused ? '▶ Weiter' : '⏸ Pause';
  }
  if (el.btnArenaStop) {
    el.btnArenaStop.disabled = !a.running && !a.paused;
  }
  if (el.btnArenaReview) {
    const canReview = state.moves.length > 0 && !a.running;
    el.btnArenaReview.hidden = !canReview;
  }

  if (el.arenaStatus) {
    const wLbl = PLAY_MODE_META[a.whiteModel]?.label || a.whiteModel;
    const bLbl = PLAY_MODE_META[a.blackModel]?.label || a.blackModel;
    const moveNum = Math.floor(state.moves.length / 2) + 1;
    if (state.chess.isGameOver()) {
      el.arenaStatus.textContent = `Beendet nach ${state.moves.length} Halbzügen · ${wLbl} vs. ${bLbl}`;
    } else if (a.running) {
      const turnSide = state.chess.turn() === 'w' ? `Weiß (${wLbl})` : `Schwarz (${bLbl})`;
      el.arenaStatus.textContent = `Läuft · Zug ${moveNum} · ${turnSide} denkt…`;
    } else if (a.paused) {
      el.arenaStatus.textContent = `Pausiert · Zug ${moveNum} · ${wLbl} vs. ${bLbl}`;
    } else {
      el.arenaStatus.textContent = `Bereit: ${wLbl} (Weiß) vs. ${bLbl} (Schwarz)`;
    }
  }
}

async function stepArenaMove(token) {
  const a = state.arena;
  if (!a.running || a.paused || token !== a.runToken || state.mode !== 'arena') return;
  if (state.chess.isGameOver()) {
    stopArena();
    showToast('Arena-Partie beendet!');
    cbs.renderAll();
    return;
  }

  const turn = state.chess.turn();
  const activeModel = turn === 'w' ? a.whiteModel : a.blackModel;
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
        multiPV: activeModel === 'pure' ? 1 : (activeModel === 'loseless' ? 20 : 8),
        style: activeModel,
        pureMode: activeModel === 'pure',
        useOpeningBook: Boolean(a.useBook) && !['pure', 'loseless', 'kingless', 'randomless'].includes(activeModel),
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
      stopArena();
      showToast('Arena-Partie beendet!');
      cbs.renderAll();
      return;
    }
    renderArenaPanel();
    clearArenaTimer();
    a.timerId = setTimeout(() => stepArenaMove(token), Math.max(100, a.delayMs || 600));
  } catch (err) {
    if (err?.name === 'AbortError' || token !== a.runToken) return;
    stopArena();
    showToast(`Arena abgebrochen: ${err.message}`);
  }
}

function populateModelSelects() {
  const keys = Object.keys(PLAY_MODE_META);
  for (const sel of [el.arenaWhiteModel, el.arenaBlackModel]) {
    if (!sel) continue;
    sel.innerHTML = '';
    for (const k of keys) {
      const m = PLAY_MODE_META[k];
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.label} (${m.limitLabel})`;
      sel.appendChild(opt);
    }
  }
  if (el.arenaWhiteModel) el.arenaWhiteModel.value = state.arena.whiteModel;
  if (el.arenaBlackModel) el.arenaBlackModel.value = state.arena.blackModel;
}

export function initArena(callbacks) {
  cbs = { ...cbs, ...callbacks };
  if (!el.arenaControls) return;
  populateModelSelects();

  el.arenaWhiteModel?.addEventListener('change', () => {
    state.arena.whiteModel = el.arenaWhiteModel.value;
    renderArenaPanel();
  });
  el.arenaBlackModel?.addEventListener('change', () => {
    state.arena.blackModel = el.arenaBlackModel.value;
    renderArenaPanel();
  });
  el.btnArenaSwap?.addEventListener('click', () => {
    const tmp = state.arena.whiteModel;
    state.arena.whiteModel = state.arena.blackModel;
    state.arena.blackModel = tmp;
    renderArenaPanel();
  });
  el.arenaDepth?.addEventListener('change', () => {
    state.arena.depth = Math.max(6, Math.min(24, parseInt(el.arenaDepth.value, 10) || 14));
  });
  el.arenaDelay?.addEventListener('change', () => {
    state.arena.delayMs = Math.max(100, Math.min(3000, parseInt(el.arenaDelay.value, 10) || 600));
  });
  el.arenaUseBook?.addEventListener('change', () => {
    state.arena.useBook = Boolean(el.arenaUseBook.checked);
  });

  el.btnArenaStart?.addEventListener('click', () => {
    cbs.stopStream();
    if (state.chess.isGameOver()) {
      showToast('Stellung beendet — bitte zuerst „Neues Spiel“ starten');
      return;
    }
    state.arena.running = true;
    state.arena.paused = false;
    const token = ++state.arena.runToken;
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

  renderArenaPanel();
}
