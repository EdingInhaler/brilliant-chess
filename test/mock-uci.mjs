#!/usr/bin/env node
import readline from 'readline';
import { Chess } from 'chess.js';

const rawArgs = process.argv.slice(2);
const args = new Set(rawArgs);
const noMultiPV = args.has('--no-multipv');
const crashOnGo = args.has('--crash-on-go');
const hangOnGo = args.has('--hang-on-go');
const staleDepthMultiPV = args.has('--stale-depth-multipv');
const shallowVerify = args.has('--shallow-verify');
let streamDelayMs = 0;
let refuteMove = null;
for (let i = 0; i < rawArgs.length; i++) {
  if (rawArgs[i] === '--stream-delay' && rawArgs[i + 1]) {
    streamDelayMs = Math.max(0, parseInt(rawArgs[i + 1], 10) || 0);
  } else if (rawArgs[i].startsWith('--stream-delay=')) {
    streamDelayMs = Math.max(0, parseInt(rawArgs[i].slice('--stream-delay='.length), 10) || 0);
  } else if (rawArgs[i] === '--refute-move' && rawArgs[i + 1]) {
    refuteMove = rawArgs[i + 1].toLowerCase();
  } else if (rawArgs[i].startsWith('--refute-move=')) {
    refuteMove = rawArgs[i].slice('--refute-move='.length).toLowerCase();
  }
}

const PIECE_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

const SCRIPTED_POSITIONS = new Map([
  [
    '2r2r1k/6pp/7N/3Q4/8/8/1q4PP/7K w - - 0 1',
    [
      { pv: ['d5g8', 'f8g8', 'h6f7'], mate: 2 },
      { pv: ['h6f7', 'f8f7', 'd5f7'], cp: 420 },
      { pv: ['d5d1', 'g7h6'], cp: -180 },
      { pv: ['h2h3', 'c8c1', 'h1h2'], cp: -320 },
      { pv: ['d5g5', 'g7h6'], cp: -510 }
    ]
  ],
  [
    'r1bq1rk1/pppn1ppp/4p3/3pP3/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 1',
    [
      { pv: ['d3h7', 'g8h8', 'f3g5', 'g7g6', 'd1g4'], cp: 245 },
      { pv: ['c2c3', 'c7c5', 'f1e1'], cp: 230 },
      { pv: ['f1e1', 'c7c5', 'c2c3'], cp: 215 },
      { pv: ['c1f4', 'c7c5', 'c2c3'], cp: 185 },
      { pv: ['f3g5', 'h7h6', 'd1h5'], cp: 170 }
    ]
  ],
  [
    'N1r3k1/p4ppp/1p1b4/8/8/8/5PPP/6K1 w - - 0 1',
    [
      { pv: ['g1f1', 'c8a8', 'f1e2'], cp: -290 },
      { pv: ['g2g3', 'c8a8', 'g1g2'], cp: -295 },
      { pv: ['f2f3', 'c8a8', 'g1f2'], cp: -305 },
      { pv: ['h2h3', 'c8a8', 'g1f1'], cp: -310 },
      { pv: ['a8b6', 'a7b6', 'g1f1'], cp: -380 }
    ]
  ],
  [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    [
      { pv: ['e2e4', 'e7e5', 'g1f3', 'b8c6'], cp: 32 },
      { pv: ['d2d4', 'd7d5', 'c2c4', 'e7e6'], cp: 28 },
      { pv: ['g1f3', 'd7d5', 'd2d4', 'g8f6'], cp: 22 },
      { pv: ['c2c4', 'e7e5', 'b1c3', 'g8f6'], cp: 18 },
      { pv: ['e2e3', 'd7d5', 'd2d4', 'g8f6'], cp: 5 }
    ]
  ],
  [
    // v3.5 Position A: echtes Opfer d3h7 liegt auf Rang 5 außerhalb von Top-4 MultiPV
    'r1bq1rk1/1ppn1ppp/p3p3/3pP3/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 1',
    [
      { pv: ['c2c3', 'c7c5'], cp: 90 },
      { pv: ['f1e1', 'c7c5'], cp: 86 },
      { pv: ['b2b3', 'c7c5'], cp: 82 },
      { pv: ['a2a4', 'c7c5'], cp: 80 },
      { pv: ['d3h7', 'g8h8', 'f3g5'], cp: 82 }
    ]
  ],
  [
    // v3.5 Position B1: Root ohne Opfer in der PV; e2d3 c7c5 führt zu Position B2
    'r1bq1rk1/p1pn1ppp/1p2p3/3pP3/3P4/5N2/PPP1BPPP/R1BQ1RK1 w - - 0 1',
    [
      { pv: ['c2c3', 'c7c5'], cp: 110 },
      { pv: ['e2d3', 'c7c5'], cp: 102 },
      { pv: ['b2b3', 'c7c5'], cp: 98 },
      { pv: ['f1e1', 'c7c5'], cp: 95 }
    ]
  ],
  [
    // v3.5 Position B2 (nach e2d3 c7c5): echtes Opfer d3h7 auf Rang #2
    'r1bq1rk1/p2n1ppp/1p2p3/2ppP3/3P4/3B1N2/PPP2PPP/R1BQ1RK1 w - - 0 2',
    [
      { pv: ['c2c3', 'c5c4'], cp: 108 },
      { pv: ['d3h7', 'g8h8', 'f3g5'], cp: 102 }
    ]
  ]
]);

