import { Chess } from '/vendor/chess.js';
import { pieceDataUri, pieceNameDe, setPieceSet } from '/pieces.js';
import { playSound, setMuted, unlockAudio } from '/sounds.js';
import { generateChess960Fen } from '/chess960.js';
import { buildHandicapFen } from '/handicap.js';
import { buildAnnotatedPgn, downloadPgnFile } from './js/pgnExport.js';
import {
  addArenaBrilliantsDelta,
  addPersonalBrilliantsDelta,
  loadArchive,
  recordPersonalGameResult,
  renderArchiveModal,
  saveGameToArchive,
  updateArchiveGame
} from './js/archive.js';
import {
  buildLiveSummary,
  enqueueMoveClassification,
  initLiveEval,
  pruneLiveEvalAfterPly,
  resetLiveEval
} from './js/liveEval.js';
import {
  CUSTOM_MODELS_KEY,
  PLAY_MODE_META,
  SAVED_BRILLIANTS_KEY,
  SETTINGS_REV,
  START_FEN,
  STORAGE_KEY,
  TRAINER_SOLVED_KEY,
  TRAINER_STREAK_KEY,
  clearAnalysisCache,
  el,
  formatSanDe,
  formatWhiteScore,
  getAllPuzzles,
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
  renderAnalyzeSubtabs,
  renderBookExplorer,
  renderCapturedAndOpening,
  renderCoachCard,
  renderEvalBar,
  renderEvalChart,
  renderModePicker,
  renderModelsCatalog,
  renderMoveHistory,
  renderMultiPV,
  renderPurePanel,
  renderReviewSummary,
  renderSettingsSummary,
  renderTrainerPanel,
  renderTurnAndControls,
  renderVerdict,
  setPanelCallbacks,
  updateStatusPill
} from './js/panels.js';
import {
  closeTournamentModal,
  initArena,
  openTournamentModal,
  populateArenaEngineSelects,
  populateArenaModelSelects,
  refreshTournamentRoster,
  renderArenaMultiBoard,
  renderArenaPanel,
  stopArena,
  syncTournamentFormatOptions
} from './js/arena.js';
import { closeCommandPalette, initCommandPalette, openCommandPalette } from './js/commandPalette.js';
import { initShortcuts } from './js/shortcuts.js';
import { handleEditorSquareClick, initEditor, setEditorCallbacks } from './js/editor.js';
import { closeOnlineImport, initOnlineImport } from './js/onlineImport.js';
import {
  handleTrainerMove,
  loadDailyChallenge,
  loadTrainerPuzzle,
  renderDailyChallengeBadge,
  setTrainerCallbacks
} from './js/trainer.js';
import {
  closeWeaknessModal,
  initWeaknessUi,
  openWeaknessModal,
  scanWeaknesses
} from './js/weaknessUi.js';
import {
  fetchBookMoves,
  fetchStatus,
  fetchThreat,
  requestEngineMove,
  runGameReview,
  setEngineCallbacks,
  startAnalysisStream,
  stopAnalysisStream
} from './js/engineClient.js';

const isAnalysisView = () => state.mode === 'analyze' || state.mode === 'pure';

let blindfoldPeekTimer = null;
let brainReqToken = 0;

function getPlayStartFen() {
  if (state.mode === 'play' && state.handicap && state.handicap !== 'none') {
    const engineSide = state.engineAutoPlay ? (state.playerColor === 'w' ? 'b' : 'w') : 'b';
    return buildHandicapFen(state.handicap, engineSide);
  }
  return { id: 'none', label: 'Standard', side: 'b', fen: START_FEN, removedSquares: [] };
}

function toggleBlindfold() {
  state.blindfold = !state.blindfold;
  state.blindfoldPeeking = false;
  clearTimeout(blindfoldPeekTimer);
  if (el.btnBlindfold) {
    el.btnBlindfold.classList.toggle('active', state.blindfold);
    el.btnBlindfold.setAttribute('aria-pressed', String(state.blindfold));
  }
  if (el.btnBlindfoldPeek) el.btnBlindfoldPeek.hidden = !state.blindfold;
  renderBoard();
  showToast(state.blindfold ? '🙈 Blindschach aktiv (B zum Beenden)' : '👁 Blindschach beendet');
}

function renderBrainBanner() {
  if (!el.brainBanner || !el.brainPieceText) return;
  const visible = state.mode === 'play' && state.handAndBrain && !state.chess.isGameOver();
  el.brainBanner.hidden = !visible;
  if (!visible) return;
  if (state.brainLoading) {
    el.brainPieceText.textContent = '🧠 Brain denkt nach…';
  } else if (state.brainPiece && isHumanTurn()) {
    el.brainPieceText.textContent = `🧠 Brain ruft auf: ${pieceNameDe(state.brainPiece)} ziehen!`;
  } else if (!isHumanTurn()) {
    el.brainPieceText.textContent = '🧠 Engine zieht…';
  } else {
    el.brainPieceText.textContent = '🧠 Brain wählt deine Figur…';
  }
}

function resetBrainState() {
  brainReqToken += 1;
  state.brainPiece = null;
  state.brainFen = null;
  state.brainLoading = false;
  renderBrainBanner();
}

async function refreshBrainCall() {
  if (state.mode !== 'play' || !state.handAndBrain || !isHumanTurn() || state.chess.isGameOver() || state.busy) {
    renderBrainBanner();
    return;
  }
  const fen = state.chess.fen();
  if (state.brainFen === fen && state.brainPiece) {
    renderBrainBanner();
    return;
  }
  const legalTypes = new Set(state.chess.moves({ verbose: true }).map((m) => m.piece));
  if (legalTypes.size === 0) return;

  if (state.analysis?.from) {
    const p = state.chess.get(state.analysis.from);
    if (p && p.color === state.chess.turn() && legalTypes.has(p.type)) {
      state.brainPiece = p.type;
      state.brainFen = fen;
      state.brainLoading = false;
      renderBrainBanner();
      renderBoard();
      return;
    }
  }

  const tok = ++brainReqToken;
  state.brainLoading = true;
  renderBrainBanner();
  try {
    const res = await fetch('/api/move', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fen,
        depth: 12,
        multiPV: 1,
        style: 'pure',
        pureMode: true,
        useOpeningBook: false,
        preempt: true
      })
    });
    const data = await res.json();
    if (tok !== brainReqToken || state.chess.fen() !== fen || !state.handAndBrain || state.mode !== 'play') return;
    const mvFrom = data?.result?.from || data?.result?.move?.slice(0, 2);
    const piece = mvFrom ? state.chess.get(mvFrom) : null;
    const chosen = piece && piece.color === state.chess.turn() && legalTypes.has(piece.type)
      ? piece.type
      : [...legalTypes][0];
    state.brainPiece = chosen;
    state.brainFen = fen;
  } catch {
    if (tok !== brainReqToken || state.chess.fen() !== fen || !state.handAndBrain || state.mode !== 'play') return;
    state.brainPiece = [...legalTypes][0];
    state.brainFen = fen;
  } finally {
    if (tok === brainReqToken) {
      state.brainLoading = false;
      renderBrainBanner();
      renderBoard();
    }
  }
}

function extractArchiveMistakes(moves, reviewByPly) {
  if (!reviewByPly || typeof reviewByPly.entries !== 'function') return [];
  const out = [];
  for (const [ply, rev] of reviewByPly.entries()) {
    const cls = rev?.classification;
    if (!cls || !['blunder', 'miss', 'mistake'].includes(cls.type)) continue;
    const mv = Array.isArray(moves) ? moves[ply - 1] : null;
    const fenBefore = mv?.fenBefore || '';
    const bestMove = cls.bestMove || rev?.bestAnalysis?.bestMove || rev?.bestAnalysis?.move || '';
    if (!fenBefore || !bestMove) continue;
    out.push({
      ply,
      fenBefore,
      bestMove,
      playedSan: mv?.san || rev?.san || '?',
      bestSan: cls.bestSan || bestMove,
      classification: cls.type,
      cpLoss: Math.max(0, Math.round(Number(cls.cpLoss ?? (Number(cls.winLoss) || 0) * 10)))
    });
    if (out.length >= 8) break;
  }
  return out;
}

function syncEngineSelect(engines, installedModels, activeEnginePath) {
  if (Array.isArray(engines)) {
    state.availableEngines = engines;
  }
  if (Array.isArray(installedModels)) {
    state.installedEngineModels = installedModels;
  }
  if (el.selectEngine) {
    if (state.availableEngines.length > 1) {
      el.selectEngine.innerHTML = '';
      for (const eng of state.availableEngines) {
        const opt = document.createElement('option');
        opt.value = eng.path;
        opt.textContent = eng.name;
        if (eng.path === activeEnginePath) opt.selected = true;
        el.selectEngine.appendChild(opt);
      }
      el.selectEngine.hidden = false;
    } else {
      el.selectEngine.hidden = true;
    }
  }
  populateArenaEngineSelects();
  refreshTournamentRoster();
}

async function loadEngineManager() {
  if (!el.engineManagerList && !el.engineDownloadList) return;
  try {
    const res = await fetch('/api/engines');
    const data = await res.json();
    if (!res.ok || !data.ok) return;
    if (Array.isArray(data.availableEngines)) {
      syncEngineSelect(
        data.availableEngines,
        Array.isArray(data.installedEngineModels) ? data.installedEngineModels : [],
        data.activeEngine
      );
    }
    if (el.engineManagerList) {
      el.engineManagerList.innerHTML = '';
      const list = Array.isArray(data.availableEngines) ? data.availableEngines : [];
      if (list.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'muted-meta';
        empty.textContent = `Keine lokale Engine im Ordner ${data.engineDir || '.'} gefunden.`;
        el.engineManagerList.appendChild(empty);
      } else {
        for (const eng of list) {
          const isActive = eng.path === data.activeEngine;
          const row = document.createElement('div');
          row.className = `engine-mgr-item${isActive ? ' is-active' : ''}`;
          const left = document.createElement('span');
          left.textContent = `${isActive ? '✓ ' : ''}${eng.name}`;
          left.title = eng.path;
          row.appendChild(left);
          if (isActive) {
            const chip = document.createElement('span');
            chip.className = 'chip chip-verified';
            chip.textContent = 'Aktiv';
            row.appendChild(chip);
          } else {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-secondary btn-xs';
            btn.textContent = 'Aktivieren';
            btn.addEventListener('click', async () => {
              btn.disabled = true;
              try {
                const r = await fetch('/api/config', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ enginePath: eng.path })
                });
                const d = await r.json();
                if (!r.ok || !d.ok) throw new Error(d.error || 'Wechsel fehlgeschlagen');
                showToast(`Engine gewechselt: ${eng.name}`);
                await fetchStatus();
                await loadEngineManager();
              } catch (err) {
                showToast(err.message);
                btn.disabled = false;
              }
            });
            row.appendChild(btn);
          }
          el.engineManagerList.appendChild(row);
        }
      }
    }
    if (el.engineDownloadList) {
      el.engineDownloadList.innerHTML = '';
      for (const item of data.catalog || []) {
        const card = document.createElement('div');
        card.className = `engine-dl-card${item.installed ? ' is-installed' : ''}`;
        if (item.accent) card.style.setProperty('--mode-accent', item.accent);

        const head = document.createElement('div');
        head.className = 'engine-dl-head';
        const top = document.createElement('strong');
        top.textContent = `${item.name}`;
        const statusChip = document.createElement('span');
        statusChip.className = `chip engine-dl-status${item.installed ? ' chip-verified' : ''}`;
        statusChip.textContent = item.installed ? '✓ Installiert' : (item.elo || item.badge || 'Stil-Profil');
        head.append(top, statusChip);

        const meta = document.createElement('span');
        meta.className = 'muted-meta mono';
        meta.textContent = `${item.badge || ''} · ${item.elo || ''}`.replace(/^ · | · $/g, '');

        const desc = document.createElement('span');
        desc.className = 'muted-meta';
        desc.textContent = item.description || '';

        const actions = document.createElement('div');
        actions.className = 'engine-dl-actions';

        if (item.installable) {
          const installBtn = document.createElement('button');
          installBtn.type = 'button';
          installBtn.className = item.installed ? 'btn btn-secondary btn-xs' : 'btn btn-accent btn-xs';
          installBtn.textContent = item.installed ? '🔄 Neu installieren' : '⬇ 1-Klick Install';
          installBtn.addEventListener('click', async () => {
            installBtn.disabled = true;
            const origText = installBtn.textContent;
            installBtn.textContent = '⏳ Lädt…';
            try {
              const r = await fetch('/api/engines/install', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ engineId: item.id })
              });
              const d = await r.json();
              if (!r.ok || !d.ok) {
                throw new Error(d.error || `Installation von ${item.name} fehlgeschlagen`);
              }
              syncEngineSelect(d.availableEngines, d.installedEngineModels, data.activeEngine);
              showToast(`✓ ${item.name} installiert (${d.tagName || 'Release'})!`);
              await loadEngineManager();
            } catch (err) {
              showToast(err.message);
              installBtn.disabled = false;
              installBtn.textContent = origText;
            }
          });
          actions.appendChild(installBtn);
        }

        if (item.installed && item.installedName && item.installedName.includes('/')) {
          const removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.className = 'btn btn-secondary btn-xs';
          removeBtn.textContent = '🗑 Entfernen';
          removeBtn.addEventListener('click', async () => {
            removeBtn.disabled = true;
            try {
              const r = await fetch('/api/engines/uninstall', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ engineId: item.id })
              });
              const d = await r.json();
              if (!r.ok || !d.ok) {
                throw new Error(d.error || `Entfernen von ${item.name} fehlgeschlagen`);
              }
              syncEngineSelect(d.availableEngines, d.installedEngineModels, data.activeEngine);
              showToast(`🗑 ${item.name} entfernt (Stil-Profil bleibt spielbar).`);
              await loadEngineManager();
            } catch (err) {
              showToast(err.message);
              removeBtn.disabled = false;
            }
          });
          actions.appendChild(removeBtn);
        }

        const link = document.createElement('a');
        link.href = item.releasesUrl || item.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = item.installable ? '↗ Download' : '↗ Info / Link';
        actions.appendChild(link);

        card.append(head, meta, desc, actions);
        el.engineDownloadList.appendChild(card);
      }
    }
  } catch { /* ignore */ }
}

