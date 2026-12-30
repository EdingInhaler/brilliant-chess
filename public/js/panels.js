import { pieceDataUri, pieceNameDe } from '/pieces.js';
import { detectOpening } from '/openings.js';
import {
  CLASSIFICATION_META_UI,
  CLS_COLORS,
  PIECE_VALS,
  PLAY_MODE_META,
  START_FEN,
  cpToWhiteWinProb,
  el,
  estimateWdlFromCp,
  evalToBarState,
  formatSanDe,
  formatTelemetry,
  formatWhiteScore,
  getAllPuzzles,
  getCurrentPuzzle,
  getGameStatusText,
  state
} from './state.js';
import { buildPreviewLine, renderOverlay } from './board.js';

let cbs = {
  onJumpToPly: () => {},
  onSelectVariation: () => {},
  onPromoteVariation: () => {},
  onPlayCandidate: () => {}
};

export function setPanelCallbacks(callbacks) {
  cbs = { ...cbs, ...callbacks };
}

function createSvgEl(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

export function renderCapturedAndOpening() {
  const startCounts = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const live = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  let wMat = 0;
  let bMat = 0;
  for (const row of state.chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type === 'k') continue;
      if (live[sq.color][sq.type] !== undefined) live[sq.color][sq.type]++;
      const v = PIECE_VALS[sq.type] || 0;
      if (sq.color === 'w') wMat += v;
      else bMat += v;
    }
  }

  const fillStrip = (targetEl, capturerColor, diff) => {
    const victim = capturerColor === 'w' ? 'b' : 'w';
    targetEl.innerHTML = '';
    for (const type of ['q', 'r', 'b', 'n', 'p']) {
      const missing = Math.max(0, startCounts[type] - live[victim][type]);
      for (let i = 0; i < missing; i++) {
        const img = document.createElement('img');
        img.className = 'cap-piece';
        img.src = pieceDataUri(`${victim}${type}`);
        img.alt = pieceNameDe(type);
        targetEl.appendChild(img);
      }
    }
    if (diff > 0) {
      const span = document.createElement('span');
      span.className = 'cap-diff';
      span.textContent = `+${diff}`;
      targetEl.appendChild(span);
    }
  };

  const topColor = state.orientation === 'w' ? 'b' : 'w';
  const botColor = state.orientation === 'w' ? 'w' : 'b';
  fillStrip(el.capturedTop, topColor, topColor === 'w' ? wMat - bMat : bMat - wMat);
  fillStrip(el.capturedBottom, botColor, botColor === 'w' ? wMat - bMat : bMat - wMat);

  if (state.baseFen === START_FEN && state.viewPly > 0) {
    const sans = state.moves.slice(0, state.viewPly).map((m) => m.san);
    const op = detectOpening(sans);
    if (op) {
      el.openingBadge.textContent = `${op.eco} · ${op.name}`;
      el.openingBadge.hidden = false;
      return;
    }
  }
  el.openingBadge.hidden = true;
}

export function renderEvalBar() {
  const flipped = state.orientation === 'b';
  el.evalBar.classList.toggle('is-flipped', flipped);
  const ev = evalToBarState(state.displayedEval);
  el.evalBarWhite.style.height = `${ev.pct}%`;
  if (flipped) {
    if (ev.whiteFavored) { el.evalLabelTop.textContent = ev.text; el.evalLabelBottom.textContent = ''; }
    else { el.evalLabelBottom.textContent = ev.text; el.evalLabelTop.textContent = ''; }
  } else {
    if (ev.whiteFavored) { el.evalLabelBottom.textContent = ev.text; el.evalLabelTop.textContent = ''; }
    else { el.evalLabelTop.textContent = ev.text; el.evalLabelBottom.textContent = ''; }
  }
}

export function renderModePicker() {
  const isCustom = state.style === 'custom' && Array.isArray(state.customModels) && state.customModels.length > 0;
  const activeCustom = isCustom ? state.customModels.find((m) => m.id === state.activeCustomId) : null;
  const activeStyle = PLAY_MODE_META[state.style] ? state.style : (activeCustom ? 'custom' : 'brilliant');
  const meta = activeCustom
    ? {
        id: 'custom',
        label: activeCustom.name,
        accent: activeCustom.accent || '#ec407a',
        limitLabel: `≤ ${activeCustom.maxLossCp ?? 35} cp`,
        description: `Eigenes Modell (Opfer ${activeCustom.weights?.sacrifice ?? 0}, Schach ${activeCustom.weights?.check ?? 0}, König ${activeCustom.weights?.kingWalk ?? 0}, Bauern ${activeCustom.weights?.pawnStorm ?? 0}).`
      }
    : (PLAY_MODE_META[activeStyle] || PLAY_MODE_META.brilliant);
  if (Array.isArray(el.modePills)) {
    for (const btn of el.modePills) {
      const m = PLAY_MODE_META[btn.dataset.style];
      const isMatch = activeStyle !== 'custom' && btn.dataset.style === activeStyle;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
      if (m) btn.title = `${m.label} (${m.limitLabel}): ${m.description}`;
    }
  }
  if (el.modePillsCustom) {
    el.modePillsCustom.querySelectorAll('.mode-pill-custom').forEach((btn) => {
      const isMatch = activeStyle === 'custom' && btn.dataset.customId === state.activeCustomId;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    });
  }
  if (el.modeDesc) {
    el.modeDesc.textContent = meta.description;
  }
  if (el.modeLimitChip) {
    el.modeLimitChip.textContent = meta.limitLabel;
    el.modeLimitChip.style.setProperty('--mode-accent', meta.accent);
  }
  if (el.eloWrap) {
    el.eloWrap.hidden = activeStyle !== 'human';
  }
  if (el.btnArchitect) {
    const isArch = activeStyle === 'architect' || state.architectMode;
    el.btnArchitect.classList.toggle('active', isArch);
    el.btnArchitect.setAttribute('aria-pressed', String(isArch));
  }
}

