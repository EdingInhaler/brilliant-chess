import { Chess } from '/vendor/chess.js';
import { pieceDataUri, pieceNameDe } from '/pieces.js';
import { FILES, RANKS, START_FEN, el, showToast, state } from './state.js';
import { renderBoard } from './board.js';

const PALETTE_TOOLS = [
  'wk', 'wq', 'wr', 'wb', 'wn', 'wp', 'erase',
  'bk', 'bq', 'br', 'bb', 'bn', 'bp', 'move'
];

let cbs = { onApplyFen: () => {}, onRenderAll: () => {} };

export function setEditorCallbacks(callbacks) {
  cbs = { ...cbs, ...callbacks };
}

function loadBoardMapFromChess(chess) {
  state.editorBoard.clear();
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq) state.editorBoard.set(sq.square, `${sq.color}${sq.type}`);
    }
  }
  state.editorTurn = chess.turn();
  el.editorTurn.value = state.editorTurn;
  const parts = chess.fen().split(/\s+/);
  const castling = parts[2] || '-';
  el.editorCk.checked = castling.includes('K');
  el.editorCq.checked = castling.includes('Q');
  el.editorBk.checked = castling.includes('k');
  el.editorBq.checked = castling.includes('q');
}

export function buildEditorFen() {
  const rows = [];
  for (const rank of RANKS) {
    let empty = 0;
    let rowStr = '';
    for (const file of FILES) {
      const code = state.editorBoard.get(`${file}${rank}`);
      if (!code) {
        empty += 1;
      } else {
        if (empty > 0) {
          rowStr += String(empty);
          empty = 0;
        }
        rowStr += code[0] === 'w' ? code[1].toUpperCase() : code[1].toLowerCase();
      }
    }
    if (empty > 0) rowStr += String(empty);
    rows.push(rowStr);
  }
  let castling = '';
  if (el.editorCk.checked) castling += 'K';
  if (el.editorCq.checked) castling += 'Q';
  if (el.editorBk.checked) castling += 'k';
  if (el.editorBq.checked) castling += 'q';
  if (!castling) castling = '-';
  const turn = el.editorTurn.value === 'b' ? 'b' : 'w';
  return `${rows.join('/')} ${turn} ${castling} - 0 1`;
}

export function validateEditorPosition() {
  let wk = 0;
  let bk = 0;
  for (const [sq, code] of state.editorBoard.entries()) {
    if (code === 'wk') wk += 1;
    if (code === 'bk') bk += 1;
    if (code[1] === 'p' && (sq[1] === '1' || sq[1] === '8')) {
      return { ok: false, error: `Kein Bauer auf Reihe ${sq[1]} erlaubt (${sq}).` };
    }
  }
  if (wk !== 1 || bk !== 1) {
    return { ok: false, error: `Genau 1 weißer (${wk}) und 1 schwarzer (${bk}) König nötig.` };
  }
  const fen = buildEditorFen();
  try {
    const c = new Chess(fen);
    void c;
    return { ok: true, fen };
  } catch (err) {
    return { ok: false, error: `Ungültige Stellung: ${err.message}` };
  }
}

function updateEditorStatus() {
  const res = validateEditorPosition();
  if (res.ok) {
    el.editorStatus.className = 'muted-meta is-ok';
    el.editorStatus.textContent = 'Stellung gültig — bereit zur Analyse.';
    el.btnEditorApply.disabled = false;
  } else {
    el.editorStatus.className = 'muted-meta is-err';
    el.editorStatus.textContent = res.error;
    el.btnEditorApply.disabled = true;
  }
}

export function renderEditorPalette() {
  el.editorPalette.innerHTML = '';
  for (const tool of PALETTE_TOOLS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `editor-tool-btn${state.editorTool === tool ? ' active' : ''}`;
    if (tool === 'erase') {
      btn.textContent = '✕';
      btn.title = 'Figur löschen';
    } else if (tool === 'move') {
      btn.textContent = '⇄';
      btn.title = 'Feld leeren / klicken';
    } else {
      const img = document.createElement('img');
      img.src = pieceDataUri(tool);
      img.alt = `${tool[0] === 'w' ? 'Weiß' : 'Schwarz'} ${pieceNameDe(tool[1])}`;
      btn.title = img.alt;
      btn.appendChild(img);
    }
    btn.addEventListener('click', () => {
      state.editorTool = tool;
      renderEditorPalette();
    });
    el.editorPalette.appendChild(btn);
  }
}

export function openEditor() {
  if (el.onlineImportPanel) el.onlineImportPanel.hidden = true;
  if (el.btnOnlineImport) el.btnOnlineImport.classList.remove('active');
  state.editorActive = true;
  el.editorPanel.hidden = false;
  el.btnBoardEditor.classList.add('active');
  loadBoardMapFromChess(state.chess);
  renderEditorPalette();
  updateEditorStatus();
  cbs.onRenderAll();
}

export function closeEditor() {
  state.editorActive = false;
  el.editorPanel.hidden = true;
  el.btnBoardEditor.classList.remove('active');
  cbs.onRenderAll();
}

export function handleEditorSquareClick(square, isRightClick = false) {
  if (isRightClick || state.editorTool === 'erase' || state.editorTool === 'move') {
    state.editorBoard.delete(square);
  } else {
    const cur = state.editorBoard.get(square);
    if (cur === state.editorTool) state.editorBoard.delete(square);
    else state.editorBoard.set(square, state.editorTool);
  }
  updateEditorStatus();
  renderBoard();
}

export function initEditor() {
  el.btnBoardEditor.addEventListener('click', () => {
    if (state.editorActive) closeEditor();
    else openEditor();
  });
  el.btnEditorCancel.addEventListener('click', () => closeEditor());
  el.btnEditorStart.addEventListener('click', () => {
    loadBoardMapFromChess(new Chess(START_FEN));
    updateEditorStatus();
    renderBoard();
  });
  el.btnEditorKings.addEventListener('click', () => {
    state.editorBoard.clear();
    state.editorBoard.set('e1', 'wk');
    state.editorBoard.set('e8', 'bk');
    el.editorCk.checked = false;
    el.editorCq.checked = false;
    el.editorBk.checked = false;
    el.editorBq.checked = false;
    updateEditorStatus();
    renderBoard();
  });
  el.btnEditorClear.addEventListener('click', () => {
    state.editorBoard.clear();
    el.editorCk.checked = false;
    el.editorCq.checked = false;
    el.editorBk.checked = false;
    el.editorBq.checked = false;
    updateEditorStatus();
    renderBoard();
  });
  [el.editorTurn, el.editorCk, el.editorCq, el.editorBk, el.editorBq].forEach((ctrl) => {
    ctrl.addEventListener('change', updateEditorStatus);
  });
  el.btnEditorApply.addEventListener('click', () => {
    const res = validateEditorPosition();
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    state.editorActive = false;
    el.editorPanel.hidden = true;
    el.btnBoardEditor.classList.remove('active');
    cbs.onApplyFen(res.fen);
  });
}