function evaluateMaterial(chess, perspective) {
  let score = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq) continue;
      const val = PIECE_VALUES[sq.type] || 0;
      score += sq.color === perspective ? val : -val;
    }
  }
  return score;
}

function centerBonus(square) {
  const file = square.charCodeAt(0) - 97;
  const rank = parseInt(square[1], 10) - 1;
  const dist = Math.abs(file - 3.5) + Math.abs(rank - 3.5);
  return Math.round((7 - dist) * 6);
}

function computeWdlPart(scoreObj, useRefute) {
  if (useRefute) return 'wdl 80 180 740';
  if (scoreObj.mate !== undefined) {
    return scoreObj.mate > 0 ? 'wdl 1000 0 0' : 'wdl 0 0 1000';
  }
  const cp = Number(scoreObj.cp) || 0;
  const wp = 1 / (1 + Math.exp(-0.00368208 * cp));
  const d = Math.round(420 * Math.exp(-Math.abs(cp) / 260));
  const w = Math.max(0, Math.min(1000 - d, Math.round(wp * 1000 - d * 0.5)));
  const l = Math.max(0, 1000 - w - d);
  return `wdl ${w} ${d} ${l}`;
}

function scoreMoveQuick(chess, moveObj) {
  const me = chess.turn();
  const moved = chess.move(moveObj);
  if (!moved) return { cp: -9999, pv: [] };
  if (chess.isCheckmate()) {
    chess.undo();
    return { mate: 1, pv: [moveObj.from + moveObj.to + (moveObj.promotion || '')] };
  }
  let cp = evaluateMaterial(chess, me) + centerBonus(moveObj.to);
  if (chess.isCheck()) cp += 25;
  if (moved.captured) cp += 15;
  if (moved.promotion) cp += 50;

  const replies = chess.moves({ verbose: true });
  let replyUci = null;
  if (replies.length > 0) {
    replies.sort((a, b) => (PIECE_VALUES[b.captured] || 0) - (PIECE_VALUES[a.captured] || 0));
    const bestReply = replies[0];
    const r = chess.move(bestReply);
    if (r) {
      cp = evaluateMaterial(chess, me) + Math.round(centerBonus(moveObj.to) * 0.5);
      replyUci = bestReply.from + bestReply.to + (bestReply.promotion || '');
      chess.undo();
    }
  }

  chess.undo();
  const uci = moveObj.from + moveObj.to + (moveObj.promotion || '');
  return { cp, pv: replyUci ? [uci, replyUci] : [uci] };
}

function generateCandidates(fen, searchMoves, multiPV, weakenForLowElo) {
  const chess = new Chess(fen);
  const legal = chess.moves({ verbose: true });
  if (legal.length === 0) return [];

  const allowedSet = searchMoves ? new Set(searchMoves) : null;
  const scripted = SCRIPTED_POSITIONS.get(fen);
  if (scripted) {
    const filtered = scripted.filter((entry) => {
      const m = entry.pv[0];
      const okLegal = legal.some((l) => (l.from + l.to + (l.promotion || '')) === m);
      return okLegal && (!allowedSet || allowedSet.has(m));
    });
    if (filtered.length > 0) {
      const list = weakenForLowElo ? [...filtered].reverse() : filtered;
      return list.slice(0, multiPV);
    }
  }

  const scored = legal
    .filter((m) => !allowedSet || allowedSet.has(m.from + m.to + (m.promotion || '')))
    .map((m) => scoreMoveQuick(chess, m));

  scored.sort((a, b) => {
    const sa = a.mate !== undefined ? (a.mate > 0 ? 100000 - a.mate : -100000 - a.mate) : a.cp;
    const sb = b.mate !== undefined ? (b.mate > 0 ? 100000 - b.mate : -100000 - b.mate) : b.cp;
    return weakenForLowElo ? sa - sb : sb - sa;
  });

  return scored.slice(0, multiPV);
}

let currentFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
let currentMultiPV = 1;
let currentThreads = 1;
let currentHash = 16;
let showWdl = false;
let limitStrength = false;
let uciElo = 1500;
let syzygyPath = '';
let currentBestMove = null;
let pendingTimer = null;

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const emit = (line) => process.stdout.write(`${line}\n`);

rl.on('line', (raw) => {
  const line = raw.trim();
  if (!line) return;

  if (line === 'uci') {
    emit('id name MockReckless 1.0');
    emit('id author BrilliantChess Test Harness');
    emit('option name Threads type spin default 1 min 1 max 16');
    emit('option name Hash type spin default 16 min 1 max 4096');
    emit('option name UCI_ShowWDL type check default false');
    emit('option name UCI_LimitStrength type check default false');
    emit('option name UCI_Elo type spin default 1500 min 800 max 2850');
    emit('option name SyzygyPath type string default <empty>');
    emit('option name Clear Hash type button');
    if (!noMultiPV) {
      emit('option name MultiPV type spin default 1 min 1 max 218');
    }
    emit('uciok');
    return;
  }

  if (line === 'isready') {
    emit('readyok');
    return;
  }

  if (line === 'ucinewgame') {
    return;
  }

  if (line.startsWith('setoption ')) {
    const mpvMatch = line.match(/setoption name MultiPV value (\d+)/i);
    if (mpvMatch && !noMultiPV) currentMultiPV = Math.max(1, parseInt(mpvMatch[1], 10));
    const threadsMatch = line.match(/setoption name Threads value (\d+)/i);
    if (threadsMatch) currentThreads = Math.max(1, parseInt(threadsMatch[1], 10));
    const hashMatch = line.match(/setoption name Hash value (\d+)/i);
    if (hashMatch) currentHash = Math.max(1, parseInt(hashMatch[1], 10));
    const wdlMatch = line.match(/setoption name UCI_ShowWDL value (true|false)/i);
    if (wdlMatch) showWdl = wdlMatch[1].toLowerCase() === 'true';
    const lsMatch = line.match(/setoption name UCI_LimitStrength value (true|false)/i);
    if (lsMatch) limitStrength = lsMatch[1].toLowerCase() === 'true';
    const eloMatch = line.match(/setoption name UCI_Elo value (\d+)/i);
    if (eloMatch) uciElo = parseInt(eloMatch[1], 10);
    const syzMatch = line.match(/setoption name SyzygyPath value (.*)$/i);
    if (syzMatch) syzygyPath = syzMatch[1].trim();
    void currentThreads;
    void currentHash;
    void syzygyPath;
    return;
  }

  if (line.startsWith('position fen ')) {
    const rest = line.slice('position fen '.length);
    const movesIdx = rest.indexOf(' moves ');
    currentFen = movesIdx === -1 ? rest.trim() : rest.slice(0, movesIdx).trim();
    if (movesIdx !== -1) {
      const c = new Chess(currentFen);
      for (const mv of rest.slice(movesIdx + 7).trim().split(/\s+/)) {
        c.move({ from: mv.slice(0, 2), to: mv.slice(2, 4), ...(mv[4] ? { promotion: mv[4] } : {}) });
      }
      currentFen = c.fen();
    }
    return;
  }

  if (line.startsWith('position startpos')) {
    currentFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const movesIdx = line.indexOf(' moves ');
    if (movesIdx !== -1) {
      const c = new Chess(currentFen);
      for (const mv of line.slice(movesIdx + 7).trim().split(/\s+/)) {
        c.move({ from: mv.slice(0, 2), to: mv.slice(2, 4), ...(mv[4] ? { promotion: mv[4] } : {}) });
      }
      currentFen = c.fen();
    }
    return;
  }

  if (line === 'stop') {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    emit(`bestmove ${currentBestMove || '(none)'}`);
    currentBestMove = null;
    return;
  }

  if (line === 'quit') {
    if (pendingTimer) clearTimeout(pendingTimer);
    process.exit(0);
  }

  if (line.startsWith('go ')) {
    if (crashOnGo) {
      process.stderr.write('Simulated engine crash on go\n');
      process.exit(139);
    }
    if (hangOnGo) {
      pendingTimer = setTimeout(() => {}, 60000);
      return;
    }

    const isInfinite = /\binfinite\b/.test(line);
    const depthMatch = line.match(/\bdepth\s+(\d+)/);
    const targetDepth = depthMatch ? parseInt(depthMatch[1], 10) : 12;
    const smIdx = line.indexOf(' searchmoves ');
    const searchMoves = smIdx !== -1 ? line.slice(smIdx + 13).trim().split(/\s+/) : null;
    const mpv = noMultiPV ? 1 : currentMultiPV;
    const weaken = Boolean(limitStrength && uciElo < 1200 && !searchMoves);

    let candidates = [];
    try {
      candidates = generateCandidates(currentFen, searchMoves, mpv, weaken);
    } catch (err) {
      process.stderr.write(`FEN error: ${err.message}\n`);
      emit('bestmove (none)');
      return;
    }

    if (candidates.length === 0) {
      emit('bestmove (none)');
      return;
    }

    const isSingleVerify = Array.isArray(searchMoves) && searchMoves.length === 1;
    if (shallowVerify && isSingleVerify) {
      const c = candidates[0];
      const nodes = 5000;
      const wdlStr = showWdl ? ` ${computeWdlPart(c, true)}` : '';
      emit(`info depth 4 seldepth 6 multipv 1 score cp -400${wdlStr} nodes ${nodes} nps 2500000 pv ${c.pv.join(' ')}`);
      emit(`bestmove ${c.pv[0]}`);
      return;
    }

    if (staleDepthMultiPV && !noMultiPV) {
      const shallowDepth = Math.max(1, targetDepth - 2);
      candidates.forEach((c, idx) => {
        const scorePart = c.mate !== undefined ? `score mate ${c.mate}` : `score cp ${c.cp}`;
        emit(`info depth ${shallowDepth} multipv ${idx + 1} ${scorePart} pv ${c.pv.join(' ')}`);
      });
      const fake = candidates[candidates.length - 1];
      emit(`info depth ${shallowDepth} multipv 1 score cp 999 pv ${fake.pv.join(' ')}`);
      candidates.forEach((c, idx) => {
        const scorePart = c.mate !== undefined ? `score mate ${c.mate}` : `score cp ${c.cp}`;
        emit(`info depth ${targetDepth} multipv ${idx + 1} ${scorePart} pv ${c.pv.join(' ')}`);
      });
      emit(`info depth ${targetDepth + 1} multipv 1 score cp 15 pv ${candidates[candidates.length - 1].pv.join(' ')}`);
      emit(`bestmove ${candidates[0].pv[0]}`);
      return;
    }

    if (noMultiPV) {
      const top = candidates[0];
      const scorePart = top.mate !== undefined ? `score mate ${top.mate}` : `score cp ${top.cp}`;
      emit(`info depth ${targetDepth} ${scorePart} pv ${top.pv.join(' ')}`);
      emit(`info depth ${targetDepth} upperbound score cp 999 pv h2h3`);
      if (candidates.length > 0) {
        emit(`info depth ${targetDepth} score cp -500 pv a2a3`);
      }
      emit(`bestmove ${top.pv[0]}`);
      return;
    }

    const isRefutedVerify = Boolean(refuteMove && isSingleVerify && searchMoves[0].toLowerCase() === refuteMove);

    const emitDepth = (d) => {
      candidates.forEach((c, idx) => {
        const useRefute = isRefutedVerify && c.pv[0].toLowerCase() === refuteMove;
        const scorePart = useRefute
          ? 'score cp -280'
          : (c.mate !== undefined ? `score mate ${c.mate}` : `score cp ${c.cp}`);
        const wdlStr = showWdl ? ` ${computeWdlPart(c, useRefute)}` : '';
        const nodes = 12500 * Math.max(1, d);
        const hashfull = Math.min(1000, d * 15);
        const timeMs = Math.max(5, d * 12);
        emit(`info depth ${d} seldepth ${d + 2} multipv ${idx + 1} ${scorePart}${wdlStr} nodes ${nodes} nps 2500000 hashfull ${hashfull} time ${timeMs} pv ${c.pv.join(' ')}`);
      });
    };

    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }

    currentBestMove = candidates[0].pv[0];

    if (isInfinite) {
      let d = 2;
      const interval = Math.max(15, streamDelayMs || 25);
      const tick = () => {
        if (currentBestMove === null) return;
        emitDepth(d);
        d += 2;
        pendingTimer = setTimeout(tick, interval);
      };
      tick();
      return;
    }

    const depths = [...new Set([2, 4, 8, 12, targetDepth].filter((d) => d <= targetDepth))].sort((a, b) => a - b);
    if (depths.length === 0) depths.push(targetDepth);

    if (streamDelayMs <= 0) {
      for (const d of depths) emitDepth(d);
      emit(`bestmove ${currentBestMove}`);
      currentBestMove = null;
      return;
    }

    const step = (idx) => {
      if (currentBestMove === null) return;
      emitDepth(depths[idx]);
      if (idx >= depths.length - 1) {
        emit(`bestmove ${currentBestMove}`);
        currentBestMove = null;
        pendingTimer = null;
        return;
      }
      pendingTimer = setTimeout(() => step(idx + 1), streamDelayMs);
    };
    step(0);
  }
});