export function renderModelsCatalog({ onSelectMode } = {}) {
  if (!el.modelsModalBody) return;
  const groups = [
    { key: 'engines', title: '🤖 Engine-Modelle (Stockfish 15–19, Leela & Legenden)' },
    { key: 'reckless', title: 'Reckless-Modelle' },
    { key: 'fun', title: 'Fun- & Anti-Modelle' },
    { key: 'classic', title: 'Klassische Stile' }
  ];
  const installedSet = new Set(Array.isArray(state.installedEngineModels) ? state.installedEngineModels : []);
  const allModes = Object.values(PLAY_MODE_META);
  const frag = document.createDocumentFragment();
  const activeStyle = PLAY_MODE_META[state.style] ? state.style : 'brilliant';

  for (const grp of groups) {
    const list = allModes.filter((m) => m.group === grp.key);
    if (list.length === 0) continue;

    const section = document.createElement('div');
    section.className = 'models-group';

    const title = document.createElement('div');
    title.className = 'models-group-title';
    title.textContent = `${grp.title} (${list.length})`;
    section.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'models-grid';
    for (const m of list) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `model-card${m.id === activeStyle ? ' active' : ''}`;
      card.style.setProperty('--mode-accent', m.accent);

      const head = document.createElement('div');
      head.className = 'model-card-head';

      const name = document.createElement('strong');
      name.className = 'model-card-name';
      name.textContent = m.label;

      const limit = document.createElement('span');
      limit.className = 'chip model-card-limit';
      if (m.group === 'engines') {
        const isNative = installedSet.has(m.id);
        limit.textContent = isNative ? '✓ Echte Binary' : 'Stil-Profil';
        if (isNative) limit.classList.add('chip-verified');
      } else {
        limit.textContent = m.limitLabel;
      }

      head.append(name, limit);

      const desc = document.createElement('p');
      desc.className = 'model-card-desc';
      desc.textContent = m.description;

      card.append(head, desc);
      if (typeof onSelectMode === 'function') {
        card.addEventListener('click', () => onSelectMode(m.id));
      }
      grid.appendChild(card);
    }
    section.appendChild(grid);
    frag.appendChild(section);
  }

  el.modelsModalBody.innerHTML = '';
  el.modelsModalBody.appendChild(frag);
}

function formatCompactCount(num) {
  if (!Number.isFinite(num) || num < 0) return '–';
  if (num >= 1e9) return `${(num / 1e9).toFixed(2)} G`;
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)} M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)} k`;
  return String(Math.round(num));
}

function formatElapsed(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '–';
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms)} ms`;
}

export function renderPurePanel() {
  if (!el.pureControls) return;
  const st = state.engineStatus || {};
  const r = state.analysis;
  const tel = r?.telemetry || {};

  if (el.pureEngineBadge) {
    const baseName = st.engineName || (st.ready ? 'Engine bereit' : 'Engine lädt…');
    const hwPart = st.threads && st.hash ? ` · ${st.threads}T / ${st.hash} MB` : '';
    el.pureEngineBadge.textContent = `${baseName}${hwPart}`;
  }
  if (el.btnSwitchReckless) {
    const reckless = st.recklessEngine;
    const showSwitch = Boolean(reckless && reckless.path && st.enginePath !== reckless.path);
    el.btnSwitchReckless.hidden = !showSwitch;
  }
  if (el.btnPureMaxHw) {
    const maxHw = st.maxHardware;
    el.btnPureMaxHw.textContent = maxHw
      ? `⚡ Max Hardware (${maxHw.threads}T · ${maxHw.hash} MB)`
      : '⚡ Max Hardware';
  }

  if (el.pureTelDepth) {
    if (r && Number.isFinite(r.depth) && r.depth > 0) {
      const selPart = Number.isFinite(tel.seldepth) && tel.seldepth > 0 ? ` / ${tel.seldepth}` : '';
      const infPart = state.pureInfinite ? ' (∞)' : '';
      el.pureTelDepth.textContent = `${r.depth}${selPart}${infPart}`;
    } else {
      el.pureTelDepth.textContent = state.pureInfinite ? '∞' : '–';
    }
  }
  if (el.pureTelNodes) {
    el.pureTelNodes.textContent = Number.isFinite(tel.nodes) ? formatCompactCount(tel.nodes) : '–';
  }
  if (el.pureTelNps) {
    if (Number.isFinite(tel.nps) && tel.nps > 0) {
      el.pureTelNps.textContent = tel.nps >= 1e6
        ? `${(tel.nps / 1e6).toFixed(2)} MN/s`
        : `${Math.round(tel.nps / 1e3)} kN/s`;
    } else {
      el.pureTelNps.textContent = '–';
    }
  }
  if (el.pureTelHash) {
    const hasHash = Number.isFinite(tel.hashfull);
    const pct = hasHash ? Math.max(0, Math.min(100, tel.hashfull / 10)) : 0;
    el.pureTelHash.textContent = hasHash ? `${pct.toFixed(1)}%` : '–';
    if (el.pureHashFill) el.pureHashFill.style.width = hasHash ? `${pct}%` : '0%';
  }
  if (el.pureTelTime) {
    el.pureTelTime.textContent = Number.isFinite(tel.timeMs) ? formatElapsed(tel.timeMs) : '–';
  }
  if (el.pureTelTbhits) {
    el.pureTelTbhits.textContent = Number.isFinite(tel.tbhits) ? formatCompactCount(tel.tbhits) : (r ? '0' : '–');
  }

  if (Array.isArray(el.pureTargetBtns)) {
    const activeTarget = state.pureInfinite ? 'inf' : String(state.pureDepth || 32);
    for (const btn of el.pureTargetBtns) {
      const match = btn.dataset.target === activeTarget;
      btn.classList.toggle('active', match);
      btn.setAttribute('aria-pressed', String(match));
    }
  }
  if (Array.isArray(el.purePvBtns)) {
    const activePv = String(state.pureMultiPV || 1);
    for (const btn of el.purePvBtns) {
      const match = btn.dataset.pv === activePv;
      btn.classList.toggle('active', match);
      btn.setAttribute('aria-pressed', String(match));
    }
  }

  if (el.btnPureToggle) {
    el.btnPureToggle.textContent = state.streaming
      ? '⏸ Pause'
      : (state.pureInfinite ? '▶ Start ∞' : '▶ Analysieren');
  }
  if (el.btnPureApply) {
    el.btnPureApply.hidden = !r || state.chess.isGameOver();
  }

  if (el.purePvLine && el.purePvBox) {
    const topCand = r?.candidates?.[0] || null;
    const pvSan = Array.isArray(topCand?.pvSan) && topCand.pvSan.length > 0
      ? topCand.pvSan
      : (Array.isArray(r?.pvSan) ? r.pvSan : []);
    if (topCand && pvSan.length > 0) {
      el.purePvLine.textContent = pvSan.map(formatSanDe).join(' ');
      el.purePvBox.onmouseenter = () => {
        state.previewLine = buildPreviewLine(topCand, { maxPlies: 8 });
        renderOverlay();
      };
      el.purePvBox.onmouseleave = () => {
        state.previewLine = null;
        renderOverlay();
      };
      el.purePvBox.onclick = () => {
        state.previewLine = null;
        cbs.onPlayCandidate(topCand);
      };
    } else {
      el.purePvLine.textContent = state.chess.isGameOver() ? 'Stellung beendet.' : 'Warte auf Engine…';
      el.purePvBox.onmouseenter = null;
      el.purePvBox.onmouseleave = null;
      el.purePvBox.onclick = null;
    }
  }
}

