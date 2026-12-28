import { Chess } from '/vendor/chess.js';
import { pieceDataUri, pieceNameDe } from '/pieces.js';
import { playSound, setMuted, unlockAudio } from '/sounds.js';
import {
  SAVED_BRILLIANTS_KEY,
  SETTINGS_REV,
  START_FEN,
  STORAGE_KEY,
  TRAINER_STREAK_KEY,
  clearAnalysisCache,
  el,
  formatSanDe,
  getCurrentPuzzle,
  isHumanTurn,
  loadJsonStorage,
  persistGameState,
  restoreGameState,
  saveJsonStorage,
  showToast,
  state
} from './js/state.js';
import {
  onMoveCompleted,
  renderClocks,
  resetClock,
  setClockCallbacks,
  setTimeControl,
  stopClock
} from './js/clock.js';
import {
  buildBoardDomOnce,
  createDragGhost,
  renderBoard,
  renderOverlay,
  squareFromPoint
} from './js/board.js';
import {
  renderCapturedAndOpening,
  renderEvalBar,
  renderEvalChart,
  renderMoveHistory,
  renderMultiPV,
  renderReviewSummary,
  renderTrainerPanel,
  renderTurnAndControls,
  renderVerdict,
  setPanelCallbacks,
  updateStatusPill
} from './js/panels.js';
import { handleEditorSquareClick, initEditor, setEditorCallbacks } from './js/editor.js';
import { closeOnlineImport, initOnlineImport } from './js/onlineImport.js';
import { handleTrainerMove, loadTrainerPuzzle, setTrainerCallbacks } from './js/trainer.js';
import {
  fetchStatus,
  fetchThreat,
  requestEngineMove,
  runGameReview,
  setEngineCallbacks,
  startAnalysisStream,
  stopAnalysisStream
} from './js/engineClient.js';

function renderAll(animateMove = null) {
  renderBoard(animateMove);
  renderCapturedAndOpening();
  renderClocks();
  renderEvalBar();
  renderVerdict();
  renderMultiPV();
  renderEvalChart();
  renderMoveHistory();
  renderReviewSummary();
  renderTrainerPanel();
  renderTurnAndControls();
  updateStatusPill();
}

let _progressRaf = 0;
function renderProgress() {
  if (_progressRaf) return;
  _progressRaf = requestAnimationFrame(() => {
    _progressRaf = 0;
    renderEvalBar();
    renderVerdict();
    renderMultiPV();
    renderOverlay();
    renderEvalChart();
    updateStatusPill();
  });
}

function syncStrengthPresetButtons() {
  const d = parseInt(el.settingDepth.value, 10) || 20;
  const m = parseInt(el.settingMultiPV.value, 10) || 4;
  el.strengthBtns.forEach((btn) => {
    const isInfBtn = btn.dataset.infinite === 'true';
    const match = state.infiniteMode
      ? isInfBtn
      : (!isInfBtn && parseInt(btn.dataset.depth, 10) === d && parseInt(btn.dataset.multipv, 10) === m);
    btn.classList.toggle('active', match);
    btn.setAttribute('aria-pressed', String(match));
  });
}

function persistSettings() {
  saveJsonStorage(STORAGE_KEY, {
    styleRev: SETTINGS_REV,
    settingsRev: SETTINGS_REV,
    theme: state.theme,
    muted: state.muted,
    depth: parseInt(el.settingDepth.value, 10) || 20,
    multiPV: parseInt(el.settingMultiPV.value, 10) || 4,
    tolerance: Number.isFinite(parseInt(el.settingTolerance.value, 10))
      ? parseInt(el.settingTolerance.value, 10)
      : 30,
    infiniteMode: Boolean(state.infiniteMode),
    architectMode: Boolean(state.architectMode),
    useOpeningBook: Boolean(el.settingOpeningBook?.checked),
    brilliantHunt: Boolean(el.settingBrilliantHunt.checked),
    deepVerify: Boolean(el.settingDeepVerify?.checked),
    style: state.style,
    elo: state.elo,
    showArrows: state.showArrows,
    showHintArrows: state.showHintArrows
  });
}