function renderAll(animateMove = null) {
  renderBoard(animateMove);
  renderCapturedAndOpening();
  renderClocks();
  renderEvalBar();
  renderVerdict();
  renderModePicker();
  renderAnalyzeSubtabs();
  renderCoachCard();
  renderPurePanel();
  renderArenaPanel();
  renderArenaMultiBoard();
  renderBookExplorer();
  renderSettingsSummary();
  renderMultiPV();
  renderEvalChart();
  renderMoveHistory();
  renderReviewSummary();
  renderTrainerPanel();
  renderTurnAndControls();
  updateStatusPill();
  renderGameOverOverlay();
}

let _progressRaf = 0;
function renderProgress() {
  if (_progressRaf) return;
  _progressRaf = requestAnimationFrame(() => {
    _progressRaf = 0;
    renderEvalBar();
    renderVerdict();
    renderPurePanel();
    renderMultiPV();
    renderOverlay();
    renderEvalChart();
    updateStatusPill();
  });
}

function syncStrengthPresetButtons() {
  const d = parseInt(el.settingDepth.value, 10) || 20;
  const m = parseInt(el.settingMultiPV.value, 10) || 6;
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
    multiPV: parseInt(el.settingMultiPV.value, 10) || 6,
    tolerance: Number.isFinite(parseInt(el.settingTolerance.value, 10))
      ? parseInt(el.settingTolerance.value, 10)
      : 35,
    infiniteMode: Boolean(state.infiniteMode),
    architectMode: Boolean(state.architectMode),
    useOpeningBook: Boolean(el.settingOpeningBook?.checked),
    sacrificeProbe: Boolean(el.settingSacrificeProbe?.checked ?? true),
    brilliantHunt: Boolean(el.settingBrilliantHunt.checked),
    deepVerify: Boolean(el.settingDeepVerify?.checked),
    pureInfinite: Boolean(state.pureInfinite),
    pureDepth: Math.max(6, Math.min(50, Number(state.pureDepth) || 32)),
    pureMultiPV: Math.max(1, Math.min(3, Number(state.pureMultiPV) || 1)),
    style: state.style,
    elo: state.elo,
    showArrows: state.showArrows,
    showHintArrows: state.showHintArrows,
    compactArrows: Boolean(state.compactArrows),
    estimatedWdl: Boolean(state.estimatedWdl),
    reviewSpeed: state.reviewSpeed || 'standard',
    pieceSet: state.pieceSet || 'neo',
    autoQueen: Boolean(state.autoQueen),
    autoLiveEval: Boolean(state.autoLiveEval)
  });
}

function restoreSettings() {
  const s = loadJsonStorage(STORAGE_KEY, null);
  if (!s) {
    syncStrengthPresetButtons();
    renderSettingsSummary();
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
      const cd = Math.max(6, Math.min(40, s.depth));
      el.settingDepth.value = String(cd);
      el.valDepth.textContent = String(cd);
    }
    if (Number.isFinite(s.multiPV)) {
      const cm = Math.max(1, Math.min(16, s.multiPV));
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
    if (typeof s.sacrificeProbe === 'boolean' && el.settingSacrificeProbe) {
      el.settingSacrificeProbe.checked = s.sacrificeProbe;
    }
    if (typeof s.infiniteMode === 'boolean') {
      state.infiniteMode = s.infiniteMode;
    }
    if (typeof s.architectMode === 'boolean') {
      state.architectMode = s.architectMode;
    }
    if (typeof s.useOpeningBook === 'boolean' && el.settingOpeningBook) {
      state.useOpeningBook = s.useOpeningBook;
      el.settingOpeningBook.checked = s.useOpeningBook;
    }
    if (typeof s.pureInfinite === 'boolean') {
      state.pureInfinite = s.pureInfinite;
    }
    if (Number.isFinite(s.pureDepth)) {
      state.pureDepth = Math.max(6, Math.min(50, Math.round(s.pureDepth)));
    }
    if (Number.isFinite(s.pureMultiPV)) {
      state.pureMultiPV = Math.max(1, Math.min(3, Math.round(s.pureMultiPV)));
    }
    if (typeof s.compactArrows === 'boolean') {
      state.compactArrows = s.compactArrows;
    }
    if (typeof s.estimatedWdl === 'boolean') {
      state.estimatedWdl = s.estimatedWdl;
    }
    if (['fast', 'standard', 'deep'].includes(s.reviewSpeed)) {
      state.reviewSpeed = s.reviewSpeed;
    }
    if (['neo', 'classic', 'minimal'].includes(s.pieceSet)) {
      state.pieceSet = s.pieceSet;
    }
    if (typeof s.autoQueen === 'boolean') {
      state.autoQueen = s.autoQueen;
    }
    if (typeof s.autoLiveEval === 'boolean') {
      state.autoLiveEval = s.autoLiveEval;
    }
  } else {
    el.settingDepth.value = '20';
    el.valDepth.textContent = '20';
    el.settingMultiPV.value = '6';
    el.valMultiPV.textContent = '6';
    el.settingTolerance.value = '35';
    el.valTolerance.textContent = '35 cp';
    state.infiniteMode = false;
    state.useOpeningBook = true;
    state.pureInfinite = true;
    state.pureDepth = 32;
    state.pureMultiPV = 1;
    state.compactArrows = true;
    state.estimatedWdl = true;
    state.reviewSpeed = 'standard';
    state.pieceSet = 'neo';
    state.autoQueen = false;
    state.autoLiveEval = true;
    if (el.settingOpeningBook) el.settingOpeningBook.checked = true;
    if (el.settingSacrificeProbe) el.settingSacrificeProbe.checked = true;
    if (el.settingDeepVerify) el.settingDeepVerify.checked = true;
    needsPersist = true;
  }
  setPieceSet(state.pieceSet || 'neo');
  if (el.selectPieceSet) el.selectPieceSet.value = state.pieceSet || 'neo';
  if (el.settingAutoQueen) el.settingAutoQueen.checked = Boolean(state.autoQueen);
  if (el.settingAutoLiveEval) el.settingAutoLiveEval.checked = Boolean(state.autoLiveEval);
  if (el.settingCompactArrows) el.settingCompactArrows.checked = Boolean(state.compactArrows);
  if (el.settingEstWdl) el.settingEstWdl.checked = Boolean(state.estimatedWdl);
  if (el.selectReviewSpeed) el.selectReviewSpeed.value = state.reviewSpeed || 'standard';
  if (typeof s.brilliantHunt === 'boolean') {
    el.settingBrilliantHunt.checked = s.brilliantHunt;
  }
  const migratedStyle = s.style === 'tal' ? 'brilliant' : s.style;
  if (migratedStyle && PLAY_MODE_META[migratedStyle]) {
    state.style = migratedStyle;
    if (migratedStyle !== 'architect') state.lastNonArchStyle = migratedStyle;
  }
  state.architectMode = state.style === 'architect';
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
  renderModePicker();
  renderSettingsSummary();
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
  if (isAnalysisView() || (state.mode === 'play' && state.showHintArrows && isHumanTurn())) {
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
      if (isAnalysisView() || (state.mode === 'play' && state.showHintArrows && isHumanTurn())) {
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
    resetLiveEval();
  }

  const uciMovesBefore = state.moves.map((m) => m.uci);
  const sanHistoryAfter = [...state.moves.map((m) => m.san), moved.san];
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

  enqueueMoveClassification({
    gameId: state.gameId,
    ply: state.moves.length,
    color: moverColor,
    uci,
    san: moved.san,
    fenBefore,
    fenAfter: state.chess.fen(),
    baseFen: state.baseFen,
    sanHistory: sanHistoryAfter,
    uciMovesBefore,
    isKnownBrilliant: Boolean(brilliantFlag),
    fromEngine
  });

  handleMoveSound(moved, Boolean(brilliantFlag));
  onMoveCompleted(moverColor);
  renderAll({ from: moved.from, to: moved.to });
  persistGameState();

  if (state.chess.isGameOver() || state.clock.flagged) {
    state.premove = null;
    state.premoveQueue = [];
    state.premoveFrom = null;
    renderGameOverOverlay();
    if (state.mode === 'play' && !state.gameSavedForCurrentId && state.moves.length > 0) {
      state.gameSavedForCurrentId = true;
      let result = '1/2-1/2';
      let reason = 'Remis';
      if (state.clock.flagged) {
        result = state.clock.flagged === 'w' ? '0-1' : '1-0';
        reason = 'Zeitablauf';
      } else if (state.chess.isCheckmate()) {
        result = state.chess.turn() === 'w' ? '0-1' : '1-0';
        reason = 'Schachmatt';
      } else if (state.chess.isStalemate()) reason = 'Patt';
      else if (state.chess.isThreefoldRepetition()) reason = 'Zugwiederholung';
      const engLabel = PLAY_MODE_META[state.style]?.label || state.style;
      const wLbl = state.engineAutoPlay ? (state.playerColor === 'w' ? 'Du' : engLabel) : 'Weiß';
      const bLbl = state.engineAutoPlay ? (state.playerColor === 'b' ? 'Du' : engLabel) : 'Schwarz';
      const summary = buildLiveSummary(state.moves, state.reviewByPly);
      const archiveId = state.gameId || `g-${Date.now()}`;
      saveGameToArchive({
        id: archiveId,
        source: 'play',
        whiteLabel: wLbl,
        blackLabel: bLbl,
        whiteModel: state.engineAutoPlay && state.playerColor === 'b' ? state.style : null,
        blackModel: state.engineAutoPlay && state.playerColor === 'w' ? state.style : null,
        result,
        reason,
        plyCount: state.moves.length,
        brilliants: summary.totalBrilliants,
        whiteBrilliants: summary.whiteBrilliants,
        blackBrilliants: summary.blackBrilliants,
        accuracyW: summary.whiteAccuracy,
        accuracyB: summary.blackAccuracy,
        counts: summary.counts,
        mistakes: extractArchiveMistakes(state.moves, state.reviewByPly),
        baseFen: state.baseFen,
        moves: [...state.moves]
      });
      state.lastArchivedGameId = archiveId;
      state.lastArchivedSource = 'play';
      state.lastArchivedModels = { w: null, b: null };
      if (state.engineAutoPlay) {
        const myOutcome = result === '1/2-1/2'
          ? 'draw'
          : ((result === '1-0' && state.playerColor === 'w') || (result === '0-1' && state.playerColor === 'b') ? 'win' : 'loss');
        const myBrilliants = state.playerColor === 'w' ? summary.whiteBrilliants : summary.blackBrilliants;
        state.recordedPersonalBrilliants = myBrilliants;
        recordPersonalGameResult({
          model: state.style,
          outcome: myOutcome,
          brilliants: myBrilliants,
          accuracy: state.playerColor === 'w' ? summary.whiteAccuracy : summary.blackAccuracy
        });
      }
    }
    resetBrainState();
    return true;
  }

  if (state.mode !== 'arena') fetchBookMoves();
  if (state.showThreat) fetchThreat();

  if (state.mode === 'arena') {
    return true;
  }

  resetBrainState();

  if (fromEngine && state.mode === 'play' && isHumanTurn()) {
    const queue = Array.isArray(state.premoveQueue) && state.premoveQueue.length > 0
      ? state.premoveQueue
      : (state.premove ? [state.premove] : []);
    if (queue.length > 0) {
      const pm = queue.shift();
      state.premoveQueue = queue;
      state.premove = queue[0] || null;
      state.premoveFrom = null;
      const isLegalPm = state.chess.moves({ verbose: true }).find(
        (m) => m.from === pm.from && m.to === pm.to && (!m.promotion || m.promotion === (pm.promotion || 'q'))
      );
      if (isLegalPm) {
        setTimeout(() => {
          if (state.mode === 'play' && isHumanTurn() && !state.chess.isGameOver() && !state.clock.flagged) {
            executeMoveObject({ from: pm.from, to: pm.to, promotion: isLegalPm.promotion || undefined }, { fromEngine: false });
          }
        }, 40);
        return true;
      }
      state.premoveQueue = [];
      state.premove = null;
      renderBoard();
    }
  }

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
    } else {
      if (state.handAndBrain && isHumanTurn()) refreshBrainCall();
      if (state.showHintArrows) startAnalysisStream();
    }
  } else if (isAnalysisView()) {
    startAnalysisStream();
  }
  return true;
}