export function renderVerdict() {
  const r = state.analysis;
  const showPause = state.mode !== 'trainer' && (state.streaming || state.analysisPaused);
  if (el.btnPauseAnalysis) {
    el.btnPauseAnalysis.hidden = !showPause;
    el.btnPauseAnalysis.textContent = state.analysisPaused ? '▶ Weiter' : '⏸ Pause';
  }

  if (!r) {
    el.verdictPanel.classList.remove('is-brilliant', 'is-setup', 'is-pure');
    if (el.verdictMode) el.verdictMode.hidden = true;
    el.verdictMotif.hidden = true;
    el.verdictVerified.hidden = true;
    el.verdictNps.hidden = true;
    if (el.wdlBarWrap) el.wdlBarWrap.hidden = true;
    const isInfView = state.infiniteMode || (state.mode === 'pure' && state.pureInfinite);
    el.verdictDepth.textContent = isInfView ? 'Tiefe ∞' : 'Tiefe –';
    el.verdictScore.textContent = state.displayedEval
      ? formatWhiteScore(state.displayedEval.scoreType, state.displayedEval.scoreWhite, state.displayedEval.mateWhite)
      : '–';
    el.verdictMove.textContent = '–';
    el.verdictBadge.hidden = true;
    el.verdictSetupBadge.hidden = true;
    el.btnApplyBest.hidden = true;
    el.btnSaveBrilliant.hidden = true;
    el.verdictReason.textContent =
      'Spiele frei beide Seiten oder schalte auf „Engine spielt: An“ um.';
    if (el.verdictReasons) {
      el.verdictReasons.innerHTML = '';
      el.verdictReasons.hidden = true;
    }
    return;
  }

  const isBril = Boolean(r.isBrilliant);
  const isSetup = !isBril && Boolean(r.isBrilliantSetup);
  el.verdictPanel.classList.toggle('is-brilliant', isBril);
  el.verdictPanel.classList.toggle('is-setup', isSetup);
  el.verdictPanel.classList.toggle('is-pure', Boolean(r.pureMode));
  if (el.verdictMode) {
    if (r.modeLabel) {
      el.verdictMode.textContent = r.nativeEngineMatch ? `✓ ${r.modeLabel}` : r.modeLabel;
      el.verdictMode.title = r.nativeEngineMatch
        ? 'Läuft über die lokal installierte echte Engine-Binary'
        : (r.engineSource === 'profile' ? 'Stil-Profil (echte Binary im Engine-Manager installierbar)' : '');
      el.verdictMode.style.setProperty('--mode-accent', r.modeAccent || '#1baca6');
      el.verdictMode.hidden = false;
    } else {
      el.verdictMode.hidden = true;
    }
  }
  const isInfActive = state.infiniteMode || (state.mode === 'pure' && state.pureInfinite);
  const depthText = r.verified && r.verifiedDepth
    ? `Tiefe ${r.depth || '–'}/${r.verifiedDepth}`
    : isInfActive
      ? `Tiefe ${r.depth || '–'} (∞)`
      : `Tiefe ${r.depth || '–'}`;
  el.verdictDepth.textContent = depthText;
  el.verdictVerified.hidden = !r.verified;
  const telText = formatTelemetry(r.telemetry, r.searchStats);
  const npsText = r.fromCache
    ? (telText ? `⚡ Cache · ${telText}` : '⚡ Cache')
    : telText;
  if (npsText) {
    el.verdictNps.textContent = npsText;
    el.verdictNps.hidden = false;
  } else {
    el.verdictNps.hidden = true;
  }

  const effectiveWdl = (r.wdlWhite && Number.isFinite(r.wdlWhite.win))
    ? r.wdlWhite
    : (state.estimatedWdl ? estimateWdlFromCp(r.scoreWhite, r.mateWhite, state.chess.fen()) : null);
  if (el.wdlBarWrap && effectiveWdl && Number.isFinite(effectiveWdl.win)) {
    const isEst = Boolean(effectiveWdl.estimated);
    const prefix = isEst ? '~' : '';
    const wPct = Math.round(effectiveWdl.win / 10);
    const dPct = Math.round(effectiveWdl.draw / 10);
    const lPct = Math.max(0, 100 - wPct - dPct);
    el.wdlWin.style.width = `${wPct}%`;
    el.wdlDraw.style.width = `${dPct}%`;
    el.wdlLoss.style.width = `${lPct}%`;
    el.wdlWinTxt.textContent = `${prefix}W ${wPct}%`;
    el.wdlDrawTxt.textContent = `${prefix}R ${dPct}%`;
    el.wdlLossTxt.textContent = `${prefix}S ${lPct}%`;
    el.wdlBarWrap.title = isEst
      ? 'Geschätzte Gewinn-/Remis-/Verlust-Wahrscheinlichkeit (Engine ohne natives UCI_ShowWDL)'
      : 'Native WDL-Wahrscheinlichkeit der Engine';
    el.wdlBarWrap.hidden = false;
  } else if (el.wdlBarWrap) {
    el.wdlBarWrap.hidden = true;
  }

  el.verdictScore.textContent = formatWhiteScore(r.scoreType, r.scoreWhite, r.mateWhite);
  el.verdictMove.textContent = `${formatSanDe(r.san)}${isBril ? '!!' : ''}`;
  el.verdictBadge.hidden = !isBril;
  el.verdictSetupBadge.hidden = !isSetup;
  el.verdictSetupBadge.textContent = r.plannedSacrifice
    ? `→ ${formatSanDe(r.plannedSacrifice.san)}!! (${r.plannedSacrifice.inMoves}Z)`
    : 'Aufbau → !!';
  el.verdictReason.textContent = r.reason || '';
  if (el.verdictReasons) {
    const reasons = Array.isArray(r.modeReasons)
      ? [...new Set(r.modeReasons.filter((x) => typeof x === 'string' && x.trim()))].slice(0, 4)
      : [];
    el.verdictReasons.innerHTML = '';
    if (reasons.length > 0) {
      el.verdictReasons.style.setProperty('--mode-accent', r.modeAccent || '#1baca6');
      for (const reason of reasons) {
        const pill = document.createElement('span');
        pill.className = 'mode-reason-pill';
        pill.textContent = reason;
        el.verdictReasons.appendChild(pill);
      }
      el.verdictReasons.hidden = false;
    } else {
      el.verdictReasons.hidden = true;
    }
  }
  el.btnApplyBest.hidden = state.mode !== 'analyze' && state.mode !== 'pure';
  el.btnSaveBrilliant.hidden = !isBril;
  if (r.motif) {
    el.verdictMotif.textContent = r.motif;
    el.verdictMotif.hidden = false;
  } else {
    el.verdictMotif.hidden = true;
  }

  if (el.architectPlan) {
    const plan = r.architectPlan;
    if (!plan) {
      el.architectPlan.hidden = true;
      el.architectRoadmap.onmouseenter = null;
      el.architectRoadmap.onmouseleave = null;
    } else {
      el.architectPlan.hidden = false;
      if (plan.phase === 'sacrifice_ready') {
        el.architectTitle.textContent = 'Brillantes Opfer bereit!';
      } else if (plan.plannedSacrifice) {
        const ps = plan.plannedSacrifice;
        el.architectTitle.textContent = `Geplantes Opfer: ${formatSanDe(ps.san)}!! in ${ps.inMoves} ${ps.inMoves === 1 ? 'Zug' : 'Zügen'}`;
      } else {
        el.architectTitle.textContent = '10-Zug-Aufbauplan (Null-Verlust)';
      }

      el.architectLossChip.textContent = plan.evalLossCp === 0
        ? '±0.00 Verlust'
        : `-${(plan.evalLossCp / 100).toFixed(2)} (${plan.winDropPct}%)`;
      el.architectHorizonChip.textContent = `Horizont ${plan.horizonMoves}Z`;

      const goalFrag = document.createDocumentFragment();
      const goals = [...(plan.goals || [])];
      if (plan.kingSafe && !goals.some((g) => /könig sicher/i.test(g))) {
        goals.push('Eigener König sicher');
      }
      for (const g of goals) {
        const pill = document.createElement('span');
        pill.className = 'architect-goal-pill';
        pill.textContent = g;
        goalFrag.appendChild(pill);
      }
      el.architectGoals.innerHTML = '';
      el.architectGoals.appendChild(goalFrag);

      const rmFrag = document.createDocumentFragment();
      const sans = Array.isArray(plan.roadmapSan) ? plan.roadmapSan : [];
      const sacOffset = plan.plannedSacrifice ? plan.plannedSacrifice.plyOffset : -1;
      for (let i = 0; i < sans.length; i += 2) {
        const wrap = document.createElement('span');
        wrap.className = 'roadmap-step';
        const num = document.createElement('span');
        num.textContent = `${Math.floor(i / 2) + 1}. `;
        wrap.appendChild(num);

        const own = document.createElement('span');
        const isOwnBril = i === sacOffset;
        own.className = isOwnBril ? 'roadmap-bril' : 'roadmap-own';
        own.textContent = `${formatSanDe(sans[i])}${isOwnBril ? '!!' : ''}`;
        wrap.appendChild(own);

        if (i + 1 < sans.length) {
          const sp = document.createElement('span');
          sp.textContent = ' ';
          const opp = document.createElement('span');
          const isOppBril = (i + 1) === sacOffset;
          if (isOppBril) opp.className = 'roadmap-bril';
          opp.textContent = `${formatSanDe(sans[i + 1])}${isOppBril ? '!!' : ''}`;
          wrap.append(sp, opp);
        }
        rmFrag.appendChild(wrap);
      }
      el.architectRoadmap.innerHTML = '';
      if (sans.length > 0) {
        el.architectRoadmap.appendChild(rmFrag);
      } else {
        const empty = document.createElement('span');
        empty.textContent = 'Noch keine Folgevariante vorhanden.';
        el.architectRoadmap.appendChild(empty);
      }

      const chosenCand = (r.candidates || []).find((c) => c.move === r.move) || (r.candidates || [])[0] || null;
      el.architectRoadmap.onmouseenter = chosenCand
        ? () => {
            state.previewLine = buildPreviewLine(chosenCand, { maxPlies: 6 });
            renderOverlay();
          }
        : null;
      el.architectRoadmap.onmouseleave = () => {
        state.previewLine = null;
        renderOverlay();
      };
    }
  }
}