function restoreSettings() {
  const s = loadJsonStorage(STORAGE_KEY, null);
  if (!s) {
    syncStrengthPresetButtons();
    return;
  }
  let needsPersist = false;
  if (['chesscom', 'tournament', 'walnut', 'slate'].includes(s.theme) && (s.styleRev >= 2 || s.settingsRev >= 4)) {
    state.theme = s.theme;
  } else {
    state.theme = 'chesscom';
    needsPersist = true;
  }
  el.selectTheme.value = state.theme;
  document.documentElement.setAttribute('data-theme', state.theme);
  if (typeof s.muted === 'boolean') {
    state.muted = s.muted;
    setMuted(s.muted);
    el.btnSound.textContent = s.muted ? 'Ton: Aus' : 'Ton: An';
    el.btnSound.setAttribute('aria-pressed', String(!s.muted));
  }
  if (s.settingsRev === SETTINGS_REV) {
    if (Number.isFinite(s.depth)) {
      const cd = Math.max(6, Math.min(28, s.depth));
      el.settingDepth.value = String(cd);
      el.valDepth.textContent = String(cd);
    }
    if (Number.isFinite(s.multiPV)) {
      const cm = Math.max(1, Math.min(10, s.multiPV));
      el.settingMultiPV.value = String(cm);
      el.valMultiPV.textContent = String(cm);
    }
    if (Number.isFinite(s.tolerance)) {
      const ct = Math.max(0, Math.min(100, s.tolerance));
      el.settingTolerance.value = String(ct);
      el.valTolerance.textContent = `${ct} cp`;
    }
    if (typeof s.deepVerify === 'boolean' && el.settingDeepVerify) {
      el.settingDeepVerify.checked = s.deepVerify;
    }
    if (typeof s.infiniteMode === 'boolean') {
      state.infiniteMode = s.infiniteMode;
    }
    if (typeof s.architectMode === 'boolean') {
      state.architectMode = s.architectMode;
      if (el.btnArchitect) {
        el.btnArchitect.classList.toggle('active', s.architectMode);
        el.btnArchitect.setAttribute('aria-pressed', String(s.architectMode));
      }
    }
    if (typeof s.useOpeningBook === 'boolean' && el.settingOpeningBook) {
      state.useOpeningBook = s.useOpeningBook;
      el.settingOpeningBook.checked = s.useOpeningBook;
    }
  } else {
    el.settingDepth.value = '20';
    el.valDepth.textContent = '20';
    el.settingMultiPV.value = '4';
    el.valMultiPV.textContent = '4';
    el.settingTolerance.value = '30';
    el.valTolerance.textContent = '30 cp';
    state.infiniteMode = false;
    state.useOpeningBook = true;
    if (el.settingOpeningBook) el.settingOpeningBook.checked = true;
    if (el.settingDeepVerify) el.settingDeepVerify.checked = true;
    needsPersist = true;
  }
  if (typeof s.brilliantHunt === 'boolean') {
    el.settingBrilliantHunt.checked = s.brilliantHunt;
  }
  if (['tal', 'architect', 'gm', 'trap', 'human'].includes(s.style)) {
    state.style = s.style;
    el.selectStyle.value = s.style;
  }
  if (Number.isFinite(s.elo)) {
    state.elo = s.elo;
    el.settingElo.value = String(s.elo);
    el.valElo.textContent = `${s.elo} Elo`;
  }
  if (typeof s.showArrows === 'boolean') {
    state.showArrows = s.showArrows;
    el.btnToggleArrows.classList.toggle('active', s.showArrows);
    el.btnToggleArrows.setAttribute('aria-pressed', String(s.showArrows));
  }
  if (typeof s.showHintArrows === 'boolean') {
    state.showHintArrows = s.showHintArrows;
    el.btnToggleHints.classList.toggle('active', s.showHintArrows);
    el.btnToggleHints.setAttribute('aria-pressed', String(s.showHintArrows));
  }
  syncStrengthPresetButtons();
  if (needsPersist) persistSettings();
}

function clearSelection() {
  state.selectedSquare = null;
  state.legalTargets = [];
}

function syncChessToViewPly() {
  const c = new Chess(state.baseFen);
  for (let i = 0; i < state.viewPly && i < state.moves.length; i++) {
    const mv = state.moves[i];
    c.move({ from: mv.from, to: mv.to, ...(mv.promotion ? { promotion: mv.promotion } : {}) });
  }
  state.chess = c;
}

function saveCurrentLineIntoActiveSlot() {
  if (state.activeVariationIdx === 0) {
    state.mainlineSnapshot = {
      baseFen: state.baseFen,
      moves: [...state.moves],
      evalHistory: new Map(state.evalHistory)
    };
  } else {
    const v = state.variations[state.activeVariationIdx - 1];
    if (v) {
      v.moves = [...state.moves];
      v.evalHistory = new Map(state.evalHistory);
    }
  }
}

function selectVariation(varIdx) {
  if (varIdx === state.activeVariationIdx) return;
  stopAnalysisStream();
  saveCurrentLineIntoActiveSlot();
  state.activeVariationIdx = varIdx;
  if (varIdx === 0) {
    const main = state.mainlineSnapshot;
    if (main) {
      state.baseFen = main.baseFen;
      state.moves = [...main.moves];
      state.evalHistory = new Map(main.evalHistory);
    }
  } else {
    const v = state.variations[varIdx - 1];
    if (v) {
      state.baseFen = v.baseFen;
      state.moves = [...v.moves];
      state.evalHistory = new Map(v.evalHistory || []);
    }
  }
  state.viewPly = state.moves.length;
  syncChessToViewPly();
  state.analysis = null;
  state.threatMove = null;
  clearSelection();
  renderAll();
  persistGameState();
  if (state.mode === 'analyze' || (state.mode === 'play' && state.showHintArrows && isHumanTurn())) {
    startAnalysisStream();
  }
}

function promoteVariation(varIdx) {
  if (varIdx <= 0) return;
  const v = state.variations[varIdx - 1];
  if (!v) return;
  state.mainlineSnapshot = {
    baseFen: v.baseFen,
    moves: [...v.moves],
    evalHistory: new Map(v.evalHistory || [])
  };
  state.baseFen = v.baseFen;
  state.moves = [...v.moves];
  state.evalHistory = new Map(v.evalHistory || []);
  state.variations.splice(varIdx - 1, 1);
  state.activeVariationIdx = 0;
  state.viewPly = state.moves.length;
  syncChessToViewPly();
  state.reviewSummary = null;
  state.reviewByPly.clear();
  renderAll();
  persistGameState();
  showToast('Variante als Hauptvariante übernommen');
}

function handleMoveSound(moved, isBrilliant) {
  if (state.chess.isGameOver()) playSound('gameOver');
  else if (isBrilliant) playSound('brilliant');
  else if (state.chess.isCheck()) playSound('check');
  else if (moved.flags?.includes('k') || moved.flags?.includes('q')) playSound('castle');
  else if (moved.captured) playSound('capture');
  else playSound('move');
}