function syncLiveSummaryToArchiveAndStats(summary) {
  if (!summary) return;
  const wBril = summary.whiteBrilliants ?? summary.counts?.w?.brilliant ?? 0;
  const bBril = summary.blackBrilliants ?? summary.counts?.b?.brilliant ?? 0;
  const totalBril = summary.totalBrilliants ?? (wBril + bBril);
  if (state.lastArchivedGameId) {
    updateArchiveGame(state.lastArchivedGameId, {
      brilliants: totalBril,
      whiteBrilliants: wBril,
      blackBrilliants: bBril,
      accuracyW: summary.whiteAccuracy,
      accuracyB: summary.blackAccuracy,
      counts: summary.counts,
      mistakes: extractArchiveMistakes(state.moves, state.reviewByPly)
    });
  }
  if (state.lastArchivedSource === 'play' && state.engineAutoPlay) {
    const myBril = state.playerColor === 'w' ? wBril : bBril;
    const delta = myBril - (state.recordedPersonalBrilliants || 0);
    if (delta > 0) {
      state.recordedPersonalBrilliants = myBril;
      addPersonalBrilliantsDelta(delta);
    }
  } else if (state.lastArchivedSource === 'arena' && state.lastArchivedModels) {
    const dw = wBril - (state.recordedArenaBrilliants?.w || 0);
    const db = bBril - (state.recordedArenaBrilliants?.b || 0);
    if (dw > 0 || db > 0) {
      state.recordedArenaBrilliants = {
        w: Math.max(state.recordedArenaBrilliants?.w || 0, wBril),
        b: Math.max(state.recordedArenaBrilliants?.b || 0, bBril)
      };
      addArenaBrilliantsDelta(state.lastArchivedModels.w, state.lastArchivedModels.b, dw, db);
    }
  }
}

const GAMEOVER_CLS_ROWS = [
  ['brilliant', '!!', 'Brillant', '#1baca6'],
  ['great', '!', 'Großartig', '#5c8bb0'],
  ['best', '★', 'Bester Zug', '#81b64c'],
  ['excellent', '✓', 'Exzellent', '#96bc4b'],
  ['inaccuracy', '?!', 'Ungenauigkeit', '#f7c631'],
  ['mistake', '?', 'Fehler', '#e58f2a'],
  ['miss', '✕', 'Verpasst', '#ff7769'],
  ['blunder', '??', 'Patzer', '#ca3431']
];

function renderGameOverOverlay() {
  if (!el.gameoverOverlay) return;
  const over = state.chess.isGameOver() || Boolean(state.clock.flagged);
  if (!over || state.gameoverDismissed || (state.mode === 'arena' && state.arena.running)) {
    el.gameoverOverlay.hidden = true;
    return;
  }
  let title = 'Remis';
  let sub = 'Unentschieden';
  if (state.clock.flagged) {
    title = `${state.clock.flagged === 'w' ? 'Schwarz' : 'Weiß'} gewinnt!`;
    sub = 'Durch Zeitüberschreitung';
  } else if (state.chess.isCheckmate()) {
    title = `${state.chess.turn() === 'w' ? 'Schwarz' : 'Weiß'} gewinnt!`;
    sub = 'Durch Schachmatt';
  } else if (state.chess.isStalemate()) {
    title = 'Remis durch Patt';
    sub = 'Keine legalen Züge mehr';
  } else if (state.chess.isThreefoldRepetition()) {
    title = 'Remis (Zugwiederholung)';
    sub = 'Dreifache Stellungswiederholung';
  } else if (state.chess.isInsufficientMaterial()) {
    title = 'Remis (Materialmangel)';
    sub = 'Kein Matt mehr möglich';
  }
  if (el.gameoverTitle) el.gameoverTitle.textContent = title;
  if (el.gameoverSub) el.gameoverSub.textContent = sub;

  if (el.gameoverLiveNote && el.gameoverStats) {
    if (state.moves.length === 0) {
      el.gameoverLiveNote.hidden = true;
      el.gameoverStats.hidden = true;
    } else {
      const summary = buildLiveSummary(state.moves, state.reviewByPly);
      const engLabel = PLAY_MODE_META[state.style]?.label || state.style;
      let wName = 'Weiß';
      let bName = 'Schwarz';
      if (state.mode === 'arena') {
        wName = PLAY_MODE_META[state.arena.whiteModel]?.label || state.arena.whiteModel || 'Weiß';
        bName = PLAY_MODE_META[state.arena.blackModel]?.label || state.arena.blackModel || 'Schwarz';
      } else if (state.mode === 'play' && state.engineAutoPlay) {
        wName = state.playerColor === 'w' ? 'Du' : engLabel;
        bName = state.playerColor === 'b' ? 'Du' : engLabel;
      }

      el.gameoverLiveNote.hidden = false;
      if (summary.pending && state.autoLiveEval) {
        el.gameoverLiveNote.textContent = `⏳ Bewerte Züge im Hintergrund (${summary.evaluatedCount}/${summary.totalMoves})…`;
      } else {
        el.gameoverLiveNote.textContent = `✓ ${summary.evaluatedCount}/${summary.totalMoves} Züge bewertet · ${summary.totalBrilliants}!! Brillant`;
      }

      el.gameoverStats.innerHTML = '';
      const accRow = document.createElement('div');
      accRow.className = 'gameover-acc-row';
      for (const [name, acc] of [[wName, summary.whiteAccuracy], [bName, summary.blackAccuracy]]) {
        const pill = document.createElement('div');
        pill.className = 'gameover-acc-pill';
        const nm = document.createElement('span');
        nm.textContent = name;
        const val = document.createElement('strong');
        val.className = 'mono';
        val.textContent = `${acc.toFixed(1)}%`;
        pill.append(nm, val);
        accRow.appendChild(pill);
      }
      el.gameoverStats.appendChild(accRow);

      const tbl = document.createElement('div');
      tbl.className = 'gameover-cls-table';
      for (const [key, sym, label, color] of GAMEOVER_CLS_ROWS) {
        const cw = summary.counts?.w?.[key] || 0;
        const cb = summary.counts?.b?.[key] || 0;
        if (key !== 'brilliant' && cw + cb === 0) continue;
        const row = document.createElement('div');
        row.className = `gameover-cls-row${key === 'brilliant' ? ' is-brilliant' : ''}`;

        const wEl = document.createElement('span');
        wEl.className = 'mono';
        wEl.textContent = String(cw);

        const mid = document.createElement('span');
        mid.className = 'gameover-cls-mid';
        const badge = document.createElement('span');
        badge.className = 'gameover-cls-sym';
        badge.style.background = color;
        if (key === 'inaccuracy') badge.style.color = '#1e1d1a';
        badge.textContent = sym;
        const lbl = document.createElement('span');
        lbl.textContent = label;
        mid.append(badge, lbl);

        const bEl = document.createElement('span');
        bEl.className = 'mono';
        bEl.textContent = String(cb);

        row.append(wEl, mid, bEl);
        tbl.appendChild(row);
      }
      el.gameoverStats.appendChild(tbl);
      el.gameoverStats.hidden = false;
    }
  }
  el.gameoverOverlay.hidden = false;
}

function jumpToPly(targetPly, { fromAutoplay = false } = {}) {
  if (!fromAutoplay) stopAutoplay();
  const clamped = Math.max(0, Math.min(state.moves.length, targetPly));
  if (clamped === state.viewPly && !state.showMoves && !state.retryMode) return;
  stopAnalysisStream();
  clearSelection();
  state.premove = null;
  state.premoveQueue = [];
  state.premoveFrom = null;
  state.showMoves = null;
  state.retryMode = null;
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
  renderGameOverOverlay();
  persistGameState();
  if (state.mode !== 'trainer') fetchBookMoves();
  if (state.showThreat) fetchThreat();
  if (isAnalysisView() || (state.mode === 'play' && state.showHintArrows && isHumanTurn())) {
    startAnalysisStream();
  }
}

