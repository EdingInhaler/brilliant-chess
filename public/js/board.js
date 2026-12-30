import { Chess } from '/vendor/chess.js';
import { getPieceSet, pieceDataUri, pieceNameDe } from '/pieces.js';
import {
  CLS_COLORS,
  FILES,
  RANKS,
  boardCells,
  el,
  formatSanDe,
  getCurrentPuzzle,
  getLastViewedMove,
  isHumanTurn,
  squareCenterSvg,
  squareToGrid,
  state
} from './state.js';

export function buildBoardDomOnce() {
  el.board.innerHTML = '';
  boardCells.length = 0;
  for (let i = 0; i < 64; i++) {
    const cell = document.createElement('div');
    cell.className = 'square';
    const rankLabel = document.createElement('span');
    rankLabel.className = 'coord-rank';
    const fileLabel = document.createElement('span');
    fileLabel.className = 'coord-file';
    const img = document.createElement('img');
    img.className = 'piece-img';
    img.draggable = false;
    img.hidden = true;
    cell.append(rankLabel, fileLabel, img);
    el.board.appendChild(cell);
    boardCells.push({ el: cell, rankLabel, fileLabel, img, currentCode: '' });
  }
}

function findCheckedKingSquare(chess) {
  if (!chess.isCheck()) return null;
  const turn = chess.turn();
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq && sq.type === 'k' && sq.color === turn) return sq.square;
    }
  }
  return null;
}

export function animatePieceSlide(fromSq, toSq) {
  const fromCell = el.board.querySelector(`[data-square="${fromSq}"]`);
  const toCell = el.board.querySelector(`[data-square="${toSq}"]`);
  if (!fromCell || !toCell) return;
  const img = toCell.querySelector('.piece-img');
  if (!img || img.hidden) return;
  const fRect = fromCell.getBoundingClientRect();
  const tRect = toCell.getBoundingClientRect();
  const dx = fRect.left - tRect.left;
  const dy = fRect.top - tRect.top;
  if (Math.hypot(dx, dy) < 2) return;

  img.style.transition = 'none';
  img.style.transform = `translate(${dx}px, ${dy}px)`;
  img.getBoundingClientRect();
  requestAnimationFrame(() => {
    img.style.transition = 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1)';
    img.style.transform = 'translate(0, 0)';
  });
}