function executeMoveObject(moveSpec, { fromEngine = false, brilliantFlag = false } = {}) {
  unlockAudio();
  if (state.clock.flagged || state.trainerLocked) return false;
  const moverColor = state.chess.turn();
  const fenBefore = state.chess.fen();
  let moved;
  try { moved = state.chess.move(moveSpec); } catch { return false; }
  if (!moved) return false;

  const uci = `${moved.from}${moved.to}${moved.promotion || ''}`;

  // Varianten statt Verwerfen: wenn wir aus der Zeitreise heraus einen anderen Zug spielen
  if (state.mode !== 'trainer' && state.viewPly < state.moves.length) {
    const existingNext = state.moves[state.viewPly];
    if (existingNext && existingNext.uci === uci) {
      state.viewPly += 1;
      clearSelection();
      state.previewLine = null;
      state.threatMove = null;
      state.analysis = null;
      handleMoveSound(moved, Boolean(existingNext.isBrilliant));
      renderAll({ from: moved.from, to: moved.to });
      if (state.showThreat) fetchThreat();
      if (state.mode === 'analyze' || (state.mode === 'play' && state.showHintArrows && isHumanTurn())) {
        startAnalysisStream();
      }
      return true;
    }

    // Aktuelle Linie sichern und neue Nebenlinie anlegen
    if (state.activeVariationIdx === 0) {
      state.mainlineSnapshot = {
        baseFen: state.baseFen,
        moves: [...state.moves],
        evalHistory: new Map(state.evalHistory)
      };
    } else {
      const curVar = state.variations[state.activeVariationIdx - 1];
      if (curVar) {
        curVar.moves = [...state.moves];
        curVar.evalHistory = new Map(state.evalHistory);
      }
    }
    const prefixMoves = state.moves.slice(0, state.viewPly);
    const newVar = {
      id: `var-${Date.now()}`,
      label: `Var ${state.variations.length + 1} (Z${Math.floor(state.viewPly / 2) + 1})`,
      startPly: state.viewPly,
      baseFen: state.baseFen,
      moves: prefixMoves,
      evalHistory: new Map()
    };
    state.variations.push(newVar);
    state.activeVariationIdx = state.variations.length;
    state.moves = prefixMoves;
    state.reviewSummary = null;
    state.reviewByPly.clear();
  }

  state.moves.push({
    uci,
    san: moved.san,
    sanDe: formatSanDe(moved.san),
    from: moved.from,
    to: moved.to,
    promotion: moved.promotion || null,
    fenBefore,
    fenAfter: state.chess.fen(),
    isBrilliant: Boolean(brilliantFlag)
  });
  state.viewPly = state.moves.length;
  state.evalHistory.delete(state.viewPly);
  if (state.activeVariationIdx > 0 && state.variations[state.activeVariationIdx - 1]) {
    state.variations[state.activeVariationIdx - 1].moves = [...state.moves];
  }

  clearSelection();
  state.previewLine = null;
  state.threatMove = null;
  state.userHighlights.clear();
  state.userArrows = [];
  if (!fromEngine) state.analysis = null;

  if (state.mode === 'trainer') {
    handleTrainerMove(moved);
    return true;
  }

  handleMoveSound(moved, Boolean(brilliantFlag));
  onMoveCompleted(moverColor);
  renderAll({ from: moved.from, to: moved.to });
  persistGameState();

  if (state.chess.isGameOver() || state.clock.flagged) return true;

  if (state.showThreat) fetchThreat();

  if (state.mode === 'play') {
    if (state.engineAutoPlay && state.chess.turn() !== state.playerColor) {
      stopAnalysisStream();
      if (!fromEngine) {
        requestEngineMove();
      } else {
        const pendingId = ++state.requestId;
        state.busy = true;
        renderTurnAndControls();
        updateStatusPill();
        setTimeout(() => {
          if (pendingId !== state.requestId) return;
          if (state.mode !== 'play' || !state.engineAutoPlay || state.chess.isGameOver() || state.clock.flagged || state.chess.turn() === state.playerColor) {
            state.busy = false;
            renderAll();
            return;
          }
          requestEngineMove();
        }, 320);
      }
    } else if (state.showHintArrows) {
      startAnalysisStream();
    }
  } else if (state.mode === 'analyze') {
    startAnalysisStream();
  }
  return true;
}

function jumpToPly(targetPly) {
  const clamped = Math.max(0, Math.min(state.moves.length, targetPly));
  if (clamped === state.viewPly) return;
  stopAnalysisStream();
  clearSelection();
  state.previewLine = null;
  state.threatMove = null;
  state.viewPly = clamped;
  syncChessToViewPly();

  const rev = state.reviewByPly.get(clamped);
  if (rev) {
    state.displayedEval = {
      scoreType: rev.mateWhite !== null ? 'mate' : 'cp',
      scoreWhite: rev.scoreWhite,
      mateWhite: rev.mateWhite,
      wdlWhite: rev.wdlWhite || null
    };
    state.analysis = rev.bestAnalysis || null;
  } else if (state.evalHistory.has(clamped)) {
    state.displayedEval = state.evalHistory.get(clamped);
    state.analysis = null;
  } else {
    state.analysis = null;
  }

  renderAll();
  persistGameState();
  if (state.showThreat) fetchThreat();
  if (state.mode === 'analyze' || (state.mode === 'play' && state.showHintArrows && isHumanTurn())) {
    startAnalysisStream();
  }
}