async function startNewGame(fen = START_FEN, { resetEval = true, preserveArena = false } = {}) {
  stopAutoplay();
  if (!preserveArena) stopArena();
  stopAnalysisStream();
  resetLiveEval();
  resetBrainState();
  stopClock();
  state.premove = null;
  state.premoveQueue = [];
  state.premoveFrom = null;
  state.gameoverDismissed = false;
  state.gameSavedForCurrentId = false;
  state.lastArchivedGameId = null;
  state.lastArchivedSource = null;
  state.lastArchivedModels = { w: null, b: null };
  state.recordedPersonalBrilliants = 0;
  state.recordedArenaBrilliants = { w: 0, b: 0 };
  state.gameId = `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  if (el.gameoverOverlay) el.gameoverOverlay.hidden = true;
  state.showMoves = null;
  state.retryMode = null;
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
  if (fen === START_FEN && !state.engineAutoPlay) {
    state.orientation = 'w';
  }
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
  if (!preserveArena) fetchBookMoves();

  const reqId = state.requestId;
  fetch('/api/new-game', { method: 'POST' })
    .catch(() => {})
    .finally(() => {
      if (preserveArena || reqId !== state.requestId || state.chess.isGameOver()) return;
      if (state.mode === 'play') {
        if (state.engineAutoPlay && state.chess.turn() !== state.playerColor) {
          requestEngineMove();
        } else {
          if (state.handAndBrain && isHumanTurn()) refreshBrainCall();
          if (state.showHintArrows) startAnalysisStream();
        }
      } else if (isAnalysisView()) {
        startAnalysisStream();
      }
    });
}

function setMode(mode) {
  stopAutoplay();
  if (mode !== 'arena') stopArena();
  stopAnalysisStream();
  state.premove = null;
  state.premoveFrom = null;
  if (state.editorActive) {
    state.editorActive = false;
    el.editorPanel.hidden = true;
    el.btnBoardEditor.classList.remove('active');
  }
  state.mode = mode;
  resetBrainState();
  el.tabPlay.classList.toggle('active', mode === 'play');
  el.tabPlay.setAttribute('aria-selected', String(mode === 'play'));
  el.tabAnalyze.classList.toggle('active', mode === 'analyze');
  el.tabAnalyze.setAttribute('aria-selected', String(mode === 'analyze'));
  if (el.tabPure) {
    el.tabPure.classList.toggle('active', mode === 'pure');
    el.tabPure.setAttribute('aria-selected', String(mode === 'pure'));
  }
  if (el.tabArena) {
    el.tabArena.classList.toggle('active', mode === 'arena');
    el.tabArena.setAttribute('aria-selected', String(mode === 'arena'));
  }
  el.tabTrainer.classList.toggle('active', mode === 'trainer');
  el.tabTrainer.setAttribute('aria-selected', String(mode === 'trainer'));

  el.playControls.hidden = mode !== 'play';
  el.analyzeControls.hidden = mode !== 'analyze';
  if (el.pureControls) el.pureControls.hidden = mode !== 'pure';
  if (el.arenaControls) el.arenaControls.hidden = mode !== 'arena';
  el.trainerControls.hidden = mode !== 'trainer';
  el.btnToggleHints.hidden = mode !== 'play';
  if (el.btnArchitect) el.btnArchitect.hidden = mode === 'trainer' || mode === 'pure' || mode === 'arena';
  el.verdictPanel.hidden = mode === 'trainer';
  if (el.modePickerPanel) el.modePickerPanel.hidden = mode === 'trainer' || mode === 'pure' || mode === 'arena';
  el.multipvPanel.hidden = mode === 'trainer';
  el.historyPanel.hidden = mode === 'trainer';
  clearSelection();
  state.previewLine = null;

  if (mode === 'trainer') {
    stopClock();
    loadTrainerPuzzle(state.trainerIdx);
    return;
  }

  if (mode === 'arena') {
    stopClock();
    renderAll();
    fetchBookMoves();
    return;
  }

  if (mode === 'pure') {
    stopClock();
    state.analysisPaused = false;
    state.analysis = null;
    renderAll();
    if (!state.chess.isGameOver()) {
      startAnalysisStream({ force: true });
    }
    return;
  }

  renderAll();
  fetchBookMoves();
  if (!state.chess.isGameOver()) {
    if (mode === 'play' && state.engineAutoPlay && state.chess.turn() !== state.playerColor) {
      requestEngineMove();
    } else if (isAnalysisView() || (mode === 'play' && state.showHintArrows && isHumanTurn())) {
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
  if (state.showMoves) {
    showToast('Vorschau aktiv — zuerst „Zurück zur Partie“ klicken');
    return false;
  }
  const candidates = state.chess.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
  if (candidates.length === 0) return false;
  let promotion;
  if (candidates.some((m) => m.promotion)) {
    if (state.autoQueen) {
      promotion = 'q';
    } else {
      promotion = await showPromotionDialog(state.chess.turn());
      if (!promotion) return false;
    }
  }
  if (state.retryMode && !state.retryMode.solved) {
    return handleRetryMove(from, to, promotion);
  }
  return executeMoveObject({ from, to, promotion }, { fromEngine: false });
}

// Callbacks registrieren (zyklenfrei)
setClockCallbacks({
  onFlag: (loser) => {
    playSound('gameOver');
    showToast(`Zeit abgelaufen — ${loser === 'w' ? 'Schwarz' : 'Weiß'} gewinnt!`);
    renderGameOverOverlay();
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
  renderBookExplorer,
  updateStatusPill,
  renderEvalChart,
  renderMoveHistory,
  executeMoveObject,
  onEnginesLoaded: () => {
    populateArenaEngineSelects();
    syncTournamentFormatOptions();
  },
  onReviewComplete: (summary) => {
    syncLiveSummaryToArchiveAndStats(summary);
    if (state.chess.isGameOver() || state.clock.flagged) {
      renderGameOverOverlay();
    }
  }
});

initLiveEval({
  onMoveClassified: ({ ply, wasNewBrilliant, fromEngine, summary }) => {
    if (wasNewBrilliant && !fromEngine) {
      playSound('brilliant');
    }
    renderMoveHistory();
    renderEvalChart();
    renderReviewSummary();
    if (ply === state.viewPly) {
      renderOverlay();
      renderCoachCard();
    }
    if (state.chess.isGameOver() || state.clock.flagged) {
      renderGameOverOverlay();
      syncLiveSummaryToArchiveAndStats(summary);
    }
  },
  onQueueDrained: ({ summary }) => {
    if (state.chess.isGameOver() || state.clock.flagged) {
      renderGameOverOverlay();
      renderReviewSummary();
      syncLiveSummaryToArchiveAndStats(summary);
    }
  }
});

function canQueuePremove() {
  return (
    state.mode === 'play' &&
    state.engineAutoPlay &&
    !isHumanTurn() &&
    !state.chess.isGameOver() &&
    !state.clock.flagged &&
    !state.editorActive
  );
}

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
    if ((state.premoveQueue && state.premoveQueue.length > 0) || state.premove || state.premoveFrom) {
      state.premove = null;
      state.premoveQueue = [];
      state.premoveFrom = null;
      renderBoard();
      return;
    }
    state.rightDrag = { from: sq, shift: e.shiftKey, alt: e.altKey };
    return;
  }
  if (e.button !== 0) return;

  if (state.userHighlights.size > 0 || state.userArrows.length > 0) {
    state.userHighlights.clear();
    state.userArrows = [];
    renderOverlay();
  }

  if (canQueuePremove()) {
    const piece = state.chess.get(sq);
    if (state.premoveFrom && sq !== state.premoveFrom) {
      const pPiece = state.chess.get(state.premoveFrom);
      const backRank = pPiece?.type === 'p' && (sq[1] === '8' || sq[1] === '1');
      if (!Array.isArray(state.premoveQueue)) state.premoveQueue = [];
      if (state.premoveQueue.length < 4) {
        state.premoveQueue.push({ from: state.premoveFrom, to: sq, promotion: backRank ? 'q' : undefined });
      }
      state.premove = state.premoveQueue[0] || null;
      state.premoveFrom = null;
      renderBoard();
      return;
    }
    if ((piece && piece.color === state.playerColor) || (state.premoveQueue || []).some((pm) => pm.to === sq)) {
      state.premoveFrom = sq;
      state.drag = { from: sq, code: piece ? `${piece.color}${piece.type}` : `${state.playerColor}p`, startX: e.clientX, startY: e.clientY, active: false, ghost: null, isPremove: true };
      el.board.setPointerCapture(e.pointerId);
      renderBoard();
      return;
    }
    state.premove = null;
    state.premoveQueue = [];
    state.premoveFrom = null;
    renderBoard();
    return;
  }

  if (state.mode === 'arena' || state.busy || state.trainerLocked || state.clock.flagged || !isHumanTurn() || state.chess.isGameOver()) return;

  if (state.selectedSquare && state.legalTargets.some((m) => m.to === sq)) {
    tryMove(state.selectedSquare, sq);
    return;
  }

  const piece = state.chess.get(sq);
  if (piece && piece.color === state.chess.turn()) {
    if (state.mode === 'play' && state.handAndBrain && state.brainPiece && !state.brainLoading && piece.type !== state.brainPiece) {
      showToast(`🧠 Brain fordert: ${pieceNameDe(state.brainPiece)} ziehen!`);
      clearSelection();
      renderBoard();
      return;
    }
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
  if (drag.isPremove && drag.active) {
    const targetSq = squareFromPoint(e.clientX, e.clientY);
    if (targetSq && targetSq !== drag.from) {
      const pPiece = state.chess.get(drag.from);
      const backRank = pPiece?.type === 'p' && (targetSq[1] === '8' || targetSq[1] === '1');
      if (!Array.isArray(state.premoveQueue)) state.premoveQueue = [];
      if (state.premoveQueue.length < 4) {
        state.premoveQueue.push({ from: drag.from, to: targetSq, promotion: backRank ? 'q' : undefined });
      }
      state.premove = state.premoveQueue[0] || null;
      state.premoveFrom = null;
      renderBoard();
      return;
    }
    renderBoard();
    return;
  }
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
if (el.tabPure) el.tabPure.addEventListener('click', () => setMode('pure'));
if (el.tabArena) el.tabArena.addEventListener('click', () => setMode('arena'));
el.tabTrainer.addEventListener('click', () => setMode('trainer'));

// Reckless Max — Pure Engine-Power Steuerung
if (el.btnPureMaxHw) {
  el.btnPureMaxHw.addEventListener('click', async () => {
    const maxHw = state.engineStatus?.maxHardware;
    if (!maxHw) {
      showToast('Hardware-Infos noch nicht verfügbar');
      return;
    }
    const shouldResume = (state.streaming || state.mode === 'pure') && !state.analysisPaused;
    stopAnalysisStream();
    clearAnalysisCache();
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threads: maxHw.threads, hash: maxHw.hash })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Max Hardware fehlgeschlagen');
      state.engineStatus = { ...state.engineStatus, threads: data.threads, hash: data.hash };
      if (el.settingThreads) el.settingThreads.value = String(data.threads);
      if (el.settingHash) el.settingHash.value = String(data.hash);
      renderPurePanel();
      showToast(`⚡ Max Power: ${data.threads} Threads, ${data.hash} MB Hash`);
      if (shouldResume && state.mode !== 'trainer' && !state.chess.isGameOver()) {
        startAnalysisStream({ force: true });
      }
    } catch (err) {
      showToast(err.message);
    }
  });
}

if (el.btnSwitchReckless) {
  el.btnSwitchReckless.addEventListener('click', async () => {
    const reckless = state.engineStatus?.recklessEngine;
    if (!reckless?.path) return;
    stopAnalysisStream();
    clearAnalysisCache();
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enginePath: reckless.path })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Wechsel zu Reckless fehlgeschlagen');
      state.engineStatus = {
        ...state.engineStatus,
        ready: true,
        engineName: data.engineName || reckless.name,
        enginePath: data.enginePath || reckless.path,
        supportsMultiPV: data.supportsMultiPV,
        supportsWDL: data.supportsWDL,
        supportsLimitStrength: data.supportsLimitStrength,
        supportsSyzygy: data.supportsSyzygy,
        supportsClearHash: data.supportsClearHash,
        error: null
      };
      if (el.selectEngine) el.selectEngine.value = data.enginePath || reckless.path;
      updateStatusPill();
      renderPurePanel();
      showToast(`⚡ Engine gewechselt: ${data.engineName || reckless.name}`);
      if (state.mode !== 'trainer' && !state.chess.isGameOver()) {
        startAnalysisStream({ force: true });
      }
    } catch (err) {
      showToast(err.message);
    }
  });
}

if (el.btnPureClearHash) {
  el.btnPureClearHash.addEventListener('click', async () => {
    const shouldResume = state.mode === 'pure' && !state.analysisPaused;
    stopAnalysisStream();
    clearAnalysisCache();
    try {
      const res = await fetch('/api/clear-hash', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Hash-Reset fehlgeschlagen');
      showToast(`Hash geleert (${data.method || 'OK'})`);
      if (shouldResume && !state.chess.isGameOver()) {
        startAnalysisStream({ force: true });
      }
    } catch (err) {
      showToast(err.message);
    }
  });
}

if (el.btnPureToggle) {
  el.btnPureToggle.addEventListener('click', () => {
    if (state.streaming) {
      state.analysisPaused = true;
      stopAnalysisStream();
      renderPurePanel();
      renderVerdict();
      updateStatusPill();
    } else {
      state.analysisPaused = false;
      startAnalysisStream({ force: true });
    }
  });
}

if (el.btnPureApply) {
  el.btnPureApply.addEventListener('click', () => {
    if (!state.analysis) return;
    executeMoveObject(
      { from: state.analysis.from, to: state.analysis.to, promotion: state.analysis.promotion || undefined },
      { fromEngine: true, brilliantFlag: false }
    );
  });
}

if (Array.isArray(el.pureTargetBtns)) {
  for (const btn of el.pureTargetBtns) {
    btn.addEventListener('click', () => {
      const target = btn.dataset.target;
      if (target === 'inf') {
        state.pureInfinite = true;
      } else {
        state.pureInfinite = false;
        state.pureDepth = Math.max(6, Math.min(50, parseInt(target, 10) || 32));
      }
      state.analysisPaused = false;
      persistSettings();
      renderPurePanel();
      if (state.mode === 'pure' && !state.chess.isGameOver()) {
        startAnalysisStream({ force: true });
      }
    });
  }
}

if (Array.isArray(el.purePvBtns)) {
  for (const btn of el.purePvBtns) {
    btn.addEventListener('click', () => {
      state.pureMultiPV = Math.max(1, Math.min(3, parseInt(btn.dataset.pv, 10) || 1));
      state.analysisPaused = false;
      persistSettings();
      renderPurePanel();
      if (state.mode === 'pure' && !state.chess.isGameOver()) {
        startAnalysisStream({ force: true });
      }
    });
  }
}

if (el.btnPureLoadFen) {
  el.btnPureLoadFen.addEventListener('click', () => {
    const fen = el.pureFenInput?.value.trim();
    if (fen) startNewGame(fen);
  });
}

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

function applyPlayStyle(nextStyle, { triggerSearch = true, toast = false } = {}) {
  const normalized = nextStyle === 'tal' ? 'brilliant' : nextStyle;
  if (!PLAY_MODE_META[normalized]) return;
  state.style = normalized;
  if (normalized !== 'architect') {
    state.lastNonArchStyle = normalized;
  }
  state.architectMode = normalized === 'architect';
  renderModePicker();
  persistSettings();
  if (toast) {
    const meta = PLAY_MODE_META[normalized];
    showToast(`Modus: ${meta.label} (${meta.limitLabel})`);
  }
  if (triggerSearch && state.mode !== 'trainer' && !state.busy && !state.chess.isGameOver()) {
    fetchBookMoves();
    startAnalysisStream({ force: true });
  }
}

if (Array.isArray(el.modePills)) {
  for (const btn of el.modePills) {
    btn.addEventListener('click', () => {
      applyPlayStyle(btn.dataset.style, { triggerSearch: true, toast: true });
    });
  }
}

if (el.btnArchitect) {
  el.btnArchitect.addEventListener('click', () => {
    const next = state.style === 'architect' ? (state.lastNonArchStyle || 'brilliant') : 'architect';
    applyPlayStyle(next, { triggerSearch: true, toast: true });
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
  else startNewGame(getPlayStartFen().fen);
});

el.btnUndo.addEventListener('click', () => {
  if (state.busy || state.viewPly === 0 || state.editorActive) return;
  const steps = state.mode === 'play' && state.engineAutoPlay && state.chess.turn() === state.playerColor && state.viewPly >= 2 ? 2 : 1;
  state.moves = state.moves.slice(0, Math.max(0, state.viewPly - steps));
  state.viewPly = state.moves.length;
  pruneLiveEvalAfterPly(state.moves.length);
  syncChessToViewPly();
  state.reviewSummary = null;
  state.reviewByPly.clear();
  state.analysis = null;
  state.threatMove = null;
  resetBrainState();
  clearSelection();
  stopAnalysisStream();
  renderAll();
  persistGameState();
  if (state.mode === 'play' && state.handAndBrain && isHumanTurn()) refreshBrainCall();
  if (isAnalysisView() || (state.mode === 'play' && state.showHintArrows && isHumanTurn())) startAnalysisStream();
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

// Zeitreise, Auto-Replay & Chart
function stopAutoplay() {
  if (state.autoplayTimer) {
    clearInterval(state.autoplayTimer);
    state.autoplayTimer = null;
  }
  if (el.btnNavAutoplay) {
    el.btnNavAutoplay.textContent = '▶';
    el.btnNavAutoplay.classList.remove('active');
    el.btnNavAutoplay.title = 'Auto-Replay starten/stoppen';
  }
}

function toggleAutoplay() {
  if (state.autoplayTimer) {
    stopAutoplay();
    return;
  }
  if (state.moves.length === 0) {
    showToast('Keine Züge zum Abspielen');
    return;
  }
  if (state.viewPly >= state.moves.length) {
    jumpToPly(0, { fromAutoplay: true });
  }
  const speed = Math.max(200, Number(state.autoplaySpeedMs) || 800);
  if (el.btnNavAutoplay) {
    el.btnNavAutoplay.textContent = '⏸';
    el.btnNavAutoplay.classList.add('active');
    el.btnNavAutoplay.title = 'Auto-Replay pausieren';
  }
  state.autoplayTimer = setInterval(() => {
    if (state.viewPly >= state.moves.length) {
      stopAutoplay();
      return;
    }
    jumpToPly(state.viewPly + 1, { fromAutoplay: true });
    if (state.viewPly >= state.moves.length) {
      stopAutoplay();
    }
  }, speed);
}

el.btnNavStart.addEventListener('click', () => { stopAutoplay(); jumpToPly(0); });
el.btnNavPrev.addEventListener('click', () => { stopAutoplay(); jumpToPly(state.viewPly - 1); });
el.btnNavAutoplay?.addEventListener('click', toggleAutoplay);
el.selectAutoplaySpeed?.addEventListener('change', () => {
  state.autoplaySpeedMs = Math.max(200, parseInt(el.selectAutoplaySpeed.value, 10) || 800);
  if (state.autoplayTimer) {
    stopAutoplay();
    toggleAutoplay();
  }
});
el.btnNavNext.addEventListener('click', () => { stopAutoplay(); jumpToPly(state.viewPly + 1); });
el.btnNavEnd.addEventListener('click', () => { stopAutoplay(); jumpToPly(state.moves.length); });

el.evalChart.addEventListener('click', (e) => {
  if (state.moves.length === 0) return;
  stopAutoplay();
  const rect = el.evalChart.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  jumpToPly(Math.round(ratio * state.moves.length));
});

el.evalChart.addEventListener('mousemove', (e) => {
  if (!el.evalChartTooltip || state.moves.length === 0) return;
  const rect = el.evalChart.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const ply = Math.round(ratio * state.moves.length);
  const rev = state.reviewByPly.get(ply);
  const ev = rev
    ? { scoreType: rev.mateWhite !== null ? 'mate' : 'cp', scoreWhite: rev.scoreWhite, mateWhite: rev.mateWhite }
    : state.evalHistory.get(ply);
  const mv = ply > 0 ? state.moves[ply - 1] : null;
  const scoreTxt = ev ? formatWhiteScore(ev.scoreType, ev.scoreWhite, ev.mateWhite) : '–';
  const symTxt = rev?.classification?.symbol ? ` ${rev.classification.symbol}` : '';
  const moveTxt = mv ? `${Math.ceil(ply / 2)}.${ply % 2 === 0 ? '..' : ''} ${mv.sanDe}${symTxt}` : 'Start';
  el.evalChartTooltip.textContent = `${moveTxt} · ${scoreTxt}`;
  const leftPx = Math.max(6, Math.min(rect.width - 135, e.clientX - rect.left - 40));
  el.evalChartTooltip.style.left = `${leftPx}px`;
  el.evalChartTooltip.hidden = false;
});
el.evalChart.addEventListener('mouseleave', () => {
  if (el.evalChartTooltip) el.evalChartTooltip.hidden = true;
});

// v3.8 Chess.com-Style Sub-Tabs, Coach, Show Moves & Retry a Mistake
if (el.subtabReview) {
  el.subtabReview.addEventListener('click', () => {
    state.analyzeSubtab = 'review';
    renderAnalyzeSubtabs();
  });
}
if (el.subtabAnalysis) {
  el.subtabAnalysis.addEventListener('click', () => {
    state.analyzeSubtab = 'analysis';
    renderAnalyzeSubtabs();
  });
}

function applyShowMovesBoard() {
  const sm = state.showMoves;
  if (!sm) return;
  const replay = new Chess(sm.fenStart);
  for (let i = 0; i < sm.stepIdx && i < sm.lineUci.length; i++) {
    const u = sm.lineUci[i];
    if (!u || u.length < 4) break;
    replay.move({ from: u.slice(0, 2), to: u.slice(2, 4), ...(u[4] ? { promotion: u[4] } : {}) });
  }
  state.chess = replay;
  clearSelection();
  renderBoard();
  renderOverlay();
  renderCoachCard();
}

function startShowMoves(rev) {
  const cls = rev?.classification;
  if (!cls) return;
  stopAnalysisStream();
  const useBest = Array.isArray(cls.bestPvUci) && cls.bestPvUci.length > 0 && rev.fenBefore;
  const lineUci = useBest ? cls.bestPvUci : (cls.refutationPvUci || []);
  const lineSan = useBest ? (cls.bestPvSan || []) : (cls.refutationPvSan || []);
  const fenStart = useBest ? rev.fenBefore : rev.fenAfter;
  if (!fenStart || lineUci.length === 0) return;
  state.retryMode = null;
  state.showMoves = {
    returnPly: state.viewPly,
    fenStart,
    lineUci: [...lineUci],
    lineSan: [...lineSan],
    stepIdx: 1,
    label: useBest ? 'Beste Fortsetzung' : 'Widerlegung'
  };
  applyShowMovesBoard();
}

function stepShowMoves(delta) {
  const sm = state.showMoves;
  if (!sm) return;
  const next = Math.max(0, Math.min(sm.lineUci.length, sm.stepIdx + delta));
  if (next === sm.stepIdx) return;
  sm.stepIdx = next;
  applyShowMovesBoard();
}

function exitShowMoves() {
  if (!state.showMoves) return;
  const target = state.showMoves.returnPly;
  state.showMoves = null;
  state.viewPly = target;
  syncChessToViewPly();
  renderAll();
}

function startRetryMistake(ply) {
  const rev = state.reviewByPly.get(ply);
  const cls = rev?.classification;
  if (!rev || !cls || !rev.fenBefore || !cls.bestMove) return;
  stopAnalysisStream();
  state.showMoves = null;
  const allowed = new Set([cls.bestMove.toLowerCase()]);
  const cands = rev.bestAnalysis?.candidates || [];
  const topCp = cands[0]?.scoreType === 'cp' ? (cands[0].cp ?? cands[0].score ?? 0) : null;
  if (topCp !== null) {
    for (const c of cands) {
      if (c.scoreType === 'cp' && (topCp - (c.cp ?? c.score ?? 0)) <= 25) {
        allowed.add(c.move.toLowerCase());
      }
    }
  }
  state.retryMode = {
    ply,
    fenBefore: rev.fenBefore,
    bestMove: cls.bestMove.toLowerCase(),
    bestSan: cls.bestSan || '',
    allowedMoves: [...allowed],
    hintShown: false,
    solved: false,
    attempts: 0
  };
  state.chess = new Chess(rev.fenBefore);
  clearSelection();
  renderBoard();
  renderOverlay();
  renderCoachCard();
}

function handleRetryMove(from, to, promotion) {
  const rm = state.retryMode;
  if (!rm || rm.solved) return false;
  const uci = `${from}${to}${promotion || ''}`.toLowerCase();
  if (rm.allowedMoves.includes(uci)) {
    const moveObj = state.chess.move({ from, to, ...(promotion ? { promotion } : {}) });
    if (!moveObj) return false;
    rm.solved = true;
    playSound('brilliant');
    showToast(`Stark! ${formatSanDe(moveObj.san)} ist richtig.`);
    renderBoard({ from, to });
    renderOverlay();
    renderCoachCard();
    return true;
  }
  rm.attempts += 1;
  playSound('illegal');
  showToast('Nicht der beste Zug — versuch es nochmal!');
  renderCoachCard();
  return false;
}

function exitRetryMistake() {
  if (!state.retryMode) return;
  const target = state.retryMode.ply;
  state.retryMode = null;
  state.viewPly = target;
  syncChessToViewPly();
  renderAll();
}

if (el.btnCoachShow) {
  el.btnCoachShow.addEventListener('click', () => {
    const rev = state.reviewByPly.get(state.viewPly);
    if (rev) startShowMoves(rev);
  });
}
if (el.btnShowPrev) el.btnShowPrev.addEventListener('click', () => stepShowMoves(-1));
if (el.btnShowNext) el.btnShowNext.addEventListener('click', () => stepShowMoves(1));
if (el.btnShowExit) el.btnShowExit.addEventListener('click', () => exitShowMoves());

if (el.btnCoachRetry) {
  el.btnCoachRetry.addEventListener('click', () => startRetryMistake(state.viewPly));
}
if (el.btnRetryHint) {
  el.btnRetryHint.addEventListener('click', () => {
    if (!state.retryMode) return;
    state.retryMode.hintShown = true;
    renderOverlay();
    renderCoachCard();
  });
}
if (el.btnRetrySolution) {
  el.btnRetrySolution.addEventListener('click', () => {
    if (!state.retryMode) return;
    state.retryMode.solved = true;
    renderOverlay();
    renderCoachCard();
  });
}
if (el.btnRetryCancel) el.btnRetryCancel.addEventListener('click', () => exitRetryMistake());

if (el.btnCoachNext) {
  el.btnCoachNext.addEventListener('click', () => {
    if (state.viewPly < state.moves.length) {
      jumpToPly(state.viewPly + 1);
    }
  });
}
if (el.btnStartGuided) {
  el.btnStartGuided.addEventListener('click', () => {
    const kms = state.reviewSummary?.keyMoments || [];
    if (kms.length > 0) {
      const next = kms.find((k) => k.ply > state.viewPly) || kms[0];
      jumpToPly(next.ply);
    } else if (state.moves.length > 0) {
      jumpToPly(1);
    }
  });
}

// Copy / Import (inkl. [FEN "..."] Header in PGNs)
el.btnCopyFen.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(state.chess.fen()); showToast('FEN kopiert'); } catch { showToast('Kopieren fehlgeschlagen'); }
});
el.btnCopyPgn.addEventListener('click', async () => {
  try {
    const pgn = buildAnnotatedPgn({ baseFen: state.baseFen, moves: state.moves, reviewByPly: state.reviewByPly });
    await navigator.clipboard.writeText(pgn || '*');
    showToast('Kommentiertes PGN kopiert');
  } catch { showToast('Kopieren fehlgeschlagen'); }
});
el.btnDownloadPgn?.addEventListener('click', () => {
  try {
    const pgn = buildAnnotatedPgn({ baseFen: state.baseFen, moves: state.moves, reviewByPly: state.reviewByPly });
    downloadPgnFile(pgn, `brilliant-chess-${new Date().toISOString().slice(0, 10)}.pgn`);
    showToast('.pgn heruntergeladen');
  } catch { showToast('Download fehlgeschlagen'); }
});
el.btnToggleIo.addEventListener('click', () => {
  const next = !el.ioDrawer.hidden;
  el.ioDrawer.hidden = next;
  el.btnToggleIo.setAttribute('aria-expanded', String(!next));
});
el.btnOpenLichess?.addEventListener('click', () => {
  const fen = state.chess.fen();
  const url = `https://lichess.org/analysis/${encodeURIComponent(fen).replace(/%20/g, '_').replace(/%2F/gi, '/')}`;
  window.open(url, '_blank', 'noopener,noreferrer');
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

  stopAutoplay();
  stopAnalysisStream();
  resetLiveEval();
  stopClock();
  state.gameId = `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  state.lastArchivedGameId = null;
  state.lastArchivedSource = null;
  state.lastArchivedModels = { w: null, b: null };
  state.recordedPersonalBrilliants = 0;
  state.recordedArenaBrilliants = { w: 0, b: 0 };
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
  } else if (isAnalysisView() || (state.mode === 'play' && state.showHintArrows && isHumanTurn())) {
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
if (el.settingSacrificeProbe) el.settingSacrificeProbe.addEventListener('change', onSettingChange);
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

const openSettingsModal = () => {
  if (!el.settingsModal) return;
  el.settingsModal.hidden = false;
  loadEngineManager();
};
const closeSettingsModal = () => {
  if (!el.settingsModal) return;
  el.settingsModal.hidden = true;
};
el.btnOpenSettings?.addEventListener('click', openSettingsModal);
el.btnSettingsSummaryOpen?.addEventListener('click', openSettingsModal);
el.btnCloseSettings?.addEventListener('click', closeSettingsModal);
el.settingsModal?.addEventListener('click', (e) => {
  if (e.target === el.settingsModal) closeSettingsModal();
});

const closeModelsModal = () => {
  if (!el.modelsModal) return;
  el.modelsModal.hidden = true;
};
const openModelsModal = () => {
  if (!el.modelsModal) return;
  renderModelsCatalog({
    onSelectMode: (id) => {
      applyPlayStyle(id, { triggerSearch: true, toast: true });
      closeModelsModal();
    }
  });
  el.modelsModal.hidden = false;
};
el.btnOpenModels?.addEventListener('click', openModelsModal);
el.btnArenaModels?.addEventListener('click', openModelsModal);
el.btnOpenEngineStore?.addEventListener('click', openSettingsModal);
el.btnCloseModels?.addEventListener('click', closeModelsModal);
el.modelsModal?.addEventListener('click', (e) => {
  if (e.target === el.modelsModal) closeModelsModal();
});

el.settingCompactArrows?.addEventListener('change', () => {
  state.compactArrows = Boolean(el.settingCompactArrows.checked);
  persistSettings();
  renderOverlay();
  renderSettingsSummary();
});
el.settingEstWdl?.addEventListener('change', () => {
  state.estimatedWdl = Boolean(el.settingEstWdl.checked);
  persistSettings();
  renderVerdict();
});
el.settingAutoQueen?.addEventListener('change', () => {
  state.autoQueen = Boolean(el.settingAutoQueen.checked);
  persistSettings();
});
el.settingAutoLiveEval?.addEventListener('change', () => {
  state.autoLiveEval = Boolean(el.settingAutoLiveEval.checked);
  if (!state.autoLiveEval) resetLiveEval();
  persistSettings();
  if (state.chess.isGameOver() || state.clock.flagged) renderGameOverOverlay();
});
el.selectPieceSet?.addEventListener('change', () => {
  state.pieceSet = setPieceSet(el.selectPieceSet.value || 'neo');
  persistSettings();
  renderBoard();
  renderArenaMultiBoard();
});
el.btnRunBenchmark?.addEventListener('click', async () => {
  if (!el.btnRunBenchmark || !el.benchResult) return;
  el.btnRunBenchmark.disabled = true;
  el.benchResult.textContent = 'Läuft (3 Stellungen · T12)…';
  stopAnalysisStream();
  try {
    const res = await fetch('/api/benchmark', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ depth: 12 })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      el.benchResult.textContent = `Fehler: ${data.error || res.status}`;
    } else {
      const npsPart = data.avgNps ? `${Math.round(data.avgNps / 1000)} kN/s · ` : '';
      el.benchResult.textContent = `${npsPart}${data.avgMs} ms/Stellung · ${data.totalMs} ms gesamt`;
    }
  } catch (err) {
    el.benchResult.textContent = `Fehler: ${err.message}`;
  } finally {
    el.btnRunBenchmark.disabled = false;
    if (isAnalysisView() && !state.analysisPaused && !state.chess.isGameOver()) {
      startAnalysisStream();
    }
  }
});
el.selectReviewSpeed?.addEventListener('change', () => {
  state.reviewSpeed = el.selectReviewSpeed.value || 'standard';
  persistSettings();
});

// Chess960 Button
el.btnChess960?.addEventListener('click', () => {
  const pos = generateChess960Fen();
  startNewGame(pos.fen);
  showToast(`🎲 Chess960 Stellung #${pos.id} (${pos.backRank})`);
});