export function renderMultiPV() {
  const list = state.analysis?.candidates || [];
  const chosenMove = state.analysis?.move || null;
  const chosenIsSetup = Boolean(state.analysis?.isBrilliantSetup && !state.analysis?.isBrilliant);
  el.multipvCount.textContent = `${list.length} ${list.length === 1 ? 'Linie' : 'Linien'}`;
  if (list.length === 0) {
    el.multipvList.innerHTML = '<div class="empty-state">Noch keine Berechnung aktiv.</div>';
    return;
  }
  let entries;
  if (list.length > 12) {
    const idxSet = new Set([0, 1, 2, 3]);
    if (chosenMove) {
      const chosenIdx = list.findIndex((c) => c.move === chosenMove);
      if (chosenIdx >= 0) idxSet.add(chosenIdx);
    }
    for (let i = Math.max(0, list.length - 4); i < list.length; i++) {
      idxSet.add(i);
    }
    entries = [...idxSet].sort((a, b) => a - b).map((idx) => ({ cand: list[idx], idx }));
  } else {
    entries = list.map((cand, idx) => ({ cand, idx }));
  }
  const frag = document.createDocumentFragment();
  entries.forEach(({ cand, idx }) => {
    const plannedSac = cand.architect?.plannedSacrifice || cand.setup?.plannedSacrifice || null;
    const isRowSetup = !cand.isBrilliantCandidate &&
      (Boolean(plannedSac) || (chosenIsSetup && cand.move === chosenMove));
    const isModePicked = Boolean(
      idx > 0 &&
      chosenMove &&
      cand.move === chosenMove &&
      !cand.isBrilliantCandidate &&
      !isRowSetup
    );
    const row = document.createElement('div');
    row.className = `pv-row${cand.isBrilliantCandidate ? ' is-brilliant' : isRowSetup ? ' is-setup' : isModePicked ? ' is-mode-picked' : ''}`;
    if (isModePicked) {
      row.style.setProperty('--mode-accent', state.analysis?.modeAccent || '#1baca6');
    }
    row.tabIndex = 0;

    const rank = document.createElement('span');
    rank.className = 'pv-rank';
    rank.textContent = `#${idx + 1}`;

    const moveWrap = document.createElement('span');
    moveWrap.className = 'pv-move';
    moveWrap.textContent = formatSanDe(cand.san);
    if (cand.isBrilliantCandidate) {
      const tag = document.createElement('span');
      tag.className = 'tag-sac';
      tag.textContent = '!!';
      moveWrap.appendChild(tag);
    } else if (plannedSac) {
      const tag = document.createElement('span');
      tag.className = 'tag-setup';
      tag.textContent = `→!! ${plannedSac.inMoves}Z`;
      moveWrap.appendChild(tag);
    } else if (isRowSetup) {
      const tag = document.createElement('span');
      tag.className = 'tag-setup';
      tag.textContent = 'Aufbau';
      moveWrap.appendChild(tag);
    } else if (isModePicked) {
      const tag = document.createElement('span');
      tag.className = 'tag-mode-pick';
      tag.textContent = state.analysis?.modeLabel || 'Gewählt';
      moveWrap.appendChild(tag);
    } else if (cand.sacrifice?.isSacrifice) {
      const tag = document.createElement('span');
      tag.className = 'tag-sac';
      tag.textContent = 'Opfer';
      moveWrap.appendChild(tag);
    }
    if (cand.fromSacrificeProbe) {
      const rTag = document.createElement('span');
      rTag.className = 'tag-radar';
      rTag.textContent = 'Radar';
      rTag.title = 'Über das Opfer-Radar (searchmoves) entdeckt';
      moveWrap.appendChild(rTag);
    }

    const score = document.createElement('span');
    score.className = 'pv-score';
    score.textContent = formatWhiteScore(cand.scoreType, cand.scoreWhite, cand.mateWhite);

    const pvText = document.createElement('span');
    pvText.className = 'pv-line';
    const sanLine = (cand.pvSan || []).map(formatSanDe).join(' ');
    pvText.textContent = sanLine || cand.move;
    pvText.title = sanLine;

    row.append(rank, moveWrap, score, pvText);
    row.addEventListener('mouseenter', () => {
      state.previewLine = buildPreviewLine(cand);
      renderOverlay();
    });
    row.addEventListener('mouseleave', () => {
      state.previewLine = null;
      renderOverlay();
    });
    row.addEventListener('click', () => {
      state.previewLine = null;
      cbs.onPlayCandidate(cand);
    });
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        state.previewLine = null;
        cbs.onPlayCandidate(cand);
      }
    });
    frag.appendChild(row);
  });
  el.multipvList.innerHTML = '';
  el.multipvList.appendChild(frag);
}

