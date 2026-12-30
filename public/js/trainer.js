import { Chess } from '/vendor/chess.js';
import { playSound } from '/sounds.js';
import { BRILLIANT_PUZZLES } from '/puzzles.js';
import { getDailyChallengeIndex, getTodayDateKey } from '/handicap.js';
import {
  DAILY_CHALLENGE_KEY,
  TRAINER_SOLVED_KEY,
  TRAINER_STREAK_KEY,
  el,
  formatSanDe,
  getAllPuzzles,
  getCurrentPuzzle,
  saveJsonStorage,
  state
} from './state.js';

let cbs = { renderAll: () => {}, stopStream: () => {} };

export function setTrainerCallbacks(callbacks) {
  cbs = { ...cbs, ...callbacks };
}

function getYesterdayDateKey() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return getTodayDateKey(d);
}

function getDailyPuzzleInfo() {
  const today = getTodayDateKey();
  const idx = getDailyChallengeIndex(today, BRILLIANT_PUZZLES.length);
  return { today, idx, puzzle: BRILLIANT_PUZZLES[idx] || null };
}

function markDailySolvedIfMatches(puzzleId) {
  const { today, puzzle } = getDailyPuzzleInfo();
  if (!puzzle || puzzleId !== puzzle.id) return;
  const dc = state.dailyChallenge && typeof state.dailyChallenge === 'object'
    ? state.dailyChallenge
    : { lastSolvedDate: null, streak: 0, solvedDates: [] };
  if (dc.lastSolvedDate !== today) {
    const yesterday = getYesterdayDateKey();
    const nextStreak = dc.lastSolvedDate === yesterday ? (Number(dc.streak) || 0) + 1 : 1;
    const solvedDates = Array.isArray(dc.solvedDates) ? [...dc.solvedDates] : [];
    if (!solvedDates.includes(today)) solvedDates.push(today);
    state.dailyChallenge = {
      lastSolvedDate: today,
      streak: nextStreak,
      solvedDates: solvedDates.slice(-60)
    };
    saveJsonStorage(DAILY_CHALLENGE_KEY, state.dailyChallenge);
  }
  renderDailyChallengeBadge();
}

export function renderDailyChallengeBadge() {
  if (!el.dailyChallengeStatus) return;
  const { today } = getDailyPuzzleInfo();
  const dc = state.dailyChallenge && typeof state.dailyChallenge === 'object' ? state.dailyChallenge : {};
  const solvedToday = dc.lastSolvedDate === today;
  const streak = Math.max(0, Number(dc.streak) || 0);
  el.dailyChallengeStatus.textContent = solvedToday
    ? `Heute gelöst ✓ · Serie: ${streak}`
    : `Heute offen · Serie: ${streak}`;
  el.dailyChallengeStatus.classList.toggle('is-solved', solvedToday);
}