async function startNewGame(fen = START_FEN, { resetEval = true } = {}) {
  stopAnalysisStream();
  stopClock();
  state.requestId += 1;
  state.busy = false;
  state.analysisPaused = false;
  if (state.reviewAbort) { state.reviewAbort.abort(); state.reviewAbort = null; }
  state.reviewing = false;

  try { new Chess(fen); } catch (err) {
    showToast(`Ungültige FEN: ${err.message}`);
    return;
  }

  state.baseFen = fen;
  state.moves = [];
  state.variations = [];
  state.activeVariationIdx = 0;
  state.mainlineSnapshot = null;
  state.viewPly = 0;
  state.chess = new Chess(fen);
  clearSelection();
  state.analysis = null;
  state.previewLine = null;
  state.threatMove = null;
  state.userHighlights.clear();
  state.userArrows = [];
  state.reviewSummary = null;
  state.reviewByPly.clear();
  state.evalHistory.clear();
  if (resetEval) state.displayedEval = null;
  state.activePresetFen = fen;
  resetClock();

  el.presetGrid.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.fen === fen);
  });
  renderAll();
  persistGameState();

  const reqId = state.requestId;
  fetch('/api/new-game', { method: 'POST' })
    .catch(() => {})
    .finally(() => {
      if (reqId !== state.requestId || state.chess.isGameOver()) return;
      if (state.mode === 'play') {
        if (state.engineAutoPlay && state.chess.turn() !== state.playerColor) {
          requestEngineMove();
        } else if (state.showHintArrows) {
          startAnalysisStream();
        }
      } else if (state.mode === 'analyze') {
        startAnalysisStream();
      }
    });
}

function setMode(mode) {
  stopAnalysisStream();
  if (state.editorActive) {
    state.editorActive = false;
    el.editorPanel.hidden = true;
    el.btnBoardEditor.classList.remove('active');
  }
  state.mode = mode;
  el.tabPlay.classList.toggle('active', mode === 'play');
  el.tabPlay.setAttribute('aria-selected', String(mode === 'play'));
  el.tabAnalyze.classList.toggle('active', mode === 'analyze');
  el.tabAnalyze.setAttribute('aria-selected', String(mode === 'analyze'));
  el.tabTrainer.classList.toggle('active', mode === 'trainer');
  el.tabTrainer.setAttribute('aria-selected', String(mode === 'trainer'));

  el.playControls.hidden = mode !== 'play';
  el.analyzeControls.hidden = mode !== 'analyze';
  el.trainerControls.hidden = mode !== 'trainer';
  el.btnToggleHints.hidden = mode !== 'play';
  el.verdictPanel.hidden = mode === 'trainer';
  el.multipvPanel.hidden = mode === 'trainer';
  el.historyPanel.hidden = mode === 'trainer';
  clearSelection();
  state.previewLine = null;

  if (mode === 'trainer') {
    stopClock();
    loadTrainerPuzzle(state.trainerIdx);
    return;
  }

  renderAll();
  if (!state.chess.isGameOver()) {
    if (mode === 'play' && state.engineAutoPlay && state.chess.turn() !== state.playerColor) {
      requestEngineMove();
    } else if (mode === 'analyze' || (mode === 'play' && state.showHintArrows && isHumanTurn())) {
      startAnalysisStream();
    }
  }
}

function showPromotionDialog(color) {
  return new Promise((resolve) => {
    state.pendingPromotion = resolve;
    el.promoGrid.innerHTML = '';
    for (const type of ['q', 'r', 'b', 'n']) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-option';
      btn.setAttribute('aria-label', pieceNameDe(type));
      const img = document.createElement('img');
      img.src = pieceDataUri(`${color}${type}`);
      img.alt = pieceNameDe(type);
      btn.appendChild(img);
      btn.addEventListener('click', () => {
        el.promoModal.hidden = true;
        state.pendingPromotion = null;
        resolve(type);
      });
      el.promoGrid.appendChild(btn);
    }
    el.promoModal.hidden = false;
  });
}

async function tryMove(from, to) {
  const candidates = state.chess.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
  if (candidates.length === 0) return false;
  let promotion;
  if (candidates.some((m) => m.promotion)) {
    promotion = await showPromotionDialog(state.chess.turn());
    if (!promotion) return false;
  }
  return executeMoveObject({ from, to, promotion }, { fromEngine: false });
}

// Callbacks registrieren (zyklenfrei)
setClockCallbacks({
  onFlag: (loser) => {
    playSound('gameOver');
    showToast(`Zeit abgelaufen — ${loser === 'w' ? 'Schwarz' : 'Weiß'} gewinnt!`);
    renderAll();
  }
});
setPanelCallbacks({
  onJumpToPly: jumpToPly,
  onSelectVariation: selectVariation,
  onPromoteVariation: promoteVariation,
  onPlayCandidate: (cand) => executeMoveObject(
    { from: cand.from, to: cand.to, promotion: cand.promotion || undefined },
    { fromEngine: false, brilliantFlag: cand.isBrilliantCandidate }
  )
});
setEditorCallbacks({
  onApplyFen: (fen) => startNewGame(fen),
  onRenderAll: () => renderAll()
});
setTrainerCallbacks({ renderAll, stopStream: stopAnalysisStream });
setEngineCallbacks({
  renderAll,
  renderProgress,
  renderOverlay,
  updateStatusPill,
  renderEvalChart,
  renderMoveHistory,
  executeMoveObject
});

// Pointer & Rechtsklick
el.board.addEventListener('contextmenu', (e) => e.preventDefault());

el.board.addEventListener('pointerdown', (e) => {
  unlockAudio();
  const sqEl = e.target.closest('.square');
  if (!sqEl) return;
  const sq = sqEl.dataset.square;

  if (state.editorActive) {
    handleEditorSquareClick(sq, e.button === 2);
    return;
  }

  if (e.button === 2) {
    state.rightDrag = { from: sq, shift: e.shiftKey, alt: e.altKey };
    return;
  }
  if (e.button !== 0) return;

  if (state.userHighlights.size > 0 || state.userArrows.length > 0) {
    state.userHighlights.clear();
    state.userArrows = [];
    renderOverlay();
  }

  if (state.busy || state.trainerLocked || state.clock.flagged || !isHumanTurn() || state.chess.isGameOver()) return;

  if (state.selectedSquare && state.legalTargets.some((m) => m.to === sq)) {
    tryMove(state.selectedSquare, sq);
    return;
  }

  const piece = state.chess.get(sq);
  if (piece && piece.color === state.chess.turn()) {
    state.selectedSquare = sq;
    state.legalTargets = state.chess.moves({ square: sq, verbose: true });
    state.drag = { from: sq, code: `${piece.color}${piece.type}`, startX: e.clientX, startY: e.clientY, active: false, ghost: null };
    el.board.setPointerCapture(e.pointerId);
    renderBoard();
  } else {
    clearSelection();
    renderBoard();
  }
});