// Game-Over Overlay Buttons
el.btnGameoverClose?.addEventListener('click', () => {
  state.gameoverDismissed = true;
  if (el.gameoverOverlay) el.gameoverOverlay.hidden = true;
});
el.btnGameoverRematch?.addEventListener('click', () => {
  startNewGame(START_FEN);
});
el.btnGameoverReview?.addEventListener('click', () => {
  state.gameoverDismissed = true;
  if (el.gameoverOverlay) el.gameoverOverlay.hidden = true;
  state.analyzeSubtab = 'review';
  setMode('analyze');
  if (state.moves.length > 0 && state.reviewByPly.size < state.moves.length) {
    runGameReview();
  } else {
    renderAll();
  }
});

// Review → Puzzle speichern
el.btnCoachToPuzzle?.addEventListener('click', () => {
  const rev = state.reviewByPly.get(state.viewPly);
  if (!rev?.fenBefore || !rev?.classification) return;
  const cls = rev.classification;
  const sol = cls.bestMove || rev.move;
  if (!sol || sol.length < 4) return;
  const pvUci = Array.isArray(cls.bestPvUci) && cls.bestPvUci.length > 0 ? cls.bestPvUci.slice(0, 5) : [sol];
  const entry = {
    id: `rev-${Date.now()}`,
    title: `Review Zug ${Math.ceil(rev.ply / 2)}: ${formatSanDe(cls.bestSan || rev.san)}`,
    player: 'Aus eigener Partie',
    motif: cls.label || 'Taktik',
    fen: rev.fenBefore,
    pvUci,
    solutionUci: sol,
    hintPieceSquare: sol.slice(0, 2),
    hintText: cls.coachText || `Finde den stärksten Zug (${formatSanDe(cls.bestSan || '')})!`
  };
  state.savedBrilliants.push(entry);
  saveJsonStorage(SAVED_BRILLIANTS_KEY, state.savedBrilliants);
  showToast('Zum Brillant-Trainer hinzugefügt!');
});