export function renderEvalChart() {
  const svg = el.evalChart;
  svg.innerHTML = '';
  const totalPlies = state.moves.length;
  const W = 360;
  const H = 58;
  svg.appendChild(createSvgEl('line', { x1: 0, y1: H / 2, x2: W, y2: H / 2, stroke: 'rgba(255,255,255,0.14)', 'stroke-width': 1, 'stroke-dasharray': '4 3' }));
  if (totalPlies === 0) return;

  const points = [];
  for (let p = 0; p <= totalPlies; p++) {
    const rev = state.reviewByPly.get(p);
    const ev = rev ? { scoreWhite: rev.scoreWhite, mateWhite: rev.mateWhite, wdlWhite: rev.wdlWhite } : state.evalHistory.get(p);
    const winW = ev ? cpToWhiteWinProb(ev.scoreWhite, ev.mateWhite, ev.wdlWhite || null) : (points.length ? points[points.length - 1].winW : 50);
    const x = (p / Math.max(1, totalPlies)) * W;
    const y = H - (winW / 100) * (H - 8) - 4;
    points.push({ p, x, y, winW, cls: rev?.classification || null });
  }

  const areaD = `M 0 ${H} L ` + points.map((pt) => `${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' L ') + ` L ${W} ${H} Z`;
  svg.appendChild(createSvgEl('path', { d: areaD, fill: 'rgba(255, 255, 255, 0.22)' }));
  const lineD = 'M ' + points.map((pt) => `${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' L ');
  svg.appendChild(createSvgEl('path', { d: lineD, fill: 'none', stroke: '#ffffff', 'stroke-width': 1.8 }));

  const cur = points[Math.min(state.viewPly, points.length - 1)];
  if (cur) {
    svg.appendChild(createSvgEl('line', { x1: cur.x, y1: 0, x2: cur.x, y2: H, stroke: '#81b64c', 'stroke-width': 1.6 }));
  }

  for (const pt of points) {
    if (!pt.cls) continue;
    if (['brilliant', 'great', 'miss', 'mistake', 'blunder'].includes(pt.cls.type)) {
      svg.appendChild(createSvgEl('circle', {
        cx: pt.x, cy: pt.y, r: pt.cls.type === 'mistake' ? 2.8 : 3.6,
        fill: CLS_COLORS[pt.cls.type], stroke: '#161512', 'stroke-width': 1.2
      }));
    }
  }
}

function renderVariationBar() {
  if (!el.variationBar) return;
  if (state.variations.length === 0) {
    el.variationBar.hidden = true;
    return;
  }
  el.variationBar.hidden = false;
  el.variationBar.innerHTML = '';

  const mainBtn = document.createElement('button');
  mainBtn.type = 'button';
  mainBtn.className = `var-chip${state.activeVariationIdx === 0 ? ' active' : ''}`;
  mainBtn.textContent = 'Hauptvariante';
  mainBtn.addEventListener('click', () => cbs.onSelectVariation(0));
  el.variationBar.appendChild(mainBtn);

  state.variations.forEach((v, i) => {
    const varIdx = i + 1;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `var-chip${state.activeVariationIdx === varIdx ? ' active' : ''}`;
    btn.textContent = v.label;
    btn.addEventListener('click', () => cbs.onSelectVariation(varIdx));
    el.variationBar.appendChild(btn);
  });

  if (state.activeVariationIdx > 0) {
    const promoteBtn = document.createElement('button');
    promoteBtn.type = 'button';
    promoteBtn.className = 'btn-link';
    promoteBtn.textContent = 'Als Hauptvariante';
    promoteBtn.addEventListener('click', () => cbs.onPromoteVariation(state.activeVariationIdx));
    el.variationBar.appendChild(promoteBtn);
  }
}

export function renderMoveHistory() {
  renderVariationBar();
  const total = state.moves.length;
  el.navPlyLabel.textContent = state.viewPly === 0 ? 'Start' : `Zug ${state.viewPly}/${total}`;
  el.btnNavStart.disabled = state.viewPly === 0;
  el.btnNavPrev.disabled = state.viewPly === 0;
  el.btnNavNext.disabled = state.viewPly >= total;
  el.btnNavEnd.disabled = state.viewPly >= total;

  if (total === 0) {
    el.moveList.innerHTML = '<div class="empty-state">Noch keine Züge gespielt.</div>';
    return;
  }

  const frag = document.createDocumentFragment();
  for (let i = 0; i < total; i += 2) {
    const num = document.createElement('span');
    num.className = 'move-num';
    num.textContent = `${Math.floor(i / 2) + 1}.`;
    frag.appendChild(num);

    for (const offset of [0, 1]) {
      const idx = i + offset;
      const ply = idx + 1;
      if (idx >= total) {
        frag.appendChild(document.createElement('span'));
        continue;
      }
      const mv = state.moves[idx];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `move-cell${state.viewPly === ply ? ' active' : ''}`;
      btn.textContent = mv.sanDe;

      const rev = state.reviewByPly.get(ply);
      if (rev?.classification && ['book', 'brilliant', 'great', 'best', 'excellent', 'inaccuracy', 'mistake', 'miss', 'blunder'].includes(rev.classification.type)) {
        const dot = document.createElement('span');
        dot.className = `cls-dot cls-${rev.classification.type}`;
        dot.textContent = rev.classification.symbol;
        dot.title = rev.classification.label;
        btn.appendChild(dot);
      } else if (mv.isBrilliant) {
        const dot = document.createElement('span');
        dot.className = 'cls-dot cls-brilliant';
        dot.textContent = '!!';
        btn.appendChild(dot);
      }
      btn.addEventListener('click', () => cbs.onJumpToPly(ply));
      frag.appendChild(btn);
    }
  }
  el.moveList.innerHTML = '';
  el.moveList.appendChild(frag);
  const active = el.moveList.querySelector('.move-cell.active');
  if (active) {
    const listRect = el.moveList.getBoundingClientRect();
    const actRect = active.getBoundingClientRect();
    if (actRect.top < listRect.top) {
      el.moveList.scrollTop -= (listRect.top - actRect.top) + 4;
    } else if (actRect.bottom > listRect.bottom) {
      el.moveList.scrollTop += (actRect.bottom - listRect.bottom) + 4;
    }
  }
}

export function renderAnalyzeSubtabs() {
  if (!el.subtabReview || !el.subtabAnalysis) return;
  const isRev = state.analyzeSubtab === 'review';
  el.subtabReview.classList.toggle('active', isRev);
  el.subtabReview.setAttribute('aria-selected', String(isRev));
  el.subtabAnalysis.classList.toggle('active', !isRev);
  el.subtabAnalysis.setAttribute('aria-selected', String(!isRev));
  if (el.analyzeReviewPane) el.analyzeReviewPane.hidden = !isRev && !state.reviewing;
  if (el.analyzeToolsPane) el.analyzeToolsPane.hidden = isRev;
}

export function renderCoachCard() {
  if (!el.coachCard) return;
  const inAnalyze = state.mode === 'analyze';
  const sm = state.showMoves;
  const rm = state.retryMode;
  const rev = state.reviewByPly.get(state.viewPly) || null;

  if (!inAnalyze || (!sm && !rm && !rev?.classification)) {
    el.coachCard.hidden = true;
    return;
  }

  el.coachCard.hidden = false;

  if (rm) {
    if (el.coachActions) el.coachActions.hidden = true;
    if (el.showMovesBar) el.showMovesBar.hidden = true;
    if (el.retryBar) el.retryBar.hidden = false;
    if (el.coachBadge) {
      el.coachBadge.textContent = rm.solved ? '★' : '?';
      el.coachBadge.style.background = rm.solved ? CLS_COLORS.best : CLS_COLORS.great;
    }
    if (el.coachHeadline) {
      el.coachHeadline.textContent = rm.solved
        ? `Gelöst! ${formatSanDe(rm.bestSan || '')}`
        : 'Erneut versuchen';
    }
    if (el.coachText) {
      el.coachText.textContent = rm.solved
        ? `Stark! ${formatSanDe(rm.bestSan || '')} war der beste Zug.`
        : (rm.hintShown
            ? `Tipp: Die markierte Figur auf ${rm.bestMove.slice(0, 2)} hat den stärksten Zug.`
            : 'Finde einen besseren Zug als in der Partie!');
    }
    if (el.retryStatus) {
      el.retryStatus.textContent = rm.solved
        ? 'Perfekt gefunden!'
        : (rm.attempts > 0 ? `Noch nicht — Versuch #${rm.attempts + 1}` : 'Du bist am Zug');
    }
    if (el.btnRetryHint) el.btnRetryHint.hidden = Boolean(rm.solved || rm.hintShown);
    if (el.btnRetrySolution) el.btnRetrySolution.hidden = Boolean(rm.solved);
    return;
  }

  if (sm) {
    if (el.coachActions) el.coachActions.hidden = true;
    if (el.retryBar) el.retryBar.hidden = true;
    if (el.showMovesBar) el.showMovesBar.hidden = false;
    if (el.coachBadge) {
      el.coachBadge.textContent = '→';
      el.coachBadge.style.background = CLS_COLORS.best;
    }
    if (el.coachHeadline) {
      el.coachHeadline.textContent = sm.label || 'Züge zeigen';
    }
    if (el.coachText) {
      const sanLine = (sm.lineSan || []).map(formatSanDe).join(' ');
      el.coachText.textContent = sanLine || 'Variante schrittweise ansehen.';
    }
    if (el.showMovesStep) {
      el.showMovesStep.textContent = `${sm.stepIdx} / ${sm.lineUci.length}`;
    }
    if (el.btnShowPrev) el.btnShowPrev.disabled = sm.stepIdx <= 0;
    if (el.btnShowNext) el.btnShowNext.disabled = sm.stepIdx >= sm.lineUci.length;
    return;
  }

  // Normaler Coach-Modus für den aktuell ausgewählten Halbzug
  const cls = rev.classification;
  const mv = state.moves[state.viewPly - 1];
  const sanDe = mv ? mv.sanDe : formatSanDe(rev.san || '');
  if (el.showMovesBar) el.showMovesBar.hidden = true;
  if (el.retryBar) el.retryBar.hidden = true;
  if (el.coachActions) el.coachActions.hidden = false;

  if (el.coachBadge) {
    el.coachBadge.textContent = cls.symbol;
    el.coachBadge.style.background = CLS_COLORS[cls.type] || '#81b64c';
    el.coachBadge.style.color = cls.type === 'inaccuracy' ? '#1e1d1a' : '#ffffff';
  }
  if (el.coachHeadline) {
    el.coachHeadline.textContent = `${sanDe} — ${cls.label}`;
  }
  if (el.coachText) {
    el.coachText.textContent = cls.coachText || cls.reason || '';
  }

  const hasLine = (Array.isArray(cls.bestPvUci) && cls.bestPvUci.length > 0) ||
    (Array.isArray(cls.refutationPvUci) && cls.refutationPvUci.length > 0);
  const canRetry = ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(cls.type) || Boolean(cls.missedBrilliant);
  const canToPuzzle = ['blunder', 'mistake', 'miss', 'brilliant'].includes(cls.type) && Boolean(rev.fenBefore && (cls.bestMove || rev.move));
  if (el.btnCoachShow) el.btnCoachShow.hidden = !hasLine;
  if (el.btnCoachRetry) el.btnCoachRetry.hidden = !canRetry || !rev.fenBefore || !cls.bestMove;
  if (el.btnCoachToPuzzle) el.btnCoachToPuzzle.hidden = !canToPuzzle;
  if (el.btnCoachNext) el.btnCoachNext.disabled = state.viewPly >= state.moves.length;
}

export function renderReviewSummary() {
  const s = state.reviewSummary;
  if (!s && !state.reviewing) {
    el.reviewSummary.hidden = true;
    return;
  }
  el.reviewSummary.hidden = false;
  el.reviewProgressWrap.hidden = !state.reviewing;
  el.reviewResults.hidden = !s;
  if (!s) return;

  el.accWhiteVal.textContent = `${s.whiteAccuracy.toFixed(1)}%`;
  el.accBlackVal.textContent = `${s.blackAccuracy.toFixed(1)}%`;
  if (el.ratingWhiteVal) el.ratingWhiteVal.textContent = s.whiteRating ? `~${s.whiteRating}` : '~–';
  if (el.ratingBlackVal) el.ratingBlackVal.textContent = s.blackRating ? `~${s.blackRating}` : '~–';

  // Phasen-Bewertung (Eröffnung / Mittelspiel / Endspiel)
  if (el.reviewPhases) {
    el.reviewPhases.innerHTML = '';
    if (s.phases?.w && s.phases?.b) {
      const phaseLabels = [
        ['opening', 'Eröffnung'],
        ['middlegame', 'Mittelspiel'],
        ['endgame', 'Endspiel']
      ];
      for (const [key, label] of phaseLabels) {
        const pw = s.phases.w[key];
        const pb = s.phases.b[key];
        if (!pw?.moveCount && !pb?.moveCount) continue;
        const row = document.createElement('div');
        row.className = 'phase-row';

        const makeSide = (p, cls) => {
          const wrap = document.createElement('span');
          wrap.className = `phase-side ${cls}`;
          if (p?.moveCount) {
            const badge = document.createElement('span');
            badge.className = 'cls-pill-badge';
            badge.style.background = p.color || '#81b64c';
            badge.style.color = p.key === 'inaccuracy' ? '#1e1d1a' : '#ffffff';
            badge.textContent = p.symbol;
            badge.title = `${p.grade} (${p.accuracy?.toFixed(1)}%)`;
            const pct = document.createElement('span');
            pct.textContent = `${Math.round(p.accuracy ?? 0)}%`;
            if (cls === 'is-white') wrap.append(badge, pct);
            else wrap.append(pct, badge);
          } else {
            wrap.textContent = '–';
          }
          return wrap;
        };

        const nameEl = document.createElement('span');
        nameEl.className = 'phase-name';
        nameEl.textContent = label;
        row.append(makeSide(pw, 'is-white'), nameEl, makeSide(pb, 'is-black'));
        el.reviewPhases.appendChild(row);
      }
      el.reviewPhases.hidden = el.reviewPhases.children.length === 0;
    } else {
      el.reviewPhases.hidden = true;
    }
  }

  // Zweispaltige Chess.com 10-Kategorien-Tabelle
  el.reviewCounts.innerHTML = '';
  for (const meta of CLASSIFICATION_META_UI) {
    const w = s.counts?.w?.[meta.key] || 0;
    const b = s.counts?.b?.[meta.key] || 0;
    if (w + b === 0 && ['miss', 'brilliant', 'great'].includes(meta.key)) continue;
    const row = document.createElement('div');
    row.className = 'rt-row';

    const makeCountCell = (count, color, clsName) => {
      if (count > 0) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `rt-num ${clsName} is-clickable`;
        btn.textContent = String(count);
        btn.title = `${meta.label} (${color === 'w' ? 'Weiß' : 'Schwarz'}) anspringen`;
        btn.addEventListener('click', () => {
          const matches = [];
          for (const entry of state.reviewByPly.values()) {
            if (entry.color === color && entry.classification?.type === meta.key) {
              matches.push(entry.ply);
            }
          }
          matches.sort((a, b) => a - b);
          if (matches.length === 0) return;
          const nextPly = matches.find((p) => p > state.viewPly) ?? matches[0];
          cbs.onJumpToPly(nextPly);
        });
        return btn;
      }
      const span = document.createElement('span');
      span.className = `rt-num ${clsName}`;
      span.textContent = '0';
      return span;
    };

    const wEl = makeCountCell(w, 'w', 'is-w');

    const mid = document.createElement('span');
    mid.className = 'rt-mid';
    const badge = document.createElement('span');
    badge.className = 'cls-pill-badge';
    badge.style.background = CLS_COLORS[meta.key] || '#81b64c';
    badge.style.color = meta.key === 'inaccuracy' ? '#1e1d1a' : '#ffffff';
    badge.textContent = meta.symbol;
    const lbl = document.createElement('span');
    lbl.textContent = meta.label;
    mid.append(badge, lbl);

    const bEl = makeCountCell(b, 'b', 'is-b');

    row.append(wEl, mid, bEl);
    el.reviewCounts.appendChild(row);
  }

  const keyMoments = Array.isArray(s.keyMoments) ? s.keyMoments : [];
  if (el.btnStartGuided) {
    el.btnStartGuided.hidden = keyMoments.length === 0 && state.moves.length === 0;
  }

  el.reviewMoments.innerHTML = '';
  if (keyMoments.length > 0) {
    for (const km of keyMoments) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'moment-btn';
      b.textContent = `${km.symbol} Zug ${Math.ceil(km.ply / 2)} (${km.color === 'w' ? 'W' : 'S'}): ${formatSanDe(km.san)} — ${km.label}${km.bestSan && km.bestSan !== km.san ? ` (besser: ${formatSanDe(km.bestSan)})` : ''}`;
      b.addEventListener('click', () => cbs.onJumpToPly(km.ply));
      el.reviewMoments.appendChild(b);
    }
  } else {
    for (const m of s.brilliants || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'moment-btn';
      b.textContent = `!! Zug ${Math.ceil(m.ply / 2)} (${m.color === 'w' ? 'W' : 'S'}): ${formatSanDe(m.san)}${m.motif ? ` — ${m.motif}` : ''}`;
      b.addEventListener('click', () => cbs.onJumpToPly(m.ply));
      el.reviewMoments.appendChild(b);
    }
    for (const mm of s.missedBrilliants || []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'moment-btn';
      b.textContent = `Verpasstes !! (Zug ${Math.ceil(mm.ply / 2)}): ${formatSanDe(mm.bestSan)} statt ${formatSanDe(mm.playedSan)}`;
      b.addEventListener('click', () => cbs.onJumpToPly(mm.ply - 1));
      el.reviewMoments.appendChild(b);
    }
  }
}