el.board.addEventListener('pointermove', (e) => {
  if (!state.drag) return;
  const dist = Math.hypot(e.clientX - state.drag.startX, e.clientY - state.drag.startY);
  if (!state.drag.active && dist >= 6) {
    state.drag.active = true;
    state.drag.ghost = createDragGhost(state.drag.code, e.clientX, e.clientY);
    renderBoard();
  } else if (state.drag.active && state.drag.ghost) {
    state.drag.ghost.style.left = `${e.clientX}px`;
    state.drag.ghost.style.top = `${e.clientY}px`;
  }
});

el.board.addEventListener('pointerup', (e) => {
  if (state.editorActive) return;
  if (e.button === 2 && state.rightDrag) {
    const rd = state.rightDrag;
    state.rightDrag = null;
    const to = squareFromPoint(e.clientX, e.clientY);
    if (!to) return;
    if (to === rd.from) {
      const color = rd.shift ? 'rgba(255, 170, 0, 0.65)' : rd.alt ? 'rgba(27, 172, 166, 0.62)' : 'rgba(235, 97, 80, 0.75)';
      if (state.userHighlights.get(to) === color) state.userHighlights.delete(to);
      else state.userHighlights.set(to, color);
    } else {
      const variant = rd.shift ? 'userRed' : rd.alt ? 'userTeal' : 'userGreen';
      const idx = state.userArrows.findIndex((a) => a.from === rd.from && a.to === to);
      if (idx >= 0) state.userArrows.splice(idx, 1);
      else state.userArrows.push({ from: rd.from, to, variant });
    }
    renderOverlay();
    return;
  }

  if (!state.drag) return;
  const drag = state.drag;
  state.drag = null;
  if (drag.ghost) drag.ghost.remove();
  if (drag.active) {
    const targetSq = squareFromPoint(e.clientX, e.clientY);
    if (targetSq && targetSq !== drag.from && state.legalTargets.some((m) => m.to === targetSq)) {
      tryMove(drag.from, targetSq);
      return;
    }
    renderBoard();
  }
});

el.board.addEventListener('pointercancel', () => {
  if (state.drag?.ghost) state.drag.ghost.remove();
  state.drag = null;
  state.rightDrag = null;
  renderBoard();
});

// UI-Events
el.tabPlay.addEventListener('click', () => setMode('play'));
el.tabAnalyze.addEventListener('click', () => setMode('analyze'));
el.tabTrainer.addEventListener('click', () => setMode('trainer'));

el.selectTheme.addEventListener('change', () => {
  state.theme = el.selectTheme.value;
  document.documentElement.setAttribute('data-theme', state.theme);
  persistSettings();
});

el.btnSound.addEventListener('click', () => {
  state.muted = !state.muted;
  setMuted(state.muted);
  el.btnSound.textContent = state.muted ? 'Ton: Aus' : 'Ton: An';
  el.btnSound.setAttribute('aria-pressed', String(!state.muted));
  persistSettings();
});

el.btnToggleArrows.addEventListener('click', () => {
  state.showArrows = !state.showArrows;
  el.btnToggleArrows.classList.toggle('active', state.showArrows);
  el.btnToggleArrows.setAttribute('aria-pressed', String(state.showArrows));
  persistSettings();
  renderOverlay();
});

el.btnToggleHints.addEventListener('click', () => {
  state.showHintArrows = !state.showHintArrows;
  el.btnToggleHints.classList.toggle('active', state.showHintArrows);
  el.btnToggleHints.setAttribute('aria-pressed', String(state.showHintArrows));
  persistSettings();
  renderAll();
  if (state.showHintArrows && state.mode === 'play' && isHumanTurn()) startAnalysisStream();
  else if (!state.showHintArrows) stopAnalysisStream();
});

el.btnThreat.addEventListener('click', () => {
  state.showThreat = !state.showThreat;
  el.btnThreat.classList.toggle('active', state.showThreat);
  el.btnThreat.setAttribute('aria-pressed', String(state.showThreat));
  if (state.showThreat) fetchThreat({ preemptStream: true });
  else {
    state.threatMove = null;
    renderOverlay();
  }
});

if (el.btnArchitect) {
  el.btnArchitect.addEventListener('click', () => {
    state.architectMode = !state.architectMode;
    el.btnArchitect.classList.toggle('active', state.architectMode);
    el.btnArchitect.setAttribute('aria-pressed', String(state.architectMode));
    persistSettings();
    showToast(
      state.architectMode
        ? '10-Zug-Brillant-Planer aktiv (Null-Verlust)'
        : '10-Zug-Brillant-Planer deaktiviert'
    );
    if (state.mode !== 'trainer' && !state.busy && !state.chess.isGameOver()) {
      startAnalysisStream({ force: true });
    }
  });
}

if (el.btnPauseAnalysis) {
  el.btnPauseAnalysis.addEventListener('click', () => {
    if (state.streaming) {
      state.analysisPaused = true;
      stopAnalysisStream();
      renderVerdict();
      updateStatusPill();
    } else {
      state.analysisPaused = false;
      startAnalysisStream({ force: true });
    }
  });
}