export function renderBoard(animateMove = null) {
  const ranks = state.orientation === 'w' ? RANKS : [...RANKS].reverse();
  const files = state.orientation === 'w' ? FILES : [...FILES].reverse();
  const inEditor = state.editorActive;
  const checkedKing = inEditor ? null : findCheckedKingSquare(state.chess);
  const legalMap = inEditor ? new Map() : new Map(state.legalTargets.map((m) => [m.to, m]));
  const lastMv = inEditor ? null : getLastViewedMove();
  const puzzle = !inEditor && state.mode === 'trainer' ? getCurrentPuzzle() : null;
  const hintSquare = puzzle && !state.trainerSolved && state.trainerHintLevel >= 1
    ? puzzle.hintPieceSquare
    : null;
  const brainActive = !inEditor && state.mode === 'play' && state.handAndBrain && state.brainPiece && !state.brainLoading && isHumanTurn();
  if (el.board) {
    el.board.classList.toggle('is-blindfold', Boolean(state.blindfold));
    el.board.classList.toggle('is-peeking', Boolean(state.blindfoldPeeking));
  }

  let idx = 0;
  for (let rIdx = 0; rIdx < 8; rIdx++) {
    const rank = ranks[rIdx];
    for (let fIdx = 0; fIdx < 8; fIdx++) {
      const file = files[fIdx];
      const square = `${file}${rank}`;
      const cellObj = boardCells[idx++];
      const isLight = (FILES.indexOf(file) + parseInt(rank, 10)) % 2 === 1;
      const cellEl = cellObj.el;

      cellEl.dataset.square = square;
      cellEl.className = `square ${isLight ? 'light' : 'dark'}`;

      if (!inEditor) {
        if (lastMv && (lastMv.from === square || lastMv.to === square)) {
          cellEl.classList.add('last-move');
        }
        if (state.selectedSquare === square) {
          cellEl.classList.add('selected');
        }
        if (hintSquare === square) {
          cellEl.classList.add('hint-pulse');
        }
        if (checkedKing === square) {
          cellEl.classList.add('in-check');
        }
        const pmList = Array.isArray(state.premoveQueue) && state.premoveQueue.length > 0
          ? state.premoveQueue
          : (state.premove ? [state.premove] : []);
        if (pmList.some((pm) => pm.from === square || pm.to === square)) {
          cellEl.classList.add('premove-sq');
        } else if (state.premoveFrom === square) {
          cellEl.classList.add('premove-sel');
        }
        const targetMove = legalMap.get(square);
        if (targetMove) {
          cellEl.classList.add(targetMove.captured ? 'legal-capture' : 'legal-dot');
        }
      }

      cellObj.rankLabel.textContent = fIdx === 0 ? rank : '';
      cellObj.fileLabel.textContent = rIdx === 7 ? file : '';

      let code = '';
      let pieceType = '';
      let pieceColor = '';
      if (inEditor) {
        code = state.editorBoard.get(square) || '';
        if (code) {
          pieceColor = code[0];
          pieceType = code[1];
        }
      } else {
        const piece = state.chess.get(square);
        if (piece) {
          pieceColor = piece.color;
          pieceType = piece.type;
          code = `${pieceColor}${pieceType}`;
        }
      }

      if (brainActive && pieceColor === state.chess.turn() && pieceType === state.brainPiece) {
        cellEl.classList.add('is-brain-piece');
      }

      const cachedKey = code ? `${getPieceSet()}:${code}` : '';
      if (cellObj.currentCode !== cachedKey) {
        cellObj.currentCode = cachedKey;
        if (code) {
          cellObj.img.src = pieceDataUri(code);
          cellObj.img.alt = `${pieceColor === 'w' ? 'Weißer' : 'Schwarzer'} ${pieceNameDe(pieceType)}`;
          cellObj.img.hidden = false;
        } else {
          cellObj.img.hidden = true;
          cellObj.img.removeAttribute('src');
        }
      }

      const isDragOrigin = Boolean(!inEditor && state.drag && state.drag.from === square && state.drag.active);
      cellObj.img.classList.toggle('is-dragging-origin', isDragOrigin);
    }
  }

  if (!inEditor && animateMove && animateMove.from && animateMove.to) {
    animatePieceSlide(animateMove.from, animateMove.to);
  }

  renderOverlay();
}