export function loadDailyChallenge() {
  const { idx } = getDailyPuzzleInfo();
  state.trainerCategory = 'brilliant';
  state.trainerIsDaily = true;
  if (Array.isArray(el.trainerCatBtns)) {
    el.trainerCatBtns.forEach((btn) => {
      const active = btn.dataset.cat === 'brilliant';
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }
  loadTrainerPuzzle(idx);
  renderDailyChallengeBadge();
}

export function loadTrainerPuzzle(idx) {
  cbs.stopStream();
  const list = getAllPuzzles();
  if (list.length === 0) return;
  state.trainerIdx = ((idx % list.length) + list.length) % list.length;
  const p = list[state.trainerIdx];
  state.trainerStep = 0;
  state.trainerSolved = false;
  state.trainerHintLevel = 0;
  state.trainerLocked = false;

  state.baseFen = p.fen;
  state.moves = [];
  state.variations = [];
  state.activeVariationIdx = 0;
  state.viewPly = 0;
  state.chess = new Chess(p.fen);
  state.orientation = state.chess.turn();
  state.selectedSquare = null;
  state.legalTargets = [];
  state.analysis = null;
  state.previewLine = null;
  state.threatMove = null;
  state.userHighlights.clear();
  state.userArrows = [];
  state.reviewByPly.clear();
  state.displayedEval = null;

  el.trainerFeedback.className = 'trainer-feedback';
  const { puzzle: dailyPuz } = getDailyPuzzleInfo();
  const isDaily = Boolean(dailyPuz && p.id === dailyPuz.id && state.trainerCategory === 'brilliant');
  if (state.trainerCategory === 'endgame') {
    el.trainerFeedback.textContent = p.goal || 'Spiele dieses Endspiel sauber gegen Reckless Max zu Ende!';
    if (el.btnTrainerPlayEndgame) el.btnTrainerPlayEndgame.hidden = false;
  } else if (state.trainerCategory === 'opening') {
    el.trainerFeedback.textContent = 'Spiele den stärksten Theorie-Zug dieser Eröffnung!';
    if (el.btnTrainerPlayEndgame) el.btnTrainerPlayEndgame.hidden = true;
  } else {
    el.trainerFeedback.textContent = isDaily
      ? '📅 Tages-Rätsel: Finde den brillanten Zug für die Seite am Zug!'
      : 'Finde das brillante Opfer für die Seite am Zug!';
    if (el.btnTrainerPlayEndgame) el.btnTrainerPlayEndgame.hidden = true;
  }
  renderDailyChallengeBadge();
  cbs.renderAll();
}

export function handleTrainerMove(moved) {
  if (state.trainerCategory === 'endgame') {
    cbs.renderAll({ from: moved.from, to: moved.to });
    return;
  }
  const puzzle = getCurrentPuzzle();
  if (!puzzle || !Array.isArray(puzzle.pvUci)) return;
  const uci = `${moved.from}${moved.to}${moved.promotion || ''}`;
  const expected = puzzle.pvUci[state.trainerStep];
  const isMateAlternative = state.chess.isCheckmate();

  if (uci === expected || isMateAlternative) {
    playSound(state.trainerStep === 0 ? 'brilliant' : 'move');
    el.trainerFeedback.className = 'trainer-feedback is-ok';
    state.trainerStep += 1;
    if (isMateAlternative || state.trainerStep >= puzzle.pvUci.length) {
      state.trainerSolved = true;
      state.trainerLocked = false;
      state.trainerStreak += 1;
      saveJsonStorage(TRAINER_STREAK_KEY, state.trainerStreak);
      if (puzzle.id) {
        if (!Array.isArray(state.trainerSolvedIds)) state.trainerSolvedIds = [];
        if (!state.trainerSolvedIds.includes(puzzle.id)) {
          state.trainerSolvedIds.push(puzzle.id);
          saveJsonStorage(TRAINER_SOLVED_KEY, state.trainerSolvedIds);
        }
        markDailySolvedIfMatches(puzzle.id);
      }
      el.trainerFeedback.textContent = isMateAlternative && uci !== expected
        ? `Stark! Alternativer Mattzug gefunden — „${puzzle.title}“ gelöst!`
        : `Stark! „${puzzle.title}“ gelöst! (${puzzle.motif})`;
      cbs.renderAll({ from: moved.from, to: moved.to });
      return;
    }

    // Automatische Gegner-Antwort aus der Puzzle-PV (sperrt Mehrfachzüge)
    const replyUci = puzzle.pvUci[state.trainerStep];
    state.trainerStep += 1;
    state.trainerLocked = true;
    el.trainerFeedback.textContent = 'Richtig! !! Starkes Opfer — spiele jetzt die Fortsetzung!';
    cbs.renderAll({ from: moved.from, to: moved.to });

    if (replyUci) {
      setTimeout(() => {
        state.trainerLocked = false;
        if (state.mode !== 'trainer' || getCurrentPuzzle()?.id !== puzzle.id) return;
        const spec = { from: replyUci.slice(0, 2), to: replyUci.slice(2, 4), ...(replyUci[4] ? { promotion: replyUci[4] } : {}) };
        const fenBefore = state.chess.fen();
        const r = state.chess.move(spec);
        if (!r) {
          cbs.renderAll();
          return;
        }
        state.moves.push({ uci: replyUci, san: r.san, sanDe: formatSanDe(r.san), from: r.from, to: r.to, promotion: r.promotion || null, fenBefore, fenAfter: state.chess.fen(), isBrilliant: false });
        state.viewPly = state.moves.length;
        if (state.trainerStep >= puzzle.pvUci.length) {
          state.trainerSolved = true;
          state.trainerStreak += 1;
          saveJsonStorage(TRAINER_STREAK_KEY, state.trainerStreak);
          if (puzzle.id) {
            if (!Array.isArray(state.trainerSolvedIds)) state.trainerSolvedIds = [];
            if (!state.trainerSolvedIds.includes(puzzle.id)) {
              state.trainerSolvedIds.push(puzzle.id);
              saveJsonStorage(TRAINER_SOLVED_KEY, state.trainerSolvedIds);
            }
            markDailySolvedIfMatches(puzzle.id);
          }
          el.trainerFeedback.textContent = `Glückwunsch! „${puzzle.title}“ gelöst!`;
        }
        cbs.renderAll({ from: r.from, to: r.to });
      }, 420);
    } else {
      state.trainerLocked = false;
    }
  } else {
    playSound('error');
    state.chess.undo();
    state.moves.pop();
    state.viewPly = state.moves.length;
    el.trainerFeedback.className = 'trainer-feedback is-err';
    el.trainerFeedback.textContent = 'Noch nicht der stärkste Opferzug — versuche es noch einmal (oder nutze Tipp 1/2).';
    cbs.renderAll();
  }
}