el.btnNewGame.addEventListener('click', () => {
  if (state.mode === 'trainer') loadTrainerPuzzle(state.trainerIdx);
  else startNewGame(START_FEN);
});

el.btnUndo.addEventListener('click', () => {
  if (state.busy || state.viewPly === 0 || state.editorActive) return;
  const steps = state.mode === 'play' && state.engineAutoPlay && state.chess.turn() === state.playerColor && state.viewPly >= 2 ? 2 : 1;
  state.moves = state.moves.slice(0, Math.max(0, state.viewPly - steps));
  state.viewPly = state.moves.length;
  syncChessToViewPly();
  state.reviewSummary = null;
  state.reviewByPly.clear();
  state.analysis = null;
  state.threatMove = null;
  clearSelection();
  stopAnalysisStream();
  renderAll();
  persistGameState();
  if (state.mode === 'analyze' || (state.mode === 'play' && state.showHintArrows && isHumanTurn())) startAnalysisStream();
});

el.btnFlip.addEventListener('click', () => {
  state.orientation = state.orientation === 'w' ? 'b' : 'w';
  renderAll();
});

if (el.selectClock) {
  el.selectClock.addEventListener('change', () => {
    setTimeControl(el.selectClock.value);
    renderTurnAndControls();
  });
}

el.btnToggleEnginePlay.addEventListener('click', () => {
  state.engineAutoPlay = !state.engineAutoPlay;
  el.btnToggleEnginePlay.classList.toggle('active', state.engineAutoPlay);
  el.btnToggleEnginePlay.setAttribute('aria-pressed', String(state.engineAutoPlay));
  el.btnToggleEnginePlay.textContent = state.engineAutoPlay ? 'Engine spielt: An' : 'Engine spielt: Aus';
  el.sidePickerWrap.hidden = !state.engineAutoPlay;
  el.personalityRow.hidden = !state.engineAutoPlay;
  el.eloWrap.hidden = !(state.engineAutoPlay && state.style === 'human');

  if (!state.engineAutoPlay) {
    state.requestId += 1;
    state.busy = false;
    renderAll();
    if (state.mode === 'play' && state.showHintArrows) startAnalysisStream();
  } else {
    renderAll();
    if (state.mode === 'play' && !state.chess.isGameOver() && !state.clock.flagged && state.chess.turn() !== state.playerColor) {
      requestEngineMove();
    }
  }
});

el.btnSideWhite.addEventListener('click', () => {
  state.playerColor = 'w';
  state.orientation = 'w';
  el.btnSideWhite.classList.add('active');
  el.btnSideBlack.classList.remove('active');
  renderAll();
  if (state.mode === 'play' && state.engineAutoPlay && state.chess.turn() !== state.playerColor) requestEngineMove();
});

el.btnSideBlack.addEventListener('click', () => {
  state.playerColor = 'b';
  state.orientation = 'b';
  el.btnSideBlack.classList.add('active');
  el.btnSideWhite.classList.remove('active');
  renderAll();
  if (state.mode === 'play' && state.engineAutoPlay && state.chess.turn() !== state.playerColor) requestEngineMove();
});

el.selectStyle.addEventListener('change', () => {
  state.style = el.selectStyle.value;
  el.eloWrap.hidden = !(state.engineAutoPlay && state.style === 'human');
  if (state.style === 'architect' && !state.architectMode) {
    state.architectMode = true;
    if (el.btnArchitect) {
      el.btnArchitect.classList.add('active');
      el.btnArchitect.setAttribute('aria-pressed', 'true');
    }
  }
  persistSettings();
});

el.settingElo.addEventListener('input', () => {
  state.elo = parseInt(el.settingElo.value, 10) || 1600;
  el.valElo.textContent = `${state.elo} Elo`;
  persistSettings();
});

el.btnEngineMove.addEventListener('click', () => requestEngineMove());
el.btnApplyBest.addEventListener('click', () => {
  if (!state.analysis) return;
  executeMoveObject({ from: state.analysis.from, to: state.analysis.to, promotion: state.analysis.promotion || undefined }, { fromEngine: true, brilliantFlag: state.analysis.isBrilliant });
});

el.btnSaveBrilliant.addEventListener('click', () => {
  if (!state.analysis?.isBrilliant) return;
  const fen = state.chess.fen();
  if (state.savedBrilliants.some((p) => p.fen === fen)) {
    showToast('Bereits im Trainer gespeichert');
    return;
  }
  state.savedBrilliants.push({
    id: `saved-${Date.now()}`,
    title: `Mein Brillant: ${formatSanDe(state.analysis.san)}!!`,
    player: 'Gespeichert',
    motif: state.analysis.motif || 'Brillantes Opfer',
    fen,
    pvUci: (state.analysis.pv || [state.analysis.move]).slice(0, 3),
    solutionUci: state.analysis.move,
    hintPieceSquare: state.analysis.from,
    hintText: state.analysis.reason || 'Finde das starke Opfer!'
  });
  saveJsonStorage(SAVED_BRILLIANTS_KEY, state.savedBrilliants);
  showToast('Im Brillant-Trainer gespeichert!');
});

el.presetGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('.preset-btn');
  if (btn) startNewGame(btn.dataset.fen);
});
el.btnLoadFen.addEventListener('click', () => {
  const fen = el.fenInput.value.trim();
  if (fen) startNewGame(fen);
});
el.btnAnalyze.addEventListener('click', () => startAnalysisStream({ force: true }));
el.btnGameReview.addEventListener('click', () => runGameReview());

