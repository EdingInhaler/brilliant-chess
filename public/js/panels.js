import { pieceDataUri, pieceNameDe } from '/pieces.js';
import { detectOpening } from '/openings.js';
import {
  CLS_COLORS,
  PIECE_VALS,
  START_FEN,
  cpToWhiteWinProb,
  el,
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

export function renderVerdict() {
  const r = state.analysis;
  const showPause = state.mode !== 'trainer' && (state.streaming || state.analysisPaused);
  if (el.btnPauseAnalysis) {
    el.btnPauseAnalysis.hidden = !showPause;
    el.btnPauseAnalysis.textContent = state.analysisPaused ? '▶ Weiter' : '⏸ Pause';
  }

  if (!r) {
    el.verdictPanel.classList.remove('is-brilliant', 'is-setup');
    el.verdictMotif.hidden = true;
    el.verdictVerified.hidden = true;
    el.verdictNps.hidden = true;
    if (el.wdlBarWrap) el.wdlBarWrap.hidden = true;
    el.verdictDepth.textContent = state.infiniteMode ? 'Tiefe ∞' : 'Tiefe –';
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
    return;
  }

  const isBril = Boolean(r.isBrilliant);
  const isSetup = !isBril && Boolean(r.isBrilliantSetup);
  el.verdictPanel.classList.toggle('is-brilliant', isBril);
  el.verdictPanel.classList.toggle('is-setup', isSetup);
  const depthText = r.verified && r.verifiedDepth
    ? `Tiefe ${r.depth || '–'}/${r.verifiedDepth}`
    : state.infiniteMode
      ? `Tiefe ${r.depth || '–'} (∞)`
      : `Tiefe ${r.depth || '–'}`;
  el.verdictDepth.textContent = depthText;
  el.verdictVerified.hidden = !r.verified;
  const telText = formatTelemetry(r.telemetry);
  const npsText = r.fromCache
    ? (telText ? `⚡ Cache · ${telText}` : '⚡ Cache')
    : telText;
  if (npsText) {
    el.verdictNps.textContent = npsText;
    el.verdictNps.hidden = false;
  } else {
    el.verdictNps.hidden = true;
  }

  if (el.wdlBarWrap && r.wdlWhite && Number.isFinite(r.wdlWhite.win)) {
    const wPct = Math.round(r.wdlWhite.win / 10);
    const dPct = Math.round(r.wdlWhite.draw / 10);
    const lPct = Math.max(0, 100 - wPct - dPct);
    el.wdlWin.style.width = `${wPct}%`;
    el.wdlDraw.style.width = `${dPct}%`;
    el.wdlLoss.style.width = `${lPct}%`;
    el.wdlWinTxt.textContent = `W ${wPct}%`;
    el.wdlDrawTxt.textContent = `R ${dPct}%`;
    el.wdlLossTxt.textContent = `S ${lPct}%`;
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
  el.btnApplyBest.hidden = state.mode !== 'analyze';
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
  const frag = document.createDocumentFragment();
  list.forEach((cand, idx) => {
    const plannedSac = cand.architect?.plannedSacrifice || cand.setup?.plannedSacrifice || null;
    const isRowSetup = !cand.isBrilliantCandidate &&
      (Boolean(plannedSac) || (chosenIsSetup && cand.move === chosenMove));
    const row = document.createElement('div');
    row.className = `pv-row${cand.isBrilliantCandidate ? ' is-brilliant' : isRowSetup ? ' is-setup' : ''}`;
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
    } else if (cand.sacrifice?.isSacrifice) {
      const tag = document.createElement('span');
      tag.className = 'tag-sac';
      tag.textContent = 'Opfer';
      moveWrap.appendChild(tag);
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
    if (pt.cls.type === 'brilliant' || pt.cls.type === 'blunder') {
      svg.appendChild(createSvgEl('circle', {
        cx: pt.x, cy: pt.y, r: 3.6,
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
      if (rev?.classification && ['book', 'brilliant', 'great', 'inaccuracy', 'mistake', 'blunder'].includes(rev.classification.type)) {
        const dot = document.createElement('span');
        dot.className = `cls-dot cls-${rev.classification.type}`;
        dot.textContent = rev.classification.symbol;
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
  if (active) active.scrollIntoView({ block: 'nearest' });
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

  const types = [
    ['book', '📖'], ['brilliant', '!!'], ['great', '!'], ['best', '★'],
    ['inaccuracy', '?!'], ['mistake', '?'], ['blunder', '??']
  ];
  el.reviewCounts.innerHTML = '';
  for (const [key, sym] of types) {
    const w = s.counts.w[key] || 0;
    const b = s.counts.b[key] || 0;
    if (w + b === 0) continue;
    const chip = document.createElement('span');
    chip.className = `rc-chip cls-${key}`;
    chip.textContent = `${sym} W:${w} / S:${b}`;
    el.reviewCounts.appendChild(chip);
  }

  el.reviewMoments.innerHTML = '';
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

export function renderTrainerPanel() {
  const list = getAllPuzzles();
  const p = getCurrentPuzzle();
  if (!p) return;
  el.trainerProgress.textContent = `${state.trainerIdx + 1} / ${list.length}`;
  el.trainerStreak.textContent = `Streak: ${state.trainerStreak}`;
  el.trainerTitle.textContent = p.title;
  el.trainerSub.textContent = `${p.player} · ${p.motif}`;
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
        ? (state.infiniteMode ? 'Unendlich-Analyse…' : 'Live-Analyse…')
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