// Trainer-Kategorien & Endspiel-Drill starten
if (Array.isArray(el.trainerCatBtns)) {
  for (const btn of el.trainerCatBtns) {
    btn.addEventListener('click', () => {
      state.trainerCategory = btn.dataset.cat || 'brilliant';
      state.trainerIdx = 0;
      loadTrainerPuzzle(0);
    });
  }
}
el.btnTrainerPlayEndgame?.addEventListener('click', () => {
  const p = getCurrentPuzzle();
  if (!p?.fen) return;
  state.engineAutoPlay = true;
  state.playerColor = p.side || 'w';
  state.orientation = state.playerColor;
  applyPlayStyle('pure', { triggerSearch: false, toast: false });
  setMode('play');
  startNewGame(p.fen);
  showToast(`Endspiel gegen Reckless Max: ${p.title}`);
});

// Partien-Archiv & Arena-Leaderboard Modal
const closeArchiveModal = () => {
  if (el.archiveModal) el.archiveModal.hidden = true;
};
const loadArchivedGame = (game, autoReview = false) => {
  if (!game || !Array.isArray(game.moves)) return;
  closeArchiveModal();
  stopAutoplay();
  stopArena();
  stopAnalysisStream();
  resetLiveEval();
  stopClock();
  state.gameId = `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  state.lastArchivedGameId = game.id || null;
  state.lastArchivedSource = game.source || null;
  state.lastArchivedModels = { w: game.whiteModel || null, b: game.blackModel || null };
  state.recordedPersonalBrilliants = game.source === 'play' ? (game.brilliants || 0) : 0;
  state.recordedArenaBrilliants = { w: game.whiteBrilliants || 0, b: game.blackBrilliants || 0 };
  state.baseFen = game.baseFen || START_FEN;
  state.moves = [...game.moves];
  state.variations = [];
  state.activeVariationIdx = 0;
  state.mainlineSnapshot = null;
  state.viewPly = state.moves.length;
  syncChessToViewPly();
  state.reviewSummary = null;
  state.reviewByPly.clear();
  state.evalHistory.clear();
  state.displayedEval = null;
  state.analysis = null;
  state.gameoverDismissed = true;
  setMode('analyze');
  renderAll();
  if (autoReview && state.moves.length > 0) runGameReview();
};
const handleBackupImported = () => {
  state.customModels = loadJsonStorage(CUSTOM_MODELS_KEY, []);
  state.savedBrilliants = loadJsonStorage(SAVED_BRILLIANTS_KEY, []);
  state.trainerSolvedIds = loadJsonStorage(TRAINER_SOLVED_KEY, []);
  state.trainerStreak = Number(loadJsonStorage(TRAINER_STREAK_KEY, 0)) || 0;
  renderCustomModelPillsAndList();
  populateArenaModelSelects();
  refreshTournamentRoster();
  renderModePicker();
  renderTrainerPanel();
  renderAll();
};
const loadArchivedGameById = (id) => {
  if (!id) return false;
  const g = loadArchive().find((entry) => entry.id === id);
  if (!g) return false;
  loadArchivedGame(g, false);
  return true;
};
const getArchiveCallbacks = () => ({
  onLoadGame: (g) => loadArchivedGame(g, false),
  onReviewGame: (g) => loadArchivedGame(g, true),
  onBackupImported: handleBackupImported
});
const openArchiveModal = (tab = 'games') => {
  if (!el.archiveModal) return;
  state.archiveTab = tab;
  renderArchiveModal(getArchiveCallbacks());
  el.archiveModal.hidden = false;
};
el.btnOpenArchive?.addEventListener('click', () => openArchiveModal('games'));
el.btnCloseArchive?.addEventListener('click', closeArchiveModal);
el.archiveModal?.addEventListener('click', (e) => {
  if (e.target === el.archiveModal) closeArchiveModal();
});
el.archiveTabGames?.addEventListener('click', () => {
  state.archiveTab = 'games';
  renderArchiveModal(getArchiveCallbacks());
});
el.archiveTabStats?.addEventListener('click', () => {
  state.archiveTab = 'stats';
  renderArchiveModal(getArchiveCallbacks());
});
el.archiveTabTournaments?.addEventListener('click', () => {
  state.archiveTab = 'tournaments';
  renderArchiveModal(getArchiveCallbacks());
});

// Custom-Modell-Builder (inkl. Vorlagen & Bearbeiten)
const CUSTOM_MODEL_PRESETS = {
  berserker: {
    name: 'Berserker',
    accent: '#ff5252',
    maxLossCp: 55,
    weights: { sacrifice: 90, check: 80, kingWalk: -10, pawnStorm: 70, avoidTrade: 60, kingSafety: -20, equalBias: 0 }
  },
  fortress: {
    name: 'Beton-Festung',
    accent: '#78909c',
    maxLossCp: 15,
    weights: { sacrifice: -30, check: -10, kingWalk: -40, pawnStorm: -10, avoidTrade: -30, kingSafety: 95, equalBias: 85 }
  },
  chaosking: {
    name: 'Chaos-König',
    accent: '#ffd54f',
    maxLossCp: 120,
    weights: { sacrifice: 75, check: 50, kingWalk: 100, pawnStorm: 40, avoidTrade: 50, kingSafety: -40, equalBias: 0 }
  },
  sacmadness: {
    name: 'Opfer-Wahn',
    accent: '#ff4081',
    maxLossCp: 90,
    weights: { sacrifice: 100, check: 65, kingWalk: 0, pawnStorm: 55, avoidTrade: 40, kingSafety: -10, equalBias: 0 }
  }
};

function populateCustomModelForm(prof, editId = '') {
  if (!el.customModelForm || !prof) return;
  const nameEl = document.getElementById('cm-name');
  const accentEl = document.getElementById('cm-accent');
  const maxEl = document.getElementById('cm-maxloss');
  if (nameEl) nameEl.value = prof.name || '';
  if (accentEl) accentEl.value = prof.accent || '#ec407a';
  if (maxEl) maxEl.value = String(prof.maxLossCp ?? 40);
  if (el.cmEditId) el.cmEditId.value = editId || '';
  if (el.btnCmCancelEdit) el.btnCmCancelEdit.hidden = !editId;
  const w = prof.weights || {};
  el.customModelForm.querySelectorAll('input[type="range"]').forEach((inp) => {
    const val = Number.isFinite(Number(w[inp.name])) ? Number(w[inp.name]) : 0;
    inp.value = String(val);
    const span = el.customModelForm.querySelector(`[data-cm-val="${inp.name}"]`);
    if (span) span.textContent = String(val);
  });
}

function renderCustomModelPillsAndList() {
  const list = Array.isArray(state.customModels) ? state.customModels : [];
  if (el.modePillsCustomWrap && el.modePillsCustom) {
    el.modePillsCustomWrap.hidden = list.length === 0;
    el.modePillsCustom.innerHTML = '';
    for (const cm of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mode-pill mode-pill-custom${state.style === 'custom' && state.activeCustomId === cm.id ? ' active' : ''}`;
      btn.dataset.customId = cm.id;
      btn.style.setProperty('--mode-accent', cm.accent || '#ec407a');
      btn.textContent = `🛠 ${cm.name}`;
      btn.title = `${cm.name} (≤ ${cm.maxLossCp ?? 35} cp)`;
      btn.addEventListener('click', () => {
        state.activeCustomId = cm.id;
        state.style = 'custom';
        state.architectMode = false;
        renderModePicker();
        persistSettings();
        showToast(`Eigenes Modell: ${cm.name}`);
        if (state.mode !== 'trainer' && !state.busy && !state.chess.isGameOver()) {
          startAnalysisStream({ force: true });
        }
      });
      el.modePillsCustom.appendChild(btn);
    }
  }
  if (el.customModelList) {
    el.customModelList.innerHTML = '';
    for (const cm of list) {
      const row = document.createElement('div');
      row.className = 'archive-row';
      const meta = document.createElement('div');
      meta.className = 'archive-meta';
      const title = document.createElement('strong');
      title.textContent = cm.name;
      title.style.color = cm.accent || '#ec407a';
      const sub = document.createElement('span');
      sub.className = 'muted-meta mono';
      sub.textContent = `≤ ${cm.maxLossCp} cp · Opfer ${cm.weights?.sacrifice ?? 0} · Schach ${cm.weights?.check ?? 0} · König ${cm.weights?.kingWalk ?? 0}`;
      meta.append(title, sub);
      const acts = document.createElement('div');
      acts.className = 'archive-actions';
      const bEdit = document.createElement('button');
      bEdit.type = 'button';
      bEdit.className = 'btn btn-secondary btn-xs';
      bEdit.textContent = '✎';
      bEdit.title = 'Modell bearbeiten';
      bEdit.addEventListener('click', () => {
        populateCustomModelForm(cm, cm.id);
        document.getElementById('cm-name')?.focus();
      });
      const bDel = document.createElement('button');
      bDel.type = 'button';
      bDel.className = 'btn btn-secondary btn-xs';
      bDel.textContent = 'Löschen';
      bDel.addEventListener('click', () => {
        state.customModels = state.customModels.filter((m) => m.id !== cm.id);
        saveJsonStorage(CUSTOM_MODELS_KEY, state.customModels);
        if (el.cmEditId?.value === cm.id) {
          el.cmEditId.value = '';
          if (el.btnCmCancelEdit) el.btnCmCancelEdit.hidden = true;
        }
        if (state.activeCustomId === cm.id) {
          state.activeCustomId = null;
          if (state.style === 'custom') state.style = 'brilliant';
        }
        renderCustomModelPillsAndList();
        populateArenaModelSelects();
        refreshTournamentRoster();
        renderModePicker();
      });
      acts.append(bEdit, bDel);
      row.append(meta, acts);
      el.customModelList.appendChild(row);
    }
  }
}