// Trainer
el.btnTrainerHint1.addEventListener('click', () => {
  const p = getCurrentPuzzle();
  if (!p) return;
  state.trainerHintLevel = Math.max(state.trainerHintLevel, 1);
  el.trainerFeedback.className = 'trainer-feedback';
  el.trainerFeedback.textContent = p.hintText;
  renderBoard();
});
el.btnTrainerHint2.addEventListener('click', () => {
  const p = getCurrentPuzzle();
  if (!p) return;
  state.trainerHintLevel = 2;
  el.trainerFeedback.className = 'trainer-feedback';
  el.trainerFeedback.textContent = `Tipp: Ziehe von ${p.solutionUci.slice(0, 2)} nach ${p.solutionUci.slice(2, 4)}.`;
  renderBoard();
});
el.btnTrainerSolution.addEventListener('click', () => {
  const p = getCurrentPuzzle();
  if (!p) return;
  state.trainerHintLevel = 2;
  state.trainerStreak = 0;
  saveJsonStorage(TRAINER_STREAK_KEY, 0);
  el.trainerFeedback.className = 'trainer-feedback';
  el.trainerFeedback.textContent = `Lösung angezeigt: ${p.solutionUci.slice(0, 2)} → ${p.solutionUci.slice(2, 4)} (${p.motif}).`;
  renderAll();
});
el.btnTrainerReset.addEventListener('click', () => loadTrainerPuzzle(state.trainerIdx));
el.btnTrainerPrev.addEventListener('click', () => loadTrainerPuzzle(state.trainerIdx - 1));
el.btnTrainerNext.addEventListener('click', () => loadTrainerPuzzle(state.trainerIdx + 1));

// Zeitreise & Chart
el.btnNavStart.addEventListener('click', () => jumpToPly(0));
el.btnNavPrev.addEventListener('click', () => jumpToPly(state.viewPly - 1));
el.btnNavNext.addEventListener('click', () => jumpToPly(state.viewPly + 1));
el.btnNavEnd.addEventListener('click', () => jumpToPly(state.moves.length));

el.evalChart.addEventListener('click', (e) => {
  if (state.moves.length === 0) return;
  const rect = el.evalChart.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  jumpToPly(Math.round(ratio * state.moves.length));
});

// Copy / Import (inkl. [FEN "..."] Header in PGNs)
el.btnCopyFen.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(state.chess.fen()); showToast('FEN kopiert'); } catch { showToast('Kopieren fehlgeschlagen'); }
});
el.btnCopyPgn.addEventListener('click', async () => {
  try {
    const tmp = new Chess(state.baseFen);
    for (const m of state.moves) tmp.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
    await navigator.clipboard.writeText(tmp.pgn() || '*');
    showToast('PGN kopiert');
  } catch { showToast('Kopieren fehlgeschlagen'); }
});
el.btnToggleIo.addEventListener('click', () => {
  const next = !el.ioDrawer.hidden;
  el.ioDrawer.hidden = next;
  el.btnToggleIo.setAttribute('aria-expanded', String(!next));
});
function loadPgnIntoBoard(raw, { orientation = null, autoReview = false, toastMsg = 'PGN importiert' } = {}) {
  const pgnChess = new Chess();
  pgnChess.loadPgn(raw);
  const headers = typeof pgnChess.getHeaders === 'function'
    ? pgnChess.getHeaders()
    : (typeof pgnChess.header === 'function' ? pgnChess.header() : {});
  const hist = pgnChess.history({ verbose: true });
  const detectedBaseFen = hist[0]?.before || headers?.FEN || START_FEN;
  const replay = new Chess(detectedBaseFen);

  stopAnalysisStream();
  stopClock();
  state.requestId += 1;
  state.busy = false;
  state.analysisPaused = false;
  if (state.reviewAbort) { state.reviewAbort.abort(); state.reviewAbort = null; }
  state.reviewing = false;

  state.baseFen = detectedBaseFen;
  state.moves = hist.map((m) => {
    const fb = replay.fen();
    replay.move(m);
    return {
      uci: `${m.from}${m.to}${m.promotion || ''}`,
      san: m.san,
      sanDe: formatSanDe(m.san),
      from: m.from,
      to: m.to,
      promotion: m.promotion || null,
      fenBefore: fb,
      fenAfter: replay.fen(),
      isBrilliant: false
    };
  });
  state.variations = [];
  state.activeVariationIdx = 0;
  state.mainlineSnapshot = null;
  state.viewPly = state.moves.length;
  state.chess = replay;
  if (orientation === 'w' || orientation === 'b') {
    state.orientation = orientation;
  }
  state.reviewSummary = null;
  state.reviewByPly.clear();
  state.evalHistory.clear();
  state.displayedEval = null;
  state.analysis = null;
  state.threatMove = null;
  clearSelection();
  state.userHighlights.clear();
  state.userArrows = [];
  renderAll();
  persistGameState();
  if (toastMsg) showToast(toastMsg);

  if (autoReview && state.moves.length > 0) {
    runGameReview();
  } else if (state.mode === 'analyze' || (state.mode === 'play' && state.showHintArrows && isHumanTurn())) {
    startAnalysisStream();
  }
}

el.btnImportData.addEventListener('click', () => {
  const raw = el.pgnInput.value.trim();
  if (!raw) return;
  try {
    new Chess(raw);
    el.ioDrawer.hidden = true;
    startNewGame(raw);
    showToast('FEN importiert');
    return;
  } catch { /* PGN versuchen */ }
  try {
    loadPgnIntoBoard(raw);
    el.ioDrawer.hidden = true;
  } catch (err) {
    showToast(`Import fehlgeschlagen: ${err.message}`);
  }
});