export function renderTrainerPanel() {
  const list = getAllPuzzles();
  const p = getCurrentPuzzle();
  if (!p) return;
  if (Array.isArray(el.trainerCatBtns)) {
    for (const btn of el.trainerCatBtns) {
      const act = btn.dataset.cat === state.trainerCategory;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-pressed', String(act));
    }
  }
  const solvedSet = new Set(Array.isArray(state.trainerSolvedIds) ? state.trainerSolvedIds : []);
  const solvedCount = list.filter((item) => item?.id && solvedSet.has(item.id)).length;
  el.trainerProgress.textContent = `${state.trainerIdx + 1} / ${list.length} · ${solvedCount} gelöst`;
  el.trainerStreak.textContent = `Streak: ${state.trainerStreak}`;
  el.trainerTitle.textContent = `${p.id && solvedSet.has(p.id) ? '✓ ' : ''}${p.title}`;
  if (state.trainerCategory === 'endgame') {
    el.trainerSub.textContent = `${p.sub || 'Endspiel-Drill'}`;
    if (el.btnTrainerPlayEndgame) el.btnTrainerPlayEndgame.hidden = false;
  } else {
    el.trainerSub.textContent = `${p.player || 'Drill'} · ${p.motif || ''}`;
    if (el.btnTrainerPlayEndgame) el.btnTrainerPlayEndgame.hidden = true;
  }
  const isInteractive = state.trainerCategory !== 'endgame';
  if (el.btnTrainerHint1) el.btnTrainerHint1.hidden = !isInteractive;
  if (el.btnTrainerHint2) el.btnTrainerHint2.hidden = !isInteractive;
  if (el.btnTrainerSolution) el.btnTrainerSolution.hidden = !isInteractive;
}

