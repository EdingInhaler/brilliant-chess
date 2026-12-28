import { state, el } from './state.js';

export const TIME_CONTROLS = {
  none: { label: 'Ohne Uhr', baseMs: 0, incMs: 0 },
  '3+2': { label: '3+2 Blitz', baseMs: 180000, incMs: 2000 },
  '5+0': { label: '5+0 Blitz', baseMs: 300000, incMs: 0 },
  '10+0': { label: '10+0 Rapid', baseMs: 600000, incMs: 0 },
  '15+10': { label: '15+10 Rapid', baseMs: 900000, incMs: 10000 }
};

let onFlagCb = null;

export function setClockCallbacks({ onFlag }) {
  onFlagCb = onFlag;
}

export function formatClock(ms) {
  const clamped = Math.max(0, Math.floor(ms));
  const totalSec = Math.ceil(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function stopClock() {
  if (state.clock.timerId) {
    clearInterval(state.clock.timerId);
    state.clock.timerId = null;
  }
  state.clock.activeColor = null;
}

export function setTimeControl(controlId) {
  const spec = TIME_CONTROLS[controlId] || TIME_CONTROLS.none;
  stopClock();
  state.clock.controlId = TIME_CONTROLS[controlId] ? controlId : 'none';
  state.clock.baseMs = spec.baseMs;
  state.clock.incMs = spec.incMs;
  state.clock.wMs = spec.baseMs;
  state.clock.bMs = spec.baseMs;
  state.clock.flagged = null;
  state.clock.lastTick = 0;
  if (el.selectClock) el.selectClock.value = state.clock.controlId;
  renderClocks();
}

export function resetClock() {
  setTimeControl(state.clock.controlId);
}

function tickClock() {
  const clk = state.clock;
  if (!clk.activeColor || clk.flagged || clk.baseMs <= 0) return;
  const now = performance.now();
  const delta = Math.max(0, now - clk.lastTick);
  clk.lastTick = now;

  if (clk.activeColor === 'w') {
    clk.wMs = Math.max(0, clk.wMs - delta);
    if (clk.wMs === 0) {
      clk.flagged = 'w';
      stopClock();
      renderClocks();
      onFlagCb?.('w');
      return;
    }
  } else {
    clk.bMs = Math.max(0, clk.bMs - delta);
    if (clk.bMs === 0) {
      clk.flagged = 'b';
      stopClock();
      renderClocks();
      onFlagCb?.('b');
      return;
    }
  }
  renderClocks();
}

export function startClock(turnColor) {
  const clk = state.clock;
  if (clk.baseMs <= 0 || clk.flagged || state.mode !== 'play') return;
  clk.activeColor = turnColor === 'b' ? 'b' : 'w';
  clk.lastTick = performance.now();
  if (!clk.timerId) {
    clk.timerId = setInterval(tickClock, 200);
  }
  renderClocks();
}

export function onMoveCompleted(moverColor) {
  const clk = state.clock;
  if (clk.baseMs <= 0 || clk.flagged || state.mode !== 'play') return;
  if (clk.activeColor) {
    tickClock();
    if (clk.flagged) return;
  }
  if (clk.incMs > 0) {
    if (moverColor === 'w') clk.wMs += clk.incMs;
    else clk.bMs += clk.incMs;
  }
  if (state.chess.isGameOver()) {
    stopClock();
    renderClocks();
    return;
  }
  startClock(state.chess.turn());
}

export function getClockRemainingMs(color) {
  if (state.clock.baseMs <= 0) return 0;
  return color === 'w' ? state.clock.wMs : state.clock.bMs;
}

export function renderClocks() {
  if (!el.clockTop || !el.clockBottom) return;
  const visible = state.clock.baseMs > 0 && state.mode === 'play';
  el.clockTop.hidden = !visible;
  el.clockBottom.hidden = !visible;
  if (!visible) return;

  const topColor = state.orientation === 'w' ? 'b' : 'w';
  const botColor = state.orientation === 'w' ? 'w' : 'b';
  const apply = (node, color) => {
    const ms = color === 'w' ? state.clock.wMs : state.clock.bMs;
    node.textContent = formatClock(ms);
    node.classList.toggle('is-active', state.clock.activeColor === color && !state.clock.flagged);
    node.classList.toggle('is-low', ms > 0 && ms <= 15000 || state.clock.flagged === color);
  };
  apply(el.clockTop, topColor);
  apply(el.clockBottom, botColor);
}