// Einstellungen
const onSettingChange = () => {
  syncStrengthPresetButtons();
  persistSettings();
  if (state.mode !== 'trainer' && !state.busy && !state.chess.isGameOver()) startAnalysisStream({ force: true });
};
el.settingDepth.addEventListener('input', () => {
  state.infiniteMode = false;
  el.valDepth.textContent = el.settingDepth.value;
  syncStrengthPresetButtons();
});
el.settingDepth.addEventListener('change', onSettingChange);
el.settingMultiPV.addEventListener('input', () => {
  el.valMultiPV.textContent = el.settingMultiPV.value;
  syncStrengthPresetButtons();
});
el.settingMultiPV.addEventListener('change', onSettingChange);
el.settingTolerance.addEventListener('input', () => { el.valTolerance.textContent = `${el.settingTolerance.value} cp`; });
el.settingTolerance.addEventListener('change', onSettingChange);
el.settingBrilliantHunt.addEventListener('change', onSettingChange);
if (el.settingDeepVerify) el.settingDeepVerify.addEventListener('change', onSettingChange);
if (el.settingOpeningBook) {
  el.settingOpeningBook.addEventListener('change', () => {
    state.useOpeningBook = el.settingOpeningBook.checked;
    persistSettings();
  });
}

el.strengthBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const isInf = btn.dataset.infinite === 'true';
    state.infiniteMode = isInf;
    if (!isInf && btn.dataset.depth) {
      el.settingDepth.value = btn.dataset.depth;
      el.valDepth.textContent = btn.dataset.depth;
    }
    if (btn.dataset.multipv) {
      el.settingMultiPV.value = btn.dataset.multipv;
      el.valMultiPV.textContent = btn.dataset.multipv;
    }
    if (btn.dataset.tolerance) {
      el.settingTolerance.value = btn.dataset.tolerance;
      el.valTolerance.textContent = `${btn.dataset.tolerance} cp`;
    }
    onSettingChange();
  });
});

if (el.selectEngine) {
  el.selectEngine.addEventListener('change', async () => {
    const enginePath = el.selectEngine.value;
    if (!enginePath) return;
    stopAnalysisStream();
    clearAnalysisCache();
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enginePath })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Engine-Wechsel fehlgeschlagen');
      state.engineStatus = {
        ...state.engineStatus,
        ready: true,
        engineName: data.engineName || state.engineStatus.engineName,
        enginePath: data.enginePath || enginePath,
        supportsMultiPV: data.supportsMultiPV,
        supportsWDL: data.supportsWDL,
        supportsLimitStrength: data.supportsLimitStrength,
        supportsSyzygy: data.supportsSyzygy,
        error: null
      };
      updateStatusPill();
      showToast(`Engine gewechselt: ${data.engineName || enginePath}`);
      if (state.mode !== 'trainer' && !state.chess.isGameOver()) startAnalysisStream({ force: true });
    } catch (err) {
      showToast(err.message);
    }
  });
}

el.btnApplyHw.addEventListener('click', async () => {
  // Queue-Blocker Fix: laufenden SSE-Stream zuerst stoppen
  const shouldResume = state.streaming && !state.analysisPaused;
  stopAnalysisStream();
  clearAnalysisCache();
  try {
    const payload = {
      threads: parseInt(el.settingThreads.value, 10) || 1,
      hash: parseInt(el.settingHash.value, 10) || 64,
      syzygyPath: el.settingSyzygy ? el.settingSyzygy.value.trim() : ''
    };
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Konfiguration fehlgeschlagen');
    showToast(`Engine: ${data.threads} Threads, ${data.hash} MB Hash`);
    if (shouldResume && state.mode !== 'trainer' && !state.chess.isGameOver()) {
      startAnalysisStream({ force: true });
    }
  } catch (err) {
    showToast(err.message);
  }
});

el.btnPromoCancel.addEventListener('click', () => {
  el.promoModal.hidden = true;
  if (state.pendingPromotion) { state.pendingPromotion(null); state.pendingPromotion = null; }
});

// Tastenkürzel
document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); jumpToPly(state.viewPly - 1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); jumpToPly(state.viewPly + 1); }
  else if (e.key === 'Home') { e.preventDefault(); jumpToPly(0); }
  else if (e.key === 'End') { e.preventDefault(); jumpToPly(state.moves.length); }
  else if (e.key.toLowerCase() === 'f') el.btnFlip.click();
  else if (e.key.toLowerCase() === 'a') el.btnToggleArrows.click();
  else if (e.key.toLowerCase() === 'e') el.btnToggleEnginePlay.click();
  else if (e.key.toLowerCase() === 'x') el.btnThreat.click();
  else if (e.key.toLowerCase() === 'l' && state.mode !== 'trainer') el.btnArchitect?.click();
  else if (e.key.toLowerCase() === 'm') el.btnSound.click();
  else if (e.key.toLowerCase() === 'p' && state.mode !== 'trainer') el.btnPauseAnalysis?.click();
  else if (e.code === 'Space' && state.mode !== 'trainer') { e.preventDefault(); el.btnEngineMove.click(); }
});

// Start
restoreSettings();
restoreGameState();
initEditor();
initOnlineImport({
  onCloseEditor: () => {
    state.editorActive = false;
    el.editorPanel.hidden = true;
    el.btnBoardEditor.classList.remove('active');
    renderAll();
  },
  onLoadGame: (game, { autoReview } = {}) => {
    try {
      closeOnlineImport();
      loadPgnIntoBoard(game.pgn, {
        orientation: game.userColor,
        autoReview,
        toastMsg: autoReview ? 'Partie geladen — starte Auswertung…' : 'Partie geladen'
      });
    } catch (err) {
      showToast(`Partie konnte nicht geladen werden: ${err.message}`);
    }
  }
});
buildBoardDomOnce();
renderAll();
fetchStatus().then(() => {
  if (state.mode === 'play' && state.showHintArrows && isHumanTurn()) startAnalysisStream();
});