export function renderTurnAndControls() {
  const turn = state.chess.turn();
  el.turnSwatch.className = `turn-swatch ${turn === 'w' ? 'white' : 'black'}`;
  el.turnText.textContent = state.editorActive ? 'Brett-Editor aktiv' : getGameStatusText(state.chess);
  el.fenInput.value = state.chess.fen();
  el.btnUndo.disabled = state.viewPly === 0 || state.busy || state.editorActive;
  el.btnEngineMove.disabled = state.busy || state.chess.isGameOver() || state.mode === 'trainer' || Boolean(state.clock.flagged);
  el.btnAnalyze.disabled = state.busy || state.chess.isGameOver() || state.editorActive;
  el.btnGameReview.disabled = state.reviewing || state.moves.length === 0 || state.editorActive;
}

export function updateStatusPill() {
  el.statusPill.classList.remove('status-loading', 'status-ready', 'status-error', 'status-busy');
  if (state.busy || state.streaming || state.reviewing) {
    el.statusPill.classList.add('status-busy');
    el.statusLabel.textContent = state.reviewing
      ? 'Wertet aus…'
      : state.streaming
        ? (state.mode === 'pure'
            ? (state.pureInfinite ? 'Reckless Max ∞…' : 'Reckless Max…')
            : (state.infiniteMode ? 'Unendlich-Analyse…' : 'Live-Analyse…'))
        : 'Berechnet…';
    el.engineBanner.hidden = true;
    return;
  }
  if (state.engineStatus.ready) {
    el.statusPill.classList.add('status-ready');
    el.statusLabel.textContent = state.engineStatus.engineName || 'Engine bereit';
    el.engineBanner.hidden = true;
    return;
  }
  if (state.engineStatus.error) {
    el.statusPill.classList.add('status-error');
    el.statusLabel.textContent = 'Engine nicht erreichbar';
    el.engineBannerText.textContent = `Engine-Fehler: ${state.engineStatus.error}`;
    el.engineBanner.hidden = false;
    return;
  }
  el.statusPill.classList.add('status-loading');
  el.statusLabel.textContent = 'Engine lädt…';
  el.engineBanner.hidden = true;
}