const closeCustomModelModal = () => {
  if (el.customModelModal) el.customModelModal.hidden = true;
};
const openCustomModelModal = () => {
  renderCustomModelPillsAndList();
  if (el.customModelModal) el.customModelModal.hidden = false;
};
el.btnOpenCustomModel?.addEventListener('click', openCustomModelModal);
el.btnCloseCustomModel?.addEventListener('click', closeCustomModelModal);
el.customModelModal?.addEventListener('click', (e) => {
  if (e.target === el.customModelModal) closeCustomModelModal();
});
document.querySelectorAll('[data-cm-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = CUSTOM_MODEL_PRESETS[btn.dataset.cmPreset];
    if (preset) populateCustomModelForm(preset, '');
  });
});
el.btnCmCancelEdit?.addEventListener('click', () => {
  if (el.cmEditId) el.cmEditId.value = '';
  if (el.btnCmCancelEdit) el.btnCmCancelEdit.hidden = true;
  const nameEl = document.getElementById('cm-name');
  if (nameEl) nameEl.value = '';
});
if (el.customModelForm) {
  el.customModelForm.querySelectorAll('input[type="range"]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const span = el.customModelForm.querySelector(`[data-cm-val="${inp.name}"]`);
      if (span) span.textContent = inp.value;
    });
  });
  el.customModelForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const nameEl = document.getElementById('cm-name');
    const accentEl = document.getElementById('cm-accent');
    const maxEl = document.getElementById('cm-maxloss');
    const name = (nameEl?.value || '').trim();
    if (!name) return;
    const weights = {};
    el.customModelForm.querySelectorAll('input[type="range"]').forEach((inp) => {
      weights[inp.name] = Number(inp.value) || 0;
    });
    const editId = (el.cmEditId?.value || '').trim();
    if (!Array.isArray(state.customModels)) state.customModels = [];
    const existingIdx = editId ? state.customModels.findIndex((m) => m.id === editId) : -1;
    const prof = {
      id: existingIdx >= 0 ? editId : `cm-${Date.now()}`,
      name,
      accent: accentEl?.value || '#ec407a',
      maxLossCp: Math.max(0, Math.min(250, Number(maxEl?.value) || 40)),
      weights
    };
    if (existingIdx >= 0) {
      state.customModels[existingIdx] = prof;
    } else {
      state.customModels.push(prof);
    }
    saveJsonStorage(CUSTOM_MODELS_KEY, state.customModels);
    state.activeCustomId = prof.id;
    state.style = 'custom';
    state.architectMode = false;
    if (el.cmEditId) el.cmEditId.value = '';
    if (el.btnCmCancelEdit) el.btnCmCancelEdit.hidden = true;
    if (nameEl) nameEl.value = '';
    renderCustomModelPillsAndList();
    populateArenaModelSelects();
    refreshTournamentRoster();
    renderModePicker();
    closeCustomModelModal();
    showToast(existingIdx >= 0 ? `Eigenes Modell „${prof.name}“ aktualisiert!` : `Eigenes Modell „${prof.name}“ gespeichert!`);
  });
}

