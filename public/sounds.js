// Dezent synthetisierte Web-Audio-Schachklänge (100% offline, keine Audio-Dateien)
let audioCtx = null;
let muted = false;

function ensureContext() {
  if (muted) return null;
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, duration, { type = 'sine', gain = 0.08, endFreq = null, delay = 0 } = {}) {
  const ctx = ensureContext();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== null) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
  }
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(gain, now + 0.01);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function setMuted(val) {
  muted = Boolean(val);
}

export function isMuted() {
  return muted;
}

export function unlockAudio() {
  ensureContext();
}

export function playSound(kind) {
  if (muted) return;
  switch (kind) {
    case 'move':
      playTone(230, 0.075, { type: 'triangle', gain: 0.09, endFreq: 140 });
      break;
    case 'capture':
      playTone(170, 0.095, { type: 'sawtooth', gain: 0.07, endFreq: 75 });
      playTone(340, 0.055, { type: 'triangle', gain: 0.05, endFreq: 190 });
      break;
    case 'castle':
      playTone(210, 0.065, { type: 'triangle', gain: 0.08, endFreq: 145 });
      playTone(260, 0.07, { type: 'triangle', gain: 0.08, endFreq: 165, delay: 0.08 });
      break;
    case 'check':
      playTone(540, 0.14, { type: 'triangle', gain: 0.085, endFreq: 420 });
      break;
    case 'brilliant':
      playTone(587.33, 0.22, { type: 'sine', gain: 0.075 });
      playTone(880, 0.26, { type: 'sine', gain: 0.07, delay: 0.07 });
      playTone(1174.66, 0.34, { type: 'sine', gain: 0.06, delay: 0.14 });
      break;
    case 'gameOver':
      playTone(392, 0.22, { type: 'triangle', gain: 0.07 });
      playTone(293.66, 0.32, { type: 'triangle', gain: 0.07, delay: 0.18 });
      break;
    case 'error':
      playTone(165, 0.14, { type: 'square', gain: 0.04, endFreq: 120 });
      break;
    default:
      break;
  }
}