export function renderBookExplorer() {
  if (!el.bookExplorer || !el.bookExplorerMoves) return;
  if (
    state.mode === 'trainer' ||
    state.editorActive ||
    !Array.isArray(state.bookMoves) ||
    state.bookMoves.length === 0
  ) {
    el.bookExplorer.hidden = true;
    return;
  }
  const frag = document.createDocumentFragment();
  for (const m of state.bookMoves.slice(0, 8)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'book-pill';
    btn.title = `${m.eco ? `${m.eco} · ` : ''}${m.openingName || 'Eröffnungsbuch'}`;
    btn.textContent = `${formatSanDe(m.san)} `;
    const pct = document.createElement('span');
    pct.className = 'book-pct';
    pct.textContent = `${m.pct}%`;
    btn.appendChild(pct);
    if (m.sharp) {
      const sharp = document.createElement('span');
      sharp.textContent = ' ⚡';
      btn.appendChild(sharp);
    }
    btn.addEventListener('click', () => {
      cbs.onPlayCandidate({
        from: m.from,
        to: m.to,
        promotion: m.promotion || undefined,
        isBrilliantCandidate: false
      });
    });
    frag.appendChild(btn);
  }
  el.bookExplorerMoves.innerHTML = '';
  el.bookExplorerMoves.appendChild(frag);
  el.bookExplorer.hidden = false;
}

export function renderSettingsSummary() {
  if (!el.settingsSummaryText) return;
  const depthText = state.infiniteMode ? '∞' : `T${el.settingDepth?.value || 20}`;
  const pvText = `${el.settingMultiPV?.value || 6}PV`;
  const tolText = `${el.settingTolerance?.value || 35}cp`;
  const bookText = el.settingOpeningBook?.checked ? 'Buch ✓' : 'Buch ✗';
  const arrowText = state.compactArrows ? 'Kompakt-Pfeile' : 'Text-Pfeile';
  el.settingsSummaryText.textContent = `${depthText} · ${pvText} · ${tolText} · ${bookText} · ${arrowText}`;
}