function createSvgElement(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

const ARROW_STYLES = {
  brilliant: { fill: '#1baca6', pillBg: '#128580', pillStroke: '#ffffff', text: '#ffffff', shaftWidth: 15, headWidth: 38, headLen: 33 },
  setup: { fill: 'rgba(245, 166, 35, 0.92)', pillBg: '#2b2416', pillStroke: '#f7c631', text: '#fff5d6', shaftWidth: 14, headWidth: 36, headLen: 31 },
  best: { fill: 'rgba(129, 182, 76, 0.92)', pillBg: '#262522', pillStroke: '#81b64c', text: '#ffffff', shaftWidth: 13, headWidth: 34, headLen: 30 },
  last: { fill: 'rgba(245, 170, 0, 0.88)', pillBg: '#262522', pillStroke: '#f5aa00', text: '#ffffff', shaftWidth: 13, headWidth: 34, headLen: 30 },
  alt: { fill: 'rgba(92, 139, 176, 0.72)', pillBg: 'rgba(38, 37, 34, 0.92)', pillStroke: 'rgba(130, 178, 214, 0.72)', text: '#ffffff', shaftWidth: 10, headWidth: 27, headLen: 24 },
  followup: { fill: 'rgba(92, 139, 176, 0.82)', pillBg: 'rgba(38, 37, 34, 0.94)', pillStroke: 'rgba(160, 200, 230, 0.75)', text: '#ffffff', shaftWidth: 11, headWidth: 30, headLen: 26 },
  threat: { fill: 'rgba(202, 52, 49, 0.92)', pillBg: '#3b1514', pillStroke: '#e05b58', text: '#ffffff', shaftWidth: 12, headWidth: 32, headLen: 28 },
  userGreen: { fill: 'rgba(255, 170, 0, 0.82)', pillBg: '', pillStroke: '', text: '', shaftWidth: 14, headWidth: 36, headLen: 30 },
  userRed: { fill: 'rgba(202, 52, 49, 0.84)', pillBg: '', pillStroke: '', text: '', shaftWidth: 14, headWidth: 36, headLen: 30 },
  userTeal: { fill: 'rgba(27, 172, 166, 0.84)', pillBg: '', pillStroke: '', text: '', shaftWidth: 14, headWidth: 36, headLen: 30 }
};

function drawArrowInto(container, { from, to, label = '', variant = 'best', labelPos = 0.54, dashed = false }, placedLabels = []) {
  const style = ARROW_STYLES[variant] || ARROW_STYLES.best;
  const a = squareCenterSvg(from, state.orientation);
  const b = squareCenterSvg(to, state.orientation);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;

  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const trimStart = Math.min(18, len * 0.14);
  const trimEnd = Math.min(16, len * 0.12);
  const x1 = a.x + ux * trimStart;
  const y1 = a.y + uy * trimStart;
  const tipX = b.x - ux * trimEnd;
  const tipY = b.y - uy * trimEnd;
  const headLen = Math.min(style.headLen, Math.hypot(tipX - x1, tipY - y1) * 0.55);
  const baseX = tipX - ux * headLen;
  const baseY = tipY - uy * headLen;
  const hw = style.shaftWidth / 2;
  const headHw = style.headWidth / 2;

  if (dashed) {
    container.appendChild(
      createSvgElement('line', {
        x1, y1, x2: baseX, y2: baseY,
        stroke: style.fill,
        'stroke-width': style.shaftWidth,
        'stroke-dasharray': '14 10',
        'stroke-linecap': 'round'
      })
    );
    container.appendChild(
      createSvgElement('polygon', {
        points: `${baseX + px * headHw},${baseY + py * headHw} ${tipX},${tipY} ${baseX - px * headHw},${baseY - py * headHw}`,
        fill: style.fill
      })
    );
  } else {
    const d = [
      `M ${x1 + px * hw} ${y1 + py * hw}`,
      `L ${baseX + px * hw} ${baseY + py * hw}`,
      `L ${baseX + px * headHw} ${baseY + py * headHw}`,
      `L ${tipX} ${tipY}`,
      `L ${baseX - px * headHw} ${baseY - py * headHw}`,
      `L ${baseX - px * hw} ${baseY - py * hw}`,
      `L ${x1 - px * hw} ${y1 - py * hw}`,
      'Z'
    ].join(' ');
    container.appendChild(createSvgElement('path', { d, fill: style.fill }));
  }

  if (!label) return;
  const isCompact = variant === 'alt';
  const fontSize = isCompact ? 16 : 18;
  const pillH = isCompact ? 25 : 29;
  const pillW = Math.max(isCompact ? 44 : 52, label.length * (isCompact ? 10.6 : 11.6) + 16);

  let lx = Math.max(pillW / 2 + 8, Math.min(792 - pillW / 2, x1 + (tipX - x1) * labelPos));
  let ly = Math.max(pillH / 2 + 8, Math.min(792 - pillH / 2, y1 + (tipY - y1) * labelPos));

  for (let tries = 0; tries < 4; tries++) {
    const hit = placedLabels.some(
      (r) => Math.abs(lx - r.x) < (pillW + r.w) / 2 + 4 && Math.abs(ly - r.y) < (pillH + r.h) / 2 + 2
    );
    if (!hit) break;
    const shift = (tries % 2 === 0 ? -1 : 1) * (Math.floor(tries / 2) + 1) * (pillH + 6);
    ly = Math.max(pillH / 2 + 8, Math.min(792 - pillH / 2, ly + shift));
  }
  placedLabels.push({ x: lx, y: ly, w: pillW, h: pillH });

  const g = createSvgElement('g');
  g.appendChild(
    createSvgElement('rect', {
      x: lx - pillW / 2, y: ly - pillH / 2, width: pillW, height: pillH,
      rx: 8, fill: style.pillBg, stroke: style.pillStroke, 'stroke-width': 2
    })
  );
  const t = createSvgElement('text', {
    x: lx, y: ly + fontSize * 0.35, 'text-anchor': 'middle', fill: style.text,
    'font-family': "'JetBrains Mono', Inter, sans-serif", 'font-size': fontSize, 'font-weight': 700
  });
  t.textContent = label;
  g.appendChild(t);
  el.overlayLabels.appendChild(g);
}

function drawBadge(square, symbol, color = '#1baca6') {
  const { col, row } = squareToGrid(square, state.orientation);
  const cx = col * 100 + 82;
  const cy = row * 100 + 18;
  const g = createSvgElement('g');
  g.appendChild(createSvgElement('circle', { cx, cy, r: 20, fill: color, stroke: '#f2ece1', 'stroke-width': 3 }));
  const text = createSvgElement('text', {
    x: cx, y: cy + 7, 'text-anchor': 'middle', fill: '#ffffff',
    'font-family': 'Inter, sans-serif', 'font-size': symbol.length > 1 ? 16 : 20, 'font-weight': 800
  });
  text.textContent = symbol;
  g.appendChild(text);
  el.overlayBadges.appendChild(g);
}

export function buildPreviewLine(cand, { maxPlies = null } = {}) {
  const line = [];
  const planned = cand?.architect?.plannedSacrifice || cand?.setup?.plannedSacrifice || null;
  const pv = Array.isArray(cand?.pv) && cand.pv.length > 0 ? cand.pv : (cand?.move ? [cand.move] : []);
  const limit = maxPlies
    ? Math.min(maxPlies, 10)
    : (planned ? Math.min(6, planned.plyOffset + 1) : 3);
  let clone;
  try { clone = new Chess(state.chess.fen()); } catch { return line; }
  for (let i = 0; i < Math.min(pv.length, limit); i++) {
    const uci = pv[i];
    if (!uci || uci.length < 4) break;
    let moved;
    try {
      moved = clone.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
    } catch { break; }
    if (!moved) break;
    const isTopBril = i === 0 && cand.isBrilliantCandidate;
    const isPlannedSacStep = Boolean(planned && i === planned.plyOffset);
    const isBrilStep = isTopBril || isPlannedSacStep;
    const isSetupStart = i === 0 && Boolean(planned) && !isTopBril;
    line.push({
      from: moved.from,
      to: moved.to,
      label: `${i + 1}. ${formatSanDe(moved.san)}${isBrilStep ? '!!' : ''}`,
      variant: isBrilStep ? 'brilliant' : isSetupStart ? 'setup' : (i === 0 ? 'best' : 'followup'),
      dashed: i > 0 && !isPlannedSacStep,
      isBrilliant: isBrilStep,
      labelPos: i % 2 === 0 ? 0.56 : 0.42
    });
  }
  if (planned && planned.plyOffset >= limit && planned.plyOffset < pv.length) {
    let targetMove = null;
    for (let i = limit; i <= planned.plyOffset; i++) {
      const uci = pv[i];
      if (!uci || uci.length < 4) { targetMove = null; break; }
      try {
        targetMove = clone.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
      } catch { targetMove = null; break; }
      if (!targetMove) break;
    }
    if (targetMove) {
      line.push({
        from: targetMove.from,
        to: targetMove.to,
        label: `Z${planned.inMoves}: ${formatSanDe(planned.san)}!!`,
        variant: 'brilliant',
        dashed: true,
        isBrilliant: true,
        labelPos: 0.52
      });
    }
  }
  return line;
}

function drawTopCandidateArrows(result, placedLabels, badgedSquares) {
  if (!result?.candidates?.length) return;
  const top = result.candidates.slice(0, 3);
  const chosenCand = result.candidates.find((c) => c.move === result.move) || result.candidates[0];
  if (chosenCand && !top.some((c) => c.move === chosenCand.move)) {
    top[top.length - 1] = chosenCand;
  }
  const chosenIdx = top.findIndex((c) => c.move === chosenCand?.move);
  if (chosenIdx > 0) {
    const [picked] = top.splice(chosenIdx, 1);
    top.unshift(picked);
  }

  const offsets = [0.56, 0.42, 0.68];
  const compact = Boolean(state.compactArrows);
  for (let i = top.length - 1; i >= 0; i--) {
    const cand = top[i];
    const isPrimary = cand.move === chosenCand?.move;
    const isBril = Boolean(cand.isBrilliantCandidate);
    const isSetup = isPrimary && Boolean(result.isBrilliantSetup) && !result.isBrilliant && !isBril;
    drawArrowInto(
      el.overlayArrows,
      {
        from: cand.from,
        to: cand.to,
        label: compact ? (isBril ? '!!' : isSetup ? '→!!' : '') : `${formatSanDe(cand.san)}${isBril ? '!!' : isSetup ? ' →!!' : ''}`,
        variant: isBril ? 'brilliant' : isSetup ? 'setup' : isPrimary ? 'best' : 'alt',
        labelPos: offsets[i] ?? 0.54
      },
      placedLabels
    );
    if (isBril && !badgedSquares.has(cand.to)) {
      drawBadge(cand.to, '!!', CLS_COLORS.brilliant);
      badgedSquares.add(cand.to);
    }
  }
}

export function renderOverlay() {
  el.overlayUserHighlights.innerHTML = '';
  el.overlayArrows.innerHTML = '';
  el.overlayUserArrows.innerHTML = '';
  el.overlayLabels.innerHTML = '';
  el.overlayBadges.innerHTML = '';

  if (state.editorActive) return;

  for (const [sq, color] of state.userHighlights.entries()) {
    const { col, row } = squareToGrid(sq, state.orientation);
    el.overlayUserHighlights.appendChild(
      createSvgElement('rect', { x: col * 100, y: row * 100, width: 100, height: 100, fill: color })
    );
  }
  for (const ua of state.userArrows) {
    drawArrowInto(el.overlayUserArrows, { from: ua.from, to: ua.to, variant: ua.variant });
  }
  const pmArrows = Array.isArray(state.premoveQueue) && state.premoveQueue.length > 0
    ? state.premoveQueue
    : (state.premove ? [state.premove] : []);
  for (const pm of pmArrows) {
    if (pm.from && pm.to) {
      drawArrowInto(el.overlayUserArrows, {
        from: pm.from,
        to: pm.to,
        variant: 'threat',
        dashed: true
      });
    }
  }

  const placedLabels = [];
  const badgedSquares = new Set();
  const lastMv = getLastViewedMove();

  const rev = state.reviewByPly.get(state.viewPly);
  if (state.retryMode) {
    const rm = state.retryMode;
    if (rm.solved && rm.bestMove?.length >= 4) {
      drawArrowInto(el.overlayArrows, {
        from: rm.bestMove.slice(0, 2),
        to: rm.bestMove.slice(2, 4),
        label: formatSanDe(rm.bestSan || ''),
        variant: 'best'
      }, placedLabels);
      drawBadge(rm.bestMove.slice(2, 4), '★', CLS_COLORS.best);
    } else if (rm.hintShown && rm.bestMove?.length >= 2) {
      const { col, row } = squareToGrid(rm.bestMove.slice(0, 2), state.orientation);
      el.overlayUserHighlights.appendChild(
        createSvgElement('rect', { x: col * 100, y: row * 100, width: 100, height: 100, fill: 'rgba(129, 182, 76, 0.50)' })
      );
    }
    return;
  }

  if (state.showMoves) {
    const sm = state.showMoves;
    const stepUci = sm.stepIdx > 0 ? sm.lineUci[sm.stepIdx - 1] : null;
    const stepSan = sm.stepIdx > 0 ? sm.lineSan[sm.stepIdx - 1] : '';
    if (stepUci?.length >= 4 && state.showArrows) {
      drawArrowInto(el.overlayArrows, {
        from: stepUci.slice(0, 2),
        to: stepUci.slice(2, 4),
        label: formatSanDe(stepSan),
        variant: 'best'
      }, placedLabels);
    }
    return;
  }

  if (rev?.classification && lastMv) {
    drawBadge(lastMv.to, rev.classification.symbol, CLS_COLORS[rev.classification.type] || '#1baca6');
    badgedSquares.add(lastMv.to);
  } else if (lastMv?.isBrilliant) {
    drawBadge(lastMv.to, '!!', CLS_COLORS.brilliant);
    badgedSquares.add(lastMv.to);
  }

  if (state.mode === 'trainer') {
    const puzzle = getCurrentPuzzle();
    if (puzzle && !state.trainerSolved && state.trainerHintLevel >= 2) {
      drawArrowInto(
        el.overlayArrows,
        {
          from: puzzle.solutionUci.slice(0, 2),
          to: puzzle.solutionUci.slice(2, 4),
          label: '!!',
          variant: 'brilliant'
        },
        placedLabels
      );
      drawBadge(puzzle.solutionUci.slice(2, 4), '!!', CLS_COLORS.brilliant);
    }
    return;
  }

  if (!state.showArrows) return;

  if (state.previewLine?.length) {
    for (let i = state.previewLine.length - 1; i >= 0; i--) {
      const step = state.previewLine[i];
      drawArrowInto(el.overlayArrows, step, placedLabels);
      if (step.isBrilliant && !badgedSquares.has(step.to)) {
        drawBadge(step.to, '!!', CLS_COLORS.brilliant);
        badgedSquares.add(step.to);
      }
    }
  } else if (state.mode === 'analyze' || state.mode === 'pure') {
    if (state.analysis) drawTopCandidateArrows(state.analysis, placedLabels, badgedSquares);
    else if (lastMv) drawArrowInto(el.overlayArrows, { from: lastMv.from, to: lastMv.to, label: lastMv.sanDe, variant: lastMv.isBrilliant ? 'brilliant' : 'last' }, placedLabels);
  } else if (state.showHintArrows && state.analysis && isHumanTurn()) {
    drawTopCandidateArrows(state.analysis, placedLabels, badgedSquares);
  } else if (lastMv) {
    drawArrowInto(el.overlayArrows, { from: lastMv.from, to: lastMv.to, label: `${lastMv.sanDe}${lastMv.isBrilliant ? '!!' : ''}`, variant: lastMv.isBrilliant ? 'brilliant' : 'last' }, placedLabels);
  }

  // Chess.com-Style: bei Ungenauigkeit/Fehler/Verpasster Chance/Patzer den besseren Zug grün als Pfeil zeigen
  if (
    !state.previewLine?.length &&
    rev?.classification &&
    ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(rev.classification.type) &&
    rev.classification.bestMove?.length >= 4 &&
    rev.classification.bestMove !== lastMv?.uci
  ) {
    drawArrowInto(
      el.overlayArrows,
      {
        from: rev.classification.bestMove.slice(0, 2),
        to: rev.classification.bestMove.slice(2, 4),
        label: `Bester: ${formatSanDe(rev.classification.bestSan || '')}`,
        variant: 'best',
        dashed: true,
        labelPos: 0.45
      },
      placedLabels
    );
  }

  if (state.showThreat && state.threatMove) {
    drawArrowInto(
      el.overlayArrows,
      {
        from: state.threatMove.from,
        to: state.threatMove.to,
        label: `Drohung: ${formatSanDe(state.threatMove.san)}`,
        variant: 'threat',
        dashed: true,
        labelPos: 0.5
      },
      placedLabels
    );
  }
}

export function createDragGhost(code, clientX, clientY) {
  const ghost = document.createElement('img');
  ghost.className = 'drag-ghost';
  ghost.src = pieceDataUri(code);
  const sqSize = el.board.getBoundingClientRect().width / 8;
  ghost.style.width = `${sqSize * 0.96}px`;
  ghost.style.height = `${sqSize * 0.96}px`;
  ghost.style.left = `${clientX}px`;
  ghost.style.top = `${clientY}px`;
  if (state.blindfold && !state.blindfoldPeeking) {
    ghost.style.opacity = '0';
  }
  document.body.appendChild(ghost);
  return ghost;
}

export function squareFromPoint(clientX, clientY) {
  const rect = el.board.getBoundingClientRect();
  if (clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return null;
  const col = Math.floor(((clientX - rect.left) / rect.width) * 8);
  const row = Math.floor(((clientY - rect.top) / rect.height) * 8);
  const file = state.orientation === 'w' ? FILES[col] : FILES[7 - col];
  const rank = state.orientation === 'w' ? RANKS[row] : RANKS[7 - row];
  return `${file}${rank}`;
}