// Tastenkürzel-Hilfe Modal
const closeShortcutsModal = () => {
  if (el.shortcutsModal) el.shortcutsModal.hidden = true;
};
const openShortcutsModal = () => {
  if (el.shortcutsModal) el.shortcutsModal.hidden = false;
};
el.btnOpenShortcuts?.addEventListener('click', openShortcutsModal);
el.btnCloseShortcuts?.addEventListener('click', closeShortcutsModal);
el.shortcutsModal?.addEventListener('click', (e) => {
  if (e.target === el.shortcutsModal) closeShortcutsModal();
});

// v9.0: Live-Modi, Daily Challenge & Engine-Manager Event-Bindings
el.btnBlindfold?.addEventListener('click', toggleBlindfold);
el.btnBlindfoldPeek?.addEventListener('click', () => {
  if (!state.blindfold) return;
  state.blindfoldPeeking = true;
  renderBoard();
  clearTimeout(blindfoldPeekTimer);
  blindfoldPeekTimer = setTimeout(() => {
    state.blindfoldPeeking = false;
    renderBoard();
  }, 1800);
});
el.btnHandBrain?.addEventListener('click', () => {
  state.handAndBrain = !state.handAndBrain;
  el.btnHandBrain.classList.toggle('active', state.handAndBrain);
  el.btnHandBrain.setAttribute('aria-pressed', String(state.handAndBrain));
  resetBrainState();
  if (state.handAndBrain) {
    showToast('🧠 Hand & Brain aktiv — Engine nennt die Figurart!');
    refreshBrainCall();
  } else {
    showToast('Hand & Brain beendet');
  }
  renderBoard();
});
el.selectHandicap?.addEventListener('change', () => {
  state.handicap = el.selectHandicap.value || 'none';
  if (state.mode === 'play') {
    const info = getPlayStartFen();
    startNewGame(info.fen);
    showToast(info.id === 'none' ? 'Standard-Startstellung geladen' : `Handicap aktiv: ${info.label}`);
  }
});
el.btnDailyChallenge?.addEventListener('click', () => loadDailyChallenge());
el.btnRescanEngines?.addEventListener('click', async () => {
  el.btnRescanEngines.disabled = true;
  try {
    const res = await fetch('/api/engines/rescan', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'Rescan fehlgeschlagen');
    state.availableEngines = Array.isArray(data.availableEngines) ? data.availableEngines : [];
    state.installedEngineModels = Array.isArray(data.installedEngineModels) ? data.installedEngineModels : [];
    if (el.selectEngine) {
      if (state.availableEngines.length > 1) {
        el.selectEngine.innerHTML = '';
        for (const eng of state.availableEngines) {
          const opt = document.createElement('option');
          opt.value = eng.path;
          opt.textContent = eng.name;
          if (eng.path === data.activeEngine) opt.selected = true;
          el.selectEngine.appendChild(opt);
        }
        el.selectEngine.hidden = false;
      } else {
        el.selectEngine.hidden = true;
      }
    }
    populateArenaEngineSelects();
    refreshTournamentRoster();
    await loadEngineManager();
    showToast(`🔄 ${data.count} lokale Engine${data.count === 1 ? '' : 's'} gefunden`);
  } catch (err) {
    showToast(err.message);
  } finally {
    el.btnRescanEngines.disabled = false;
  }
});

// Command Palette (Strg+K)
el.btnOpenCommand?.addEventListener('click', openCommandPalette);
initCommandPalette({
  getActions: () => {
    const actions = [
      { id: 'mode-play', group: 'Modus', label: 'Spielen', sub: 'Gegen Engine oder frei spielen', accent: '#81b64c', run: () => setMode('play') },
      { id: 'mode-analyze', group: 'Modus', label: 'Analyse-Labor', sub: 'Game Review, Coach & Import', accent: '#5c8bb0', run: () => setMode('analyze') },
      { id: 'mode-pure', group: 'Modus', label: '⚡ Reckless Max', sub: '100% Raw-Analyse (MultiPV 1)', accent: '#ff7a18', shortcut: 'R', run: () => setMode('pure') },
      { id: 'mode-arena', group: 'Modus', label: '⚔️ Arena', sub: 'Modell vs. Modell & Turniere', accent: '#ff4d94', run: () => setMode('arena') },
      { id: 'mode-trainer', group: 'Modus', label: 'Brillant-Trainer', sub: '!!-Aufgaben, Endspiele & Eröffnungen', accent: '#1baca6', run: () => setMode('trainer') },
      { id: 'act-engine-installer', group: 'v10.0', label: '⬇ Engine-Installer (Stockfish 15–19, Leela & Co.)', sub: '1-Klick-Installation echter UCI-Binaries in engines/', accent: '#4caf50', run: openSettingsModal },
      { id: 'act-weakness', group: 'v9.0', label: '🎯 Schwächen-Scanner öffnen', sub: 'Persönliche Schwachstellen & Eröffnungen analysieren', accent: '#ff1744', run: openWeaknessModal },
      { id: 'act-nemesis-play', group: 'v9.0', label: '⚔️ Gegen Nemesis spielen', sub: 'KI spielt gezielt gegen deine Schwachstellen', accent: '#ff1744', run: () => { setMode('play'); state.engineAutoPlay = true; applyPlayStyle('nemesis', { triggerSearch: false, toast: false }); startNewGame(getPlayStartFen().fen); showToast('🎯 Du spielst jetzt gegen Nemesis!'); } },
      { id: 'act-blindfold', group: 'v9.0', label: '🙈 Blindschach umschalten', sub: 'Figuren im Spielmodus aus-/einblenden', accent: '#b366ff', shortcut: 'B', run: () => { setMode('play'); toggleBlindfold(); } },
      { id: 'act-hand-brain', group: 'v9.0', label: '🧠 Hand & Brain umschalten', sub: 'Engine nennt die Figurart, du ziehst', accent: '#b366ff', run: () => { setMode('play'); el.btnHandBrain?.click(); } },
      { id: 'act-daily', group: 'v9.0', label: '📅 Tages-Rätsel starten', sub: 'Heutiges deterministisches Rätsel & Serie', accent: '#ffd54f', run: () => { setMode('trainer'); loadDailyChallenge(); } },
      { id: 'act-engines', group: 'v9.0', label: '🤖 Engine-Manager öffnen', sub: 'Lokale Engines scannen, wechseln & Downloads', accent: '#4fc3f7', run: openSettingsModal },
      { id: 'act-new', group: 'Aktion', label: 'Neues Spiel', sub: 'Startstellung laden', accent: '#81b64c', run: () => startNewGame(getPlayStartFen().fen) },
      { id: 'act-960', group: 'Aktion', label: '🎲 Chess960', sub: 'Zufällige Fischer-Random-Stellung', accent: '#b366ff', run: () => el.btnChess960?.click() },
      { id: 'act-review', group: 'Aktion', label: 'Partie auswerten', sub: 'Chess.com-Style Game Review starten', accent: '#1baca6', run: () => { setMode('analyze'); runGameReview(); } },
      { id: 'act-tourn', group: 'Aktion', label: '🏆 Turnier-Manager', sub: 'Schweizer System, Liga, K.O., KOTH, Gauntlet', accent: '#ffd54f', shortcut: 'T', run: () => { setMode('arena'); openTournamentModal('auto'); } },
      { id: 'act-archive', group: 'Aktion', label: '📚 Archiv & Statistiken', sub: 'Partien, Arena-Tabelle, Turniere & Backup', accent: '#5c8bb0', run: () => openArchiveModal('games') },
      { id: 'act-custom', group: 'Aktion', label: '🛠 Eigenes Modell bauen', sub: 'Eigene Gewichte & Vorlagen', accent: '#ec407a', run: openCustomModelModal },
      { id: 'act-bench', group: 'Aktion', label: '⚡ Engine-Benchmark', sub: '3 Stellungen auf Tiefe 12 testen', accent: '#ff7a18', run: () => { openSettingsModal(); el.btnRunBenchmark?.click(); } },
      { id: 'act-settings', group: 'Aktion', label: '⚙ Parameter', sub: 'Tiefe, MultiPV, Threads, Hash & Syzygy', accent: '#90a4ae', run: openSettingsModal },
      { id: 'act-shortcuts', group: 'Aktion', label: '⌨ Tastenkürzel', sub: 'Alle Shortcuts anzeigen', accent: '#90a4ae', shortcut: '?', run: openShortcutsModal },
      { id: 'act-flip', group: 'Aktion', label: 'Brett drehen', sub: 'Perspektive wechseln', accent: '#81b64c', shortcut: 'F', run: () => el.btnFlip?.click() },
      { id: 'act-autoplay', group: 'Aktion', label: 'Auto-Replay', sub: 'Aktuelle Partie automatisch abspielen', accent: '#26c2ba', run: toggleAutoplay }
    ];
    for (const m of Object.values(PLAY_MODE_META)) {
      actions.push({
        id: `model-${m.id}`,
        group: 'Modell',
        label: m.label,
        sub: `${m.limitLabel} · ${m.description}`,
        accent: m.accent,
        keywords: m.group,
        run: () => {
          if (m.id === 'pure') {
            setMode('pure');
            return;
          }
          if (state.mode === 'pure') setMode('analyze');
          else if (state.mode === 'trainer' || state.mode === 'arena') setMode('play');
          applyPlayStyle(m.id, { triggerSearch: true, toast: true });
        }
      });
    }
    for (const cm of (Array.isArray(state.customModels) ? state.customModels : [])) {
      actions.push({
        id: `custom-${cm.id}`,
        group: 'Eigenes Modell',
        label: `🛠 ${cm.name}`,
        sub: `≤ ${cm.maxLossCp ?? 35} cp`,
        accent: cm.accent || '#ec407a',
        run: () => {
          if (state.mode === 'pure') setMode('analyze');
          else if (state.mode === 'trainer' || state.mode === 'arena') setMode('play');
          state.activeCustomId = cm.id;
          state.style = 'custom';
          state.architectMode = false;
          renderModePicker();
          persistSettings();
          showToast(`Eigenes Modell: ${cm.name}`);
          if (!state.busy && !state.chess.isGameOver()) {
            startAnalysisStream({ force: true });
          }
        }
      });
    }
    return actions;
  }
});

// Tastenkürzel (ausgelagert in ./js/shortcuts.js)
initShortcuts({
  jumpToPly,
  setMode,
  exitRetryMistake,
  exitShowMoves,
  closeSettingsModal,
  closeModelsModal,
  closeArchiveModal,
  closeCustomModelModal,
  closeTournamentModal,
  closeCommandPalette,
  closeShortcutsModal,
  closeWeaknessModal,
  openShortcutsModal,
  openTournamentModal,
  toggleBlindfold,
  clearSelection,
  renderBoard
});

// Start
restoreSettings();
restoreGameState();
renderCustomModelPillsAndList();
initEditor();
initWeaknessUi({
  onPlayNemesis: () => {
    setMode('play');
    state.engineAutoPlay = true;
    applyPlayStyle('nemesis', { triggerSearch: false, toast: false });
    startNewGame(getPlayStartFen().fen);
    showToast('🎯 Du spielst jetzt gegen Nemesis!');
  },
  onOpenTrainer: () => {
    setMode('trainer');
    state.trainerCategory = 'brilliant';
    loadTrainerPuzzle(getAllPuzzles().length - 1);
  }
});
initArena({
  executeMoveObject,
  renderAll,
  startNewGame,
  loadArchivedGameById,
  openLeaderboard: () => openArchiveModal('stats'),
  stopStream: stopAnalysisStream,
  startReview: () => {
    setMode('analyze');
    runGameReview();
  }
});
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
renderDailyChallengeBadge();
fetchStatus().then(() => {
  fetchBookMoves();
  if (state.mode === 'play' && state.showHintArrows && isHumanTurn()) startAnalysisStream();
});
