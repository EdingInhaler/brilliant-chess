import { Chess } from '/vendor/chess.js';
import { getPieceSet, pieceDataUri, pieceNameDe } from '/pieces.js';
import { playSound } from '/sounds.js';
import {
  TOURNAMENT_FORMATS,
  buildTournamentCrosstable,
  createTournament,
  getNextPendingMatch,
  getNextPendingMatches,
  getTournamentHighlights,
  getTournamentProgress,
  getTournamentStandings,
  markMatchRunning,
  recordTournamentMatchResult
} from '/tournament.js';
import {
  ARENA_SETTINGS_KEY,
  FILES,
  PLAY_MODE_META,
  RANKS,
  el,
  evalToBarState,
  formatSanDe,
  formatWhiteScore,
  loadJsonStorage,
  saveJsonStorage,
  showToast,
  state
} from './state.js';
import { pickArenaStartPosition } from './arenaPresets.js';
import {
  addArenaBrilliantsDelta,
  loadArchive,
  recordArenaGameResult,
  saveGameToArchive,
  saveTournamentToHistory,
  updateArchiveGame
} from './archive.js';
import { buildTournamentPgn, downloadPgnFile } from './pgnExport.js';
import { buildLiveSummary, enqueueSlotMoveClassification, resetSlotLiveEval, waitForLiveEvalDrain } from './liveEval.js';

let cbs = {
  executeMoveObject: () => false,
  renderAll: () => {},
  startReview: () => {},
  stopStream: () => {},
  startNewGame: () => {},
  openLeaderboard: () => {},
  loadArchivedGameById: () => false
};

let slotDomRefs = [];
const finishedSlotGames = new Map();
const MAX_FINISHED_SLOT_GAMES = 40;
let lastMoveSoundAt = 0;
let lastBrilSoundAt = 0;
let lastEndSoundAt = 0;

function getMaxParallelBoards() {
  return Math.max(1, Math.min(6, Number(state.engineStatus?.maxParallelBoards) || 6));
}

function clearArenaTimer() {
  if (state.arena.timerId) {
    clearTimeout(state.arena.timerId);
    state.arena.timerId = null;
  }
}

export function resolveModelMeta(id) {
  if (typeof id === 'string' && id.startsWith('eng::')) {
    const rest = id.slice(5);
    const sep = rest.lastIndexOf('::');
    const enginePath = sep >= 0 ? rest.slice(0, sep) : rest;
    const modelId = sep >= 0 ? (rest.slice(sep + 2) || 'pure') : 'pure';
    const base = PLAY_MODE_META[modelId] || PLAY_MODE_META.pure;
    const engEntry = (state.availableEngines || []).find((e) => e.path === enginePath);
    const fallbackName = enginePath.split(/[\\/]/).pop() || 'Engine';
    const engName = engEntry?.name || fallbackName;
    const modeTag = base.id === 'pure' ? 'Max' : base.label;
    return {
      id,
      isEngineEntrant: true,
      enginePath,
      modelId: base.id,
      group: 'engine',
      label: `${engName} (${modeTag})`,
      limitLabel: base.limitLabel,
      accent: /stockfish/i.test(engName) ? '#4fc3f7' : (/reckless/i.test(engName) ? '#ff7a18' : '#ffab00'),
      description: `Lokale UCI-Engine ${engName} im Modus ${base.label}.`
    };
  }
  if (typeof id === 'string' && id.startsWith('custom:')) {
    const cid = id.slice(7);
    const prof = (state.customModels || []).find((m) => m.id === cid);
    if (prof) {
      return {
        id,
        isCustom: true,
        profile: prof,
        group: 'custom',
        label: prof.name || 'Eigenes Modell',
        limitLabel: `≤ ${prof.maxLossCp ?? 35} cp`,
        accent: prof.accent || '#ec407a',
        description: `Benutzerdefiniertes Modell (Opfer ${prof.weights?.sacrifice ?? 0}, Schach ${prof.weights?.check ?? 0}, König ${prof.weights?.kingWalk ?? 0}).`
      };
    }
  }
  return PLAY_MODE_META[id] || { id, label: id, accent: '#81b64c', limitLabel: '', description: '' };
}

function getAllSelectableModels() {
  const builtIn = Object.values(PLAY_MODE_META).map((m) => ({
    id: m.id,
    label: m.label,
    limitLabel: m.limitLabel,
    accent: m.accent || '#81b64c',
    group: m.group || 'classic',
    isCustom: false
  }));
  const custom = (Array.isArray(state.customModels) ? state.customModels : []).map((cm) => ({
    id: `custom:${cm.id}`,
    label: cm.name || 'Eigenes Modell',
    limitLabel: `≤ ${cm.maxLossCp ?? 35} cp`,
    accent: cm.accent || '#ec407a',
    group: 'custom',
    isCustom: true
  }));
  const engines = Array.isArray(state.availableEngines) && state.availableEngines.length >= 2
    ? state.availableEngines.flatMap((eng) => {
        const accent = /stockfish/i.test(eng.name) ? '#4fc3f7' : (/reckless/i.test(eng.name) ? '#ff7a18' : '#ffab00');
        return [
          {
            id: `eng::${eng.path}::pure`,
            label: `🤖 ${eng.name} (Max)`,
            limitLabel: '0 cp · Engine',
            accent,
            group: 'engine',
            enginePath: eng.path,
            modelId: 'pure',
            isEngineEntrant: true
          },
          {
            id: `eng::${eng.path}::brilliant`,
            label: `🤖 ${eng.name} (Brillant)`,
            limitLabel: '≤ 35 cp · Engine',
            accent,
            group: 'engine',
            enginePath: eng.path,
            modelId: 'brilliant',
            isEngineEntrant: true
          }
        ];
      })
    : [];
  return [...engines, ...builtIn, ...custom];
}

export function populateArenaModelSelects() {
  const builtInKeys = Object.keys(PLAY_MODE_META);
  const customList = Array.isArray(state.customModels) ? state.customModels : [];
  for (const sel of [el.arenaWhiteModel, el.arenaBlackModel]) {
    if (!sel) continue;
    sel.innerHTML = '';
    for (const k of builtInKeys) {
      const m = PLAY_MODE_META[k];
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.label} (${m.limitLabel})`;
      sel.appendChild(opt);
    }
    if (customList.length > 0) {
      const og = document.createElement('optgroup');
      og.label = 'Eigene Modelle';
      for (const cm of customList) {
        const opt = document.createElement('option');
        opt.value = `custom:${cm.id}`;
        opt.textContent = `🛠 ${cm.name} (≤ ${cm.maxLossCp ?? 35} cp)`;
        og.appendChild(opt);
      }
      sel.appendChild(og);
    }
  }
  if (el.arenaWhiteModel) el.arenaWhiteModel.value = state.arena.whiteModel;
  if (el.arenaBlackModel) el.arenaBlackModel.value = state.arena.blackModel;
  refreshTournamentRoster();
}

export function populateArenaEngineSelects() {
  if (!el.arenaEnginesRow || !el.arenaWhiteEngine || !el.arenaBlackEngine) return;
  const list = Array.isArray(state.availableEngines) ? state.availableEngines : [];
  if (list.length < 2) {
    el.arenaEnginesRow.hidden = true;
    return;
  }
  el.arenaEnginesRow.hidden = false;
  for (const sel of [el.arenaWhiteEngine, el.arenaBlackEngine]) {
    const prev = sel.value;
    sel.innerHTML = '';
    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = 'Standard-Engine';
    sel.appendChild(defOpt);
    for (const eng of list) {
      const opt = document.createElement('option');
      opt.value = eng.path;
      opt.textContent = eng.name;
      sel.appendChild(opt);
    }
    sel.value = prev;
  }
  el.arenaWhiteEngine.value = state.arena.whiteEngine || '';
  el.arenaBlackEngine.value = state.arena.blackEngine || '';
}

function getTournamentConfig() {
  if (!state.arena.tournamentConfig) {
    state.arena.tournamentConfig = {
      format: 'swiss',
      rounds: 4,
      doubleRound: false,
      focusId: 'dirtyless',
      kothGames: 8,
      parallelBoards: 4,
      participants: ['pure', 'dirtyless', 'trickieless', 'gambitless', 'checkless', 'aggressive', 'crazy', 'brilliant']
    };
  }
  if (!Number.isFinite(state.arena.tournamentConfig.parallelBoards)) {
    state.arena.tournamentConfig.parallelBoards = 4;
  }
  return state.arena.tournamentConfig;
}

function persistArenaSettings() {
  const a = state.arena;
  const cfg = getTournamentConfig();
  saveJsonStorage(ARENA_SETTINGS_KEY, {
    whiteModel: a.whiteModel,
    blackModel: a.blackModel,
    depth: a.depth,
    delayMs: a.delayMs,
    useBook: Boolean(a.useBook),
    antiDraw: Boolean(a.antiDraw),
    contemptLevel: Number(a.contemptLevel) || 0,
    adjudicate: Boolean(a.adjudicate),
    startPack: a.startPack,
    seriesTotal: a.seriesTotal,
    tournamentConfig: {
      format: cfg.format,
      rounds: cfg.rounds,
      doubleRound: Boolean(cfg.doubleRound),
      focusId: cfg.focusId,
      kothGames: cfg.kothGames,
      parallelBoards: Math.max(1, Math.min(6, Number(cfg.parallelBoards) || 4)),
      participants: Array.isArray(cfg.participants) ? [...cfg.participants] : []
    }
  });
}

function restoreArenaSettings() {
  const saved = loadJsonStorage(ARENA_SETTINGS_KEY, null);
  if (!saved || typeof saved !== 'object') return;
  const a = state.arena;
  if (saved.whiteModel) {
    a.whiteModel = saved.whiteModel;
    a.baseWhiteModel = saved.whiteModel;
  }
  if (saved.blackModel) {
    a.blackModel = saved.blackModel;
    a.baseBlackModel = saved.blackModel;
  }
  if (Number.isFinite(Number(saved.depth))) a.depth = Math.max(6, Math.min(24, Number(saved.depth)));
  if (Number.isFinite(Number(saved.delayMs))) a.delayMs = Math.max(40, Math.min(3000, Number(saved.delayMs)));
  if (typeof saved.useBook === 'boolean') a.useBook = saved.useBook;
  if (typeof saved.antiDraw === 'boolean') a.antiDraw = saved.antiDraw;
  if (Number.isFinite(Number(saved.contemptLevel))) a.contemptLevel = Math.max(0, Math.min(2, Number(saved.contemptLevel)));
  if (typeof saved.adjudicate === 'boolean') a.adjudicate = saved.adjudicate;
  if (saved.startPack) a.startPack = saved.startPack;
  if (Number.isFinite(Number(saved.seriesTotal))) a.seriesTotal = Math.max(1, Math.min(20, Number(saved.seriesTotal)));
  if (saved.tournamentConfig && typeof saved.tournamentConfig === 'object') {
    const sc = saved.tournamentConfig;
    const cfg = getTournamentConfig();
    if (sc.format && TOURNAMENT_FORMATS[sc.format]) cfg.format = sc.format;
    if (Number.isFinite(Number(sc.rounds))) cfg.rounds = Math.max(1, Math.min(12, Number(sc.rounds)));
    if (typeof sc.doubleRound === 'boolean') cfg.doubleRound = sc.doubleRound;
    if (sc.focusId) cfg.focusId = sc.focusId;
    if (Number.isFinite(Number(sc.kothGames))) cfg.kothGames = Math.max(3, Math.min(30, Number(sc.kothGames)));
    if (Number.isFinite(Number(sc.parallelBoards))) cfg.parallelBoards = Math.max(1, Math.min(6, Number(sc.parallelBoards)));
    if (Array.isArray(sc.participants) && sc.participants.length > 0) cfg.participants = [...sc.participants];
  }
}

export function syncTournamentFormatOptions() {
  const cfg = getTournamentConfig();
  const fmt = TOURNAMENT_FORMATS[cfg.format] || TOURNAMENT_FORMATS.swiss;
  if (el.tournFormat && el.tournFormat.value !== fmt.id) el.tournFormat.value = fmt.id;
  if (el.tournFormatDesc) el.tournFormatDesc.textContent = fmt.description;
  if (el.tournOptRoundsWrap) el.tournOptRoundsWrap.hidden = fmt.id !== 'swiss';
  if (el.tournOptDoubleWrap) el.tournOptDoubleWrap.hidden = !(fmt.id === 'round_robin' || fmt.id === 'gauntlet');
  if (el.tournOptFocusWrap) el.tournOptFocusWrap.hidden = fmt.id !== 'gauntlet';
  if (el.tournOptKothWrap) el.tournOptKothWrap.hidden = fmt.id !== 'king_of_the_hill';
  if (el.tournRounds) el.tournRounds.value = String(cfg.rounds || 4);
  if (el.tournDouble) el.tournDouble.checked = Boolean(cfg.doubleRound);
  if (el.tournKothGames) el.tournKothGames.value = String(cfg.kothGames || 8);

  const isKoth = fmt.id === 'king_of_the_hill';
  const maxPar = getMaxParallelBoards();
  if (!isKoth && Number(cfg.parallelBoards) > maxPar) {
    cfg.parallelBoards = maxPar;
  }
  const effParallel = isKoth ? 1 : Math.max(1, Math.min(maxPar, Number(cfg.parallelBoards) || Math.min(4, maxPar)));
  if (el.tournParallel) {
    const opt6 = el.tournParallel.querySelector('option[value="6"]');
    if (opt6) {
      opt6.disabled = maxPar < 6;
      opt6.textContent = maxPar < 6 ? '6 Bretter (ab 8 CPU-Kernen)' : '6 Bretter (bis 12 Modelle)';
    }
    el.tournParallel.disabled = isKoth;
    el.tournParallel.value = String(effParallel);
    el.tournParallel.title = isKoth
      ? 'King of the Hill läuft nacheinander (der Gewinner bleibt auf dem Thron).'
      : `Anzahl der gleichzeitig laufenden Bretter (eigene Engine-Instanzen, max. ${maxPar} auf dieser CPU).`;
  }

  const selectedCount = (cfg.participants || []).length;
  if (el.tournRosterCount) {
    const parTxt = effParallel > 1 ? ` · bis ${effParallel} Bretter` : ' · 1 Brett';
    el.tournRosterCount.textContent = `${selectedCount} ausgewählt · min. ${fmt.minPlayers}${parTxt}`;
  }
  if (el.btnTournLaunch) {
    el.btnTournLaunch.disabled = selectedCount < fmt.minPlayers;
  }
}

export function refreshTournamentRoster() {
  if (!el.tournRosterGrid) return;
  const cfg = getTournamentConfig();
  const all = getAllSelectableModels();
  const validIds = new Set(all.map((m) => m.id));
  cfg.participants = (cfg.participants || []).filter((id) => validIds.has(id));
  const selectedSet = new Set(cfg.participants);

  if (el.tournFocus) {
    const prevFocus = cfg.focusId && validIds.has(cfg.focusId) ? cfg.focusId : (cfg.participants[0] || all[0]?.id || '');
    el.tournFocus.innerHTML = '';
    for (const m of all) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.label;
      el.tournFocus.appendChild(opt);
    }
    el.tournFocus.value = prevFocus;
    cfg.focusId = prevFocus;
  }

  el.tournRosterGrid.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const m of all) {
    const lbl = document.createElement('label');
    lbl.className = `tourn-roster-item${selectedSet.has(m.id) ? ' selected' : ''}`;
    lbl.style.setProperty('--mode-accent', m.accent);

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = m.id;
    cb.checked = selectedSet.has(m.id);
    cb.addEventListener('change', () => {
      if (cb.checked) {
        if (!cfg.participants.includes(m.id)) cfg.participants.push(m.id);
        lbl.classList.add('selected');
      } else {
        cfg.participants = cfg.participants.filter((id) => id !== m.id);
        lbl.classList.remove('selected');
      }
      syncTournamentFormatOptions();
    });

    const dot = document.createElement('span');
    dot.className = 'tourn-dot';

    const meta = document.createElement('span');
    meta.className = 'tourn-roster-meta';
    const strong = document.createElement('strong');
    strong.textContent = m.label;
    const sub = document.createElement('span');
    sub.textContent = m.limitLabel;
    meta.append(strong, sub);

    lbl.append(cb, dot, meta);
    frag.appendChild(lbl);
  }
  el.tournRosterGrid.appendChild(frag);
  syncTournamentFormatOptions();
}

export function renderTournamentSetup() {
  refreshTournamentRoster();
}

function buildCell(text, cls = '') {
  const td = document.createElement('td');
  if (cls) td.className = cls;
  td.textContent = text;
  return td;
}

function saveFinishedTournamentOnce(t) {
  if (!t || t._savedToHistory) return;
  const prog = getTournamentProgress(t);
  if (!prog.finished) return;
  t._savedToHistory = true;
  const hl = getTournamentHighlights(t);
  const standings = getTournamentStandings(t);
  saveTournamentToHistory({
    id: `tourn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: new Date().toISOString(),
    format: t.format,
    label: t.label,
    badge: t.badge,
    totalGames: hl.totalGames,
    decisivePct: hl.decisivePct,
    totalBrilliants: hl.totalBrilliants,
    championLabel: prog.champion?.label || standings[0]?.label || 'Unbekannt',
    brilliantKing: hl.brilliantKing ? { label: hl.brilliantKing.label, brilliants: hl.brilliantKing.brilliants } : null,
    podium: (hl.podium || []).slice(0, 3).map((p) => ({
      id: p.id,
      label: p.label,
      accent: p.accent,
      points: p.points,
      brilliants: p.brilliants || 0
    }))
  });
}

export function renderTournamentStandings() {
  if (!el.tournamentStandingsBody) return;
  const t = state.arena.tournament;
  el.tournamentStandingsBody.innerHTML = '';
  if (!t) {
    const empty = document.createElement('p');
    empty.className = 'muted-meta';
    empty.textContent = 'Noch kein Turnier gestartet. Wähle unter „Turnier einrichten“ ein Format (z. B. Schweizer System) und starte!';
    el.tournamentStandingsBody.appendChild(empty);
    return;
  }

  const prog = getTournamentProgress(t);
  const standings = getTournamentStandings(t);
  const hl = getTournamentHighlights(t);

  if (prog.finished && prog.champion) {
    const champ = document.createElement('div');
    champ.className = 'tourn-champion-banner';
    champ.textContent = `🏆 Turniersieger (${t.label}): ${prog.champion.label}`;
    el.tournamentStandingsBody.appendChild(champ);

    if (Array.isArray(hl.podium) && hl.podium.length > 0) {
      const podium = document.createElement('div');
      podium.className = 'tourn-podium';
      const medals = ['🥇', '🥈', '🥉'];
      hl.podium.slice(0, 3).forEach((p, idx) => {
        const card = document.createElement('div');
        card.className = `podium-card p${idx + 1}`;
        const medal = document.createElement('div');
        medal.className = 'podium-medal';
        medal.textContent = medals[idx] || `#${idx + 1}`;
        const name = document.createElement('div');
        name.className = 'podium-name';
        name.textContent = p.label;
        const meta = document.createElement('div');
        meta.className = 'podium-meta mono';
        meta.textContent = `${p.points.toFixed(1)} Pkt · ${p.brilliants || 0}!!`;
        card.append(medal, name, meta);
        podium.appendChild(card);
      });
      el.tournamentStandingsBody.appendChild(podium);
    }
  }

  const banner = document.createElement('div');
  banner.className = 'tourn-banner';
  const left = document.createElement('span');
  const liveTag = prog.running > 0 ? ` · ${prog.running} live` : '';
  left.textContent = `${t.badge} · Runde ${prog.currentRound}/${prog.totalRounds} · ${prog.played}/${prog.total} Partien${liveTag}`;
  const right = document.createElement('span');
  right.className = 'mono muted-meta';
  if (t.format === 'king_of_the_hill' && t.koth && t.players[t.koth.kingId]) {
    right.textContent = `👑 Thron: ${t.players[t.koth.kingId].label}`;
  } else if (prog.leader) {
    right.textContent = `Führt: ${prog.leader.label} (${prog.leader.points})`;
  }
  banner.append(left, right);
  el.tournamentStandingsBody.appendChild(banner);

  // Highlights & Aktionen
  if (hl.totalGames > 0) {
    const hlBar = document.createElement('div');
    hlBar.className = 'tourn-highlights';
    const addChip = (text) => {
      const chip = document.createElement('span');
      chip.className = 'tourn-hl-chip mono';
      chip.textContent = text;
      hlBar.appendChild(chip);
    };
    addChip(`⚔️ ${hl.decisivePct}% entschieden (${hl.decisiveGames}/${hl.totalGames})`);
    if (hl.brilliantKing && hl.brilliantKing.brilliants > 0) {
      addChip(`!!-König: ${hl.brilliantKing.label} (${hl.brilliantKing.brilliants}!!)`);
    }
    if (hl.fastestWin) {
      addChip(`⚡ Schnellster Sieg: ${hl.fastestWin.winnerLabel} (${Math.ceil(hl.fastestWin.plies / 2)}Z)`);
    }
    if (hl.longestGame) {
      addChip(`🐢 Längste Schlacht: ${Math.ceil(hl.longestGame.plies / 2)}Z`);
    }
    el.tournamentStandingsBody.appendChild(hlBar);
  }

  const actionBar = document.createElement('div');
  actionBar.className = 'inline-actions tourn-action-bar';
  const btnPgn = document.createElement('button');
  btnPgn.type = 'button';
  btnPgn.className = 'btn btn-secondary btn-xs';
  btnPgn.textContent = '⬇ Turnier-PGN';
  btnPgn.disabled = hl.totalGames === 0;
  btnPgn.addEventListener('click', () => {
    const pgn = buildTournamentPgn(t, loadArchive());
    const safeName = (t.label || 'turnier').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadPgnFile(pgn, `brilliant-chess-${safeName}.pgn`);
    showToast('Turnier-PGN heruntergeladen');
  });
  const btnRestart = document.createElement('button');
  btnRestart.type = 'button';
  btnRestart.className = 'btn btn-secondary btn-xs';
  btnRestart.textContent = '🔄 Erneut starten';
  btnRestart.addEventListener('click', () => {
    if (state.arena.running) stopArena({ keepPaused: false });
    startConfiguredTournament();
  });
  actionBar.append(btnPgn, btnRestart);
  el.tournamentStandingsBody.appendChild(actionBar);

  // Tabelle
  const table = document.createElement('table');
  table.className = 'leaderboard-table';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  let headers = [];
  if (t.format === 'swiss') {
    headers = ['#', 'Modell', 'Sp', 'S/R/N', 'Pkt', 'Buchholz', 'SB', '!!'];
  } else if (t.format === 'knockout') {
    headers = ['#', 'Modell', 'Status', 'S/R/N', 'Pkt', '!!'];
  } else if (t.format === 'king_of_the_hill') {
    headers = ['#', 'Modell', 'Thron', 'Max-Serie', 'S/R/N', 'Pkt', '!!'];
  } else {
    headers = ['#', 'Modell', 'Sp', 'S/R/N', 'Pkt', 'SB', 'Perf%', '!!'];
  }
  for (const h of headers) {
    const th = document.createElement('th');
    th.textContent = h;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  standings.forEach((row, idx) => {
    const tr = document.createElement('tr');
    tr.appendChild(buildCell(String(idx + 1), 'mono'));

    const nameTd = document.createElement('td');
    const dot = document.createElement('span');
    dot.className = 'tourn-dot';
    dot.style.display = 'inline-block';
    dot.style.marginRight = '6px';
    dot.style.setProperty('--mode-accent', row.accent || '#81b64c');
    const nm = document.createElement('strong');
    nm.textContent = `${row.isCurrentKing ? '👑 ' : ''}${row.label}`;
    nameTd.append(dot, nm);
    tr.appendChild(nameTd);

    const srn = `${row.wins}/${row.draws}/${row.losses}`;
    const pts = row.points.toFixed(1);
    if (t.format === 'swiss') {
      tr.appendChild(buildCell(String(row.games), 'mono'));
      tr.appendChild(buildCell(srn, 'mono'));
      tr.appendChild(buildCell(pts, 'mono'));
      tr.appendChild(buildCell(row.buchholz.toFixed(1), 'mono'));
      tr.appendChild(buildCell(row.sonnebornBerger.toFixed(1), 'mono'));
    } else if (t.format === 'knockout') {
      const statusTxt = !row.eliminated
        ? (prog.finished && t.championId === row.id ? 'Sieger 🏆' : 'Aktiv')
        : `Aus (R${row.eliminatedRound})`;
      tr.appendChild(buildCell(statusTxt));
      tr.appendChild(buildCell(srn, 'mono'));
      tr.appendChild(buildCell(pts, 'mono'));
    } else if (t.format === 'king_of_the_hill') {
      tr.appendChild(buildCell(row.isCurrentKing ? `👑 ${row.streak}` : String(row.streak), 'mono'));
      tr.appendChild(buildCell(String(row.bestStreak), 'mono'));
      tr.appendChild(buildCell(srn, 'mono'));
      tr.appendChild(buildCell(pts, 'mono'));
    } else {
      tr.appendChild(buildCell(String(row.games), 'mono'));
      tr.appendChild(buildCell(srn, 'mono'));
      tr.appendChild(buildCell(pts, 'mono'));
      tr.appendChild(buildCell(row.sonnebornBerger.toFixed(1), 'mono'));
      tr.appendChild(buildCell(`${row.scorePct.toFixed(0)}%`, 'mono'));
    }
    tr.appendChild(buildCell(String(row.brilliants || 0), 'mono'));
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  el.tournamentStandingsBody.appendChild(table);

  // Kreuztabelle (bis 12 Teilnehmer)
  if (standings.length <= 12 && hl.totalGames > 0) {
    const ct = buildTournamentCrosstable(t);
    const ctWrap = document.createElement('div');
    ctWrap.className = 'crosstable-wrap';
    const ctTitle = document.createElement('div');
    ctTitle.className = 'tourn-round-title';
    ctTitle.textContent = 'Kreuztabelle (Zeile vs. Spalte)';
    const ctTable = document.createElement('table');
    ctTable.className = 'crosstable mono';
    const ctHead = document.createElement('thead');
    const htr = document.createElement('tr');
    htr.appendChild(document.createElement('th'));
    ct.players.forEach((p, idx) => {
      const th = document.createElement('th');
      th.textContent = String(idx + 1);
      th.title = p.label;
      htr.appendChild(th);
    });
    const thPts = document.createElement('th');
    thPts.textContent = 'Pkt';
    htr.appendChild(thPts);
    ctHead.appendChild(htr);
    ctTable.appendChild(ctHead);

    const ctBody = document.createElement('tbody');
    ct.players.forEach((p, rIdx) => {
      const tr = document.createElement('tr');
      const lbl = document.createElement('th');
      lbl.className = 'ct-row-lbl';
      lbl.textContent = `${rIdx + 1}. ${p.label.slice(0, 11)}`;
      lbl.title = p.label;
      tr.appendChild(lbl);
      ct.players.forEach((q) => {
        const td = document.createElement('td');
        if (p.id === q.id) {
          td.className = 'ct-self';
          td.textContent = '×';
        } else {
          const cell = ct.matrix[p.id]?.[q.id];
          if (!cell || cell.games === 0) {
            td.className = 'ct-empty';
            td.textContent = '·';
          } else {
            td.textContent = cell.games === 1
              ? (cell.wins ? '1' : (cell.draws ? '½' : '0'))
              : `${cell.points}/${cell.games}`;
            td.title = `${p.label} vs. ${q.label}: ${cell.wins}S/${cell.draws}R/${cell.losses}N`;
            if (cell.points > cell.games / 2) td.className = 'ct-win';
            else if (cell.points < cell.games / 2) td.className = 'ct-loss';
            else td.className = 'ct-draw';
          }
        }
        tr.appendChild(td);
      });
      const ptsTd = document.createElement('td');
      ptsTd.className = 'ct-pts';
      ptsTd.textContent = p.points.toFixed(1);
      tr.appendChild(ptsTd);
      ctBody.appendChild(tr);
    });
    ctTable.appendChild(ctBody);
    ctWrap.append(ctTitle, ctTable);
    el.tournamentStandingsBody.appendChild(ctWrap);
  }

  // Paarungen nach Runden gruppiert
  const roundMap = new Map();
  for (const m of t.matches) {
    const key = `${m.round}|${m.roundLabel}`;
    if (!roundMap.has(key)) roundMap.set(key, []);
    roundMap.get(key).push(m);
  }
  const roundsGrid = document.createElement('div');
  roundsGrid.className = 'tourn-rounds-grid';
  for (const [key, matches] of roundMap.entries()) {
    const label = key.split('|')[1];
    const card = document.createElement('div');
    card.className = 'tourn-round-card';
    const title = document.createElement('div');
    title.className = 'tourn-round-title';
    title.textContent = label;
    card.appendChild(title);

    for (const m of matches) {
      const row = document.createElement('div');
      const runningSlot = m.status === 'running'
        ? (state.arena.slots || []).find((s) => s.matchId === m.id)
        : null;
      const canOpenArchive = m.status === 'done' && Boolean(m.archiveId);
      row.className = `tourn-match-row${m.status === 'running' ? ' is-running' : ''}${(runningSlot && state.arena.parallelMode) || canOpenArchive ? ' is-clickable' : ''}`;
      const playersTxt = document.createElement('span');
      playersTxt.className = 'tourn-match-players';
      const wLabel = t.players[m.whiteId]?.label || m.whiteId;
      const bLabel = m.blackId ? (t.players[m.blackId]?.label || m.blackId) : 'Freilos';
      playersTxt.textContent = m.blackId ? `${wLabel} vs. ${bLabel}` : `${wLabel} (Freilos)`;
      playersTxt.title = m.reason ? `${playersTxt.textContent} · ${m.reason}` : playersTxt.textContent;

      const tag = document.createElement('span');
      tag.className = 'tourn-tag';
      if (m.status === 'bye') {
        tag.classList.add('is-bye');
        tag.textContent = 'BYE';
      } else if (m.status === 'running') {
        tag.classList.add('is-live');
        tag.textContent = runningSlot ? `▶ Brett ${runningSlot.slotIndex + 1}` : '▶ Läuft';
      } else if (m.status === 'done') {
        tag.classList.add('is-win');
        tag.textContent = m.tiebreakAttempt > 0 ? `${m.result} TB` : m.result;
      } else {
        tag.textContent = m.tiebreakAttempt > 0 ? `TB #${m.tiebreakAttempt}` : 'Offen';
      }
      if (runningSlot && state.arena.parallelMode) {
        row.title = `Klicken, um Brett ${runningSlot.slotIndex + 1} im Fokus zu öffnen`;
        row.addEventListener('click', () => {
          closeTournamentModal();
          focusSlot(runningSlot.slotIndex, { switchToFocus: true });
        });
      } else if (canOpenArchive) {
        row.title = 'Klicken, um diese Partie aus dem Archiv zu laden';
        row.addEventListener('click', () => {
          if (cbs.loadArchivedGameById?.(m.archiveId)) {
            closeTournamentModal();
          } else {
            showToast('Partie nicht mehr im Archiv vorhanden');
          }
        });
      }
      row.append(playersTxt, tag);
      card.appendChild(row);
    }
    roundsGrid.appendChild(card);
  }
  el.tournamentStandingsBody.appendChild(roundsGrid);
}

function setTournamentModalTab(tab) {
  state.arena.tournamentTab = tab === 'standings' ? 'standings' : 'setup';
  const isStandings = state.arena.tournamentTab === 'standings';
  el.tournamentTabSetup?.classList.toggle('active', !isStandings);
  el.tournamentTabStandings?.classList.toggle('active', isStandings);
  if (el.tournamentSetupPane) el.tournamentSetupPane.hidden = isStandings;
  if (el.tournamentStandingsPane) el.tournamentStandingsPane.hidden = !isStandings;
  if (isStandings) renderTournamentStandings();
  else renderTournamentSetup();
}

export function openTournamentModal(tab = 'setup') {
  if (!el.tournamentModal) return;
  const resolvedTab = (tab === 'standings' || (tab === 'auto' && state.arena.tournament)) ? 'standings' : 'setup';
  setTournamentModalTab(resolvedTab);
  el.tournamentModal.hidden = false;
}

export function closeTournamentModal() {
  if (el.tournamentModal) el.tournamentModal.hidden = true;
}

function clearSlotTimer(slot) {
  if (slot && slot.timerId) {
    clearTimeout(slot.timerId);
    slot.timerId = null;
  }
}

function clearAllSlotTimers() {
  for (const slot of state.arena.slots || []) {
    clearSlotTimer(slot);
  }
}

function abortSlotRequest(slot) {
  if (slot && slot.abortController) {
    try { slot.abortController.abort(); } catch { /* ignore */ }
    slot.abortController = null;
  }
}

function abortAllSlotRequests() {
  for (const slot of state.arena.slots || []) {
    abortSlotRequest(slot);
  }
}

function syncMultiBoardLayout() {
  const a = state.arena;
  const hasMulti = state.mode === 'arena' && Boolean(a.parallelMode) && Array.isArray(a.slots) && a.slots.length > 0;
  const gridVisible = hasMulti && a.viewMode === 'grid';
  const focusStripVisible = hasMulti && a.viewMode === 'focus';
  const isSix = gridVisible && a.slots.length >= 5;
  el.workspace?.classList.toggle('is-multiboard', gridVisible);
  el.workspace?.classList.toggle('is-multiboard-6', isSix);
  el.boardStage?.classList.toggle('is-multiboard', gridVisible);
  if (el.arenaMultiboard) el.arenaMultiboard.hidden = !gridVisible;
  if (el.arenaFocusStrip) el.arenaFocusStrip.hidden = !focusStripVisible;
  if (el.btnArenaViewToggle) {
    el.btnArenaViewToggle.hidden = !hasMulti;
    el.btnArenaViewToggle.textContent = a.viewMode === 'grid' ? '🔍 Fokus-Brett' : '⊞ Alle Bretter';
  }
}

export function stopArena({ keepPaused = false } = {}) {
  state.arena.runToken += 1;
  clearArenaTimer();
  clearAllSlotTimers();
  if (state.arena.abortController) {
    try { state.arena.abortController.abort(); } catch { /* ignore */ }
    state.arena.abortController = null;
  }
  abortAllSlotRequests();
  state.arena.running = false;
  if (!keepPaused) {
    resetSlotLiveEval();
    finishedSlotGames.clear();
    if (state.arena.inTournament && state.arena.tournament) {
      for (const m of state.arena.tournament.matches || []) {
        if (m.status === 'running') m.status = 'pending';
      }
    }
    state.arena.paused = false;
    state.arena.tournamentQueue = null;
    state.arena.inTournament = false;
    state.arena.activeMatchId = null;
    state.arena.parallelMode = false;
    state.arena.slots = [];
    slotDomRefs = [];
    if (el.multiboardGrid) el.multiboardGrid.innerHTML = '';
    syncMultiBoardLayout();
  }
  renderArenaPanel();
}

export function renderArenaPanel() {
  if (!el.arenaControls) return;
  const a = state.arena;
  if (el.arenaWhiteModel && el.arenaWhiteModel.value !== a.whiteModel) {
    el.arenaWhiteModel.value = a.whiteModel;
  }
  if (el.arenaBlackModel && el.arenaBlackModel.value !== a.blackModel) {
    el.arenaBlackModel.value = a.blackModel;
  }
  const wMeta = resolveModelMeta(a.whiteModel);
  const bMeta = resolveModelMeta(a.blackModel);
  if (el.arenaWhiteModel && wMeta) el.arenaWhiteModel.title = `${wMeta.label} (${wMeta.limitLabel}): ${wMeta.description}`;
  if (el.arenaBlackModel && bMeta) el.arenaBlackModel.title = `${bMeta.label} (${bMeta.limitLabel}): ${bMeta.description}`;
  if (el.arenaWhiteDesc) el.arenaWhiteDesc.textContent = wMeta ? `${wMeta.label}: ${wMeta.description}` : '';
  if (el.arenaBlackDesc) el.arenaBlackDesc.textContent = bMeta ? `${bMeta.label}: ${bMeta.description}` : '';
  if (el.arenaDepth && el.arenaDepth.value !== String(a.depth)) el.arenaDepth.value = String(a.depth);
  if (el.arenaDelay && el.arenaDelay.value !== String(a.delayMs)) el.arenaDelay.value = String(a.delayMs);
  if (el.arenaStartPack && el.arenaStartPack.value !== a.startPack) el.arenaStartPack.value = a.startPack;
  if (el.arenaSeriesTotal && el.arenaSeriesTotal.value !== String(a.seriesTotal)) el.arenaSeriesTotal.value = String(a.seriesTotal);
  if (el.arenaUseBook) el.arenaUseBook.checked = Boolean(a.useBook);
  if (el.arenaAntiDraw) el.arenaAntiDraw.checked = Boolean(a.antiDraw);
  if (el.arenaContempt && el.arenaContempt.value !== String(a.contemptLevel ?? 1)) {
    el.arenaContempt.value = String(a.contemptLevel ?? 1);
  }
  if (el.arenaAdjudicate) el.arenaAdjudicate.checked = Boolean(a.adjudicate);

  const liveSlotsCount = a.parallelMode
    ? (a.slots || []).filter((s) => s.status === 'running' || s.status === 'starting').length
    : 0;

  if (el.arenaScoreboard) {
    const aMeta = resolveModelMeta(a.baseWhiteModel || a.whiteModel);
    const bMeta2 = resolveModelMeta(a.baseBlackModel || a.blackModel);
    const sc = a.seriesScore || { aWins: 0, bWins: 0, draws: 0 };
    if (a.inTournament && a.tournament) {
      const prog = getTournamentProgress(a.tournament);
      const parTag = a.parallelMode ? ` · ${liveSlotsCount}/${a.slots.length} Bretter` : '';
      el.arenaScoreboard.textContent = `${a.tournament.badge} · R${prog.currentRound}/${prog.totalRounds} · ${prog.played}/${prog.total} Partien${parTag}`;
    } else if (a.tournamentQueue) {
      el.arenaScoreboard.textContent = `🏆 Turnier läuft · noch ${a.tournamentQueue.length + (a.running ? 1 : 0)} Partien`;
    } else if (a.seriesPlayed > 0 || a.seriesTotal > 1) {
      el.arenaScoreboard.textContent = `${aMeta.label} ${sc.aWins} : ${sc.bWins} ${bMeta2.label} (${sc.draws} Remis · ${a.seriesPlayed}/${a.seriesTotal})`;
    } else {
      el.arenaScoreboard.textContent = a.currentStartName ? `Start: ${a.currentStartName}` : '';
    }
  }

  if (el.arenaTournamentMini) {
    if (a.tournament) {
      const prog = getTournamentProgress(a.tournament);
      el.arenaTournamentMini.hidden = false;
      if (prog.finished && prog.champion) {
        el.arenaTournamentMini.textContent = `🏆 ${a.tournament.label} beendet — Sieger: ${prog.champion.label}`;
      } else if (prog.leader) {
        el.arenaTournamentMini.textContent = `${a.tournament.badge}: Führt ${prog.leader.label} (${prog.leader.points.toFixed(1)} Pkt)`;
      } else {
        el.arenaTournamentMini.textContent = `${a.tournament.badge}: Bereit`;
      }
    } else {
      el.arenaTournamentMini.hidden = true;
    }
  }

  if (el.btnArenaTournamentStandings) {
    el.btnArenaTournamentStandings.hidden = !a.tournament;
  }

  if (el.btnArenaStart) {
    el.btnArenaStart.disabled = a.running;
    el.btnArenaStart.textContent = a.paused ? '▶ Fortsetzen' : '▶ Match starten';
  }
  if (el.btnArenaTournament) el.btnArenaTournament.disabled = a.running;
  if (el.btnArenaPause) {
    el.btnArenaPause.disabled = !a.running && !a.paused;
    el.btnArenaPause.textContent = a.paused ? '▶ Weiter' : '⏸ Pause';
  }
  if (el.btnArenaStop) el.btnArenaStop.disabled = !a.running && !a.paused;
  if (el.btnArenaReview) {
    const hasMoves = state.moves.length > 0 || (a.parallelMode && (a.slots || []).some((s) => s.moves?.length > 0));
    el.btnArenaReview.hidden = !(hasMoves && !a.running);
  }

  if (el.arenaStatus) {
    const moveNum = Math.floor(state.moves.length / 2) + 1;
    if (a.parallelMode && a.slots.length > 0) {
      if (a.running) {
        el.arenaStatus.textContent = `Multi-Brett aktiv · ${liveSlotsCount} von ${a.slots.length} Brettern spielen parallel`;
      } else if (a.paused) {
        el.arenaStatus.textContent = `Pausiert · ${liveSlotsCount} aktive Bretter im Turnier`;
      } else {
        el.arenaStatus.textContent = `Turnier beendet · ${a.slots.length} Endstände (zum Inspizieren anklicken)`;
      }
    } else if (state.chess.isGameOver()) {
      el.arenaStatus.textContent = `Beendet nach ${state.moves.length} HZ · ${wMeta.label} vs. ${bMeta.label}`;
    } else if (a.running) {
      const turnSide = state.chess.turn() === 'w' ? `Weiß (${wMeta.label})` : `Schwarz (${bMeta.label})`;
      const st = a.currentStartName ? ` · ${a.currentStartName}` : '';
      el.arenaStatus.textContent = `Läuft · Zug ${moveNum} · ${turnSide} denkt…${st}`;
    } else if (a.paused) {
      el.arenaStatus.textContent = `Pausiert · Zug ${moveNum} · ${wMeta.label} vs. ${bMeta.label}`;
    } else {
      el.arenaStatus.textContent = `Bereit: ${wMeta.label} (W) vs. ${bMeta.label} (S)`;
    }
  }
  syncMultiBoardLayout();
}

function makeEmptyAdjudicationStreak() {
  return { side: null, plies: 0, drawPlies: 0, deadDrawPlies: 0 };
}

function getHalfmoveClock(chess) {
  if (!chess) return 0;
  const parts = String(chess.fen() || '').trim().split(/\s+/);
  const n = parseInt(parts[4], 10);
  return Number.isFinite(n) ? n : 0;
}

function isDeadMinorEndgameArena(chess) {
  if (!chess) return false;
  if (typeof chess.isInsufficientMaterial === 'function' && chess.isInsufficientMaterial()) return true;
  let wMinor = 0;
  let bMinor = 0;
  let wBishops = 0;
  let bBishops = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.type === 'k') continue;
      if (sq.type === 'p' || sq.type === 'r' || sq.type === 'q') return false;
      if (sq.color === 'w') {
        wMinor += 1;
        if (sq.type === 'b') wBishops += 1;
      } else {
        bMinor += 1;
        if (sq.type === 'b') bBishops += 1;
      }
    }
  }
  if (wMinor <= 1 && bMinor <= 1) return true;
  if ((wMinor === 2 && wBishops === 0 && bMinor === 0) || (bMinor === 2 && bBishops === 0 && wMinor === 0)) {
    return true;
  }
  return false;
}

function checkArenaAdjudication(chess, resultData, streak, { adjudicate = true, plyCount = 0 } = {}) {
  const s = streak || makeEmptyAdjudicationStreak();
  const sw = resultData?.scoreWhite;
  const mw = resultData?.mateWhite;
  const hasMate = mw !== null && mw !== undefined;
  const hmc = getHalfmoveClock(chess);

  // 1. Totes Leichtfiguren-Endspiel (immer aktiv)
  if (isDeadMinorEndgameArena(chess) && !hasMate && Math.abs(Number(sw) || 0) <= 80) {
    s.deadDrawPlies = (s.deadDrawPlies || 0) + 1;
    if (s.deadDrawPlies >= 4) {
      return { adjudicatedResult: '1/2-1/2', adjudicatedReason: 'Totes Endspiel (Remis)' };
    }
  } else {
    s.deadDrawPlies = 0;
  }

  // 2. Hartes Sicherheitslimit (immer aktiv)
  if (hmc >= 100) {
    return { adjudicatedResult: '1/2-1/2', adjudicatedReason: '50-Züge-Regel' };
  }
  if (plyCount >= 360) {
    return { adjudicatedResult: '1/2-1/2', adjudicatedReason: 'Zuglimit (180 Züge)' };
  }

  if (!adjudicate || resultData?.isBook) {
    return null;
  }

  // 3. TCEC-Sieg-Entscheidung (≥ +6.0 oder Matt > 4 über 6 HZ)
  const hasBigCp = resultData?.scoreType === 'cp' && Number.isFinite(sw) && Math.abs(sw) >= 600;
  const hasLongMate = hasMate && Math.abs(mw) > 4;
  if (hasBigCp || hasLongMate) {
    const winSide = (hasMate ? mw > 0 : sw > 0) ? 'w' : 'b';
    if (s.side === winSide) s.plies = (s.plies || 0) + 1;
    else {
      s.side = winSide;
      s.plies = 1;
    }
    if (s.plies >= 6) {
      return {
        adjudicatedResult: winSide === 'w' ? '1-0' : '0-1',
        adjudicatedReason: 'TCEC-Entscheidung (≥ +6.0)'
      };
    }
  } else {
    s.side = null;
    s.plies = 0;
  }

  // 4. TCEC-Remis-Entscheidung (±0.12 über 16 HZ nach Zug 35 oder 12 Zügen ohne Fortschritt)
  const isFlatDraw = resultData?.scoreType === 'cp' && !hasMate && Number.isFinite(sw) && Math.abs(sw) <= 12;
  if ((plyCount >= 70 || hmc >= 24) && isFlatDraw) {
    s.drawPlies = (s.drawPlies || 0) + 1;
    if (s.drawPlies >= 16) {
      return { adjudicatedResult: '1/2-1/2', adjudicatedReason: 'TCEC-Remis (0.00)' };
    }
  } else {
    s.drawPlies = 0;
  }

  return null;
}

function getCurrentGameResult() {
  if (state.chess.isCheckmate()) {
    return {
      result: state.chess.turn() === 'w' ? '0-1' : '1-0',
      reason: 'Schachmatt'
    };
  }
  if (state.chess.isStalemate()) return { result: '1/2-1/2', reason: 'Patt' };
  if (state.chess.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'Zugwiederholung' };
  if (typeof state.chess.isDrawByFiftyMoves === 'function' && state.chess.isDrawByFiftyMoves()) {
    return { result: '1/2-1/2', reason: '50-Züge-Regel' };
  }
  if (state.chess.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'Materialmangel' };
  return { result: '1/2-1/2', reason: 'Remis' };
}

async function startTournamentMatch(match, token, { isTiebreak = false } = {}) {
  const a = state.arena;
  markMatchRunning(a.tournament, match.id);
  a.activeMatchId = match.id;
  a.whiteModel = match.whiteId;
  a.blackModel = match.blackId;
  a.baseWhiteModel = match.whiteId;
  a.baseBlackModel = match.blackId;
  a.adjudicationStreak = makeEmptyAdjudicationStreak();
  const pack = isTiebreak
    ? 'tcec_battle'
    : (a.startPack === 'current' ? 'tcec_battle' : a.startPack);
  const start = pickArenaStartPosition(pack, a.seriesPlayed);
  a.currentStartName = start.name;
  await cbs.startNewGame(start.fen, { preserveArena: true });
  renderArenaPanel();
  if (el.tournamentModal && !el.tournamentModal.hidden && a.tournamentTab === 'standings') {
    renderTournamentStandings();
  }
  clearArenaTimer();
  a.timerId = setTimeout(() => stepArenaMove(token), 900);
}

async function handleArenaGameEnded(token, override = null) {
  const a = state.arena;
  const baseRes = getCurrentGameResult();
  const result = override?.adjudicatedResult || baseRes.result;
  const reason = override?.adjudicatedReason || baseRes.reason;
  a.adjudicationStreak = makeEmptyAdjudicationStreak();
  const wMeta = resolveModelMeta(a.whiteModel);
  const bMeta = resolveModelMeta(a.blackModel);
  await waitForLiveEvalDrain(state.gameId, 2500);
  const summary = buildLiveSummary(state.moves, state.reviewByPly);
  const archiveId = `arena-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  recordArenaGameResult({
    whiteModel: a.whiteModel,
    blackModel: a.blackModel,
    whiteLabel: wMeta.label,
    blackLabel: bMeta.label,
    result,
    whiteBrilliants: summary.whiteBrilliants,
    blackBrilliants: summary.blackBrilliants,
    whiteAccuracy: summary.whiteAccuracy,
    blackAccuracy: summary.blackAccuracy
  });
  saveGameToArchive({
    id: archiveId,
    source: 'arena',
    whiteLabel: wMeta.label,
    blackLabel: bMeta.label,
    whiteModel: a.whiteModel,
    blackModel: a.blackModel,
    result,
    reason,
    plyCount: state.moves.length,
    brilliants: summary.totalBrilliants,
    whiteBrilliants: summary.whiteBrilliants,
    blackBrilliants: summary.blackBrilliants,
    accuracyW: summary.whiteAccuracy,
    accuracyB: summary.blackAccuracy,
    counts: summary.counts,
    baseFen: state.baseFen,
    moves: [...state.moves]
  });
  state.lastArchivedGameId = archiveId;
  state.lastArchivedSource = 'arena';
  state.lastArchivedModels = { w: a.whiteModel, b: a.blackModel };
  state.recordedArenaBrilliants = { w: summary.whiteBrilliants, b: summary.blackBrilliants };

  const statsTag = `${summary.totalBrilliants}!! (W ${Math.round(summary.whiteAccuracy)}% · S ${Math.round(summary.blackAccuracy)}%)`;

  if (result === '1/2-1/2') a.seriesScore.draws += 1;
  else {
    const winnerModel = result === '1-0' ? a.whiteModel : a.blackModel;
    if (winnerModel === a.baseWhiteModel) a.seriesScore.aWins += 1;
    else a.seriesScore.bWins += 1;
  }
  a.seriesPlayed += 1;

  // Turnier-Manager (Schweizer System, Liga, K.O., King of the Hill, Gauntlet)
  if (a.inTournament && a.tournament && a.activeMatchId && token === a.runToken && a.running) {
    recordTournamentMatchResult(a.tournament, a.activeMatchId, result, {
      reason,
      startName: a.currentStartName,
      whiteBrilliants: summary.whiteBrilliants,
      blackBrilliants: summary.blackBrilliants,
      plies: state.moves.length,
      archiveId
    });
    a.activeMatchId = null;
    if (el.tournamentModal && !el.tournamentModal.hidden && a.tournamentTab === 'standings') {
      renderTournamentStandings();
    }
    const nextMatch = getNextPendingMatch(a.tournament);
    if (nextMatch) {
      const nextW = resolveModelMeta(nextMatch.whiteId).label;
      const nextB = resolveModelMeta(nextMatch.blackId).label;
      showToast(`${wMeta.label} vs. ${bMeta.label}: ${result} · ${statsTag} — Nächstes: ${nextW} vs. ${nextB}`);
      await startTournamentMatch(nextMatch, token, { isTiebreak: nextMatch.tiebreakAttempt > 0 });
      return;
    }
    const prog = getTournamentProgress(a.tournament);
    const champName = prog.champion?.label || 'Unbekannt';
    saveFinishedTournamentOnce(a.tournament);
    stopArena();
    openTournamentModal('standings');
    showToast(`🏆 ${a.tournament.label} beendet! Sieger: ${champName} · Letztes Match: ${statsTag}`);
    cbs.renderAll();
    return;
  }

  // Mehrpartien-Serie mit automatischem Farbtausch
  if (!a.inTournament && a.seriesPlayed < a.seriesTotal && token === a.runToken && a.running) {
    const tmp = a.whiteModel;
    a.whiteModel = a.blackModel;
    a.blackModel = tmp;
    const nextPack = a.startPack === 'current' ? 'tcec_battle' : a.startPack;
    const start = pickArenaStartPosition(nextPack, Math.floor(a.seriesPlayed / 2));
    a.currentStartName = start.name;
    showToast(`${wMeta.label} vs. ${bMeta.label}: ${result} (${reason}) · ${statsTag} — Farbtausch!`);
    await cbs.startNewGame(start.fen, { preserveArena: true });
    renderArenaPanel();
    clearArenaTimer();
    a.timerId = setTimeout(() => stepArenaMove(token), 900);
    return;
  }

  stopArena();
  showToast(`Arena beendet: ${wMeta.label} vs. ${bMeta.label} → ${result} (${reason}) · ${statsTag}`);
  cbs.renderAll();
}

async function stepArenaMove(token) {
  const a = state.arena;
  if (!a.running || a.paused || token !== a.runToken || state.mode !== 'arena') return;
  if (state.chess.isGameOver()) {
    await handleArenaGameEnded(token);
    return;
  }

  const turn = state.chess.turn();
  const activeModel = turn === 'w' ? a.whiteModel : a.blackModel;
  const activeMeta = resolveModelMeta(activeModel);
  const apiStyle = activeMeta.isCustom ? 'custom' : (activeMeta.isEngineEntrant ? (activeMeta.modelId || 'pure') : activeModel);
  const activeEnginePath = activeMeta.isEngineEntrant
    ? activeMeta.enginePath
    : (turn === 'w' ? (a.whiteEngine || '') : (a.blackEngine || ''));
  const effContempt = Number(a.contemptLevel) || 0;
  const fen = state.chess.fen();
  const uciMoves = state.moves.slice(0, state.viewPly).map((m) => m.uci);
  const ac = new AbortController();
  a.abortController = ac;
  renderArenaPanel();

  try {
    const res = await fetch('/api/move', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fen,
        baseFen: state.baseFen,
        uciMoves,
        depth: a.depth,
        multiPV: apiStyle === 'pure' ? ((a.antiDraw || effContempt >= 2) ? 2 : 1) : (apiStyle === 'loseless' ? 20 : (apiStyle === 'dirtyless' ? 10 : 8)),
        style: apiStyle,
        pureMode: apiStyle === 'pure',
        ...(activeMeta.isCustom ? { customProfile: activeMeta.profile } : {}),
        ...(apiStyle === 'nemesis' && state.weaknessProfile ? { weaknessProfile: state.weaknessProfile } : {}),
        ...(activeEnginePath ? { enginePath: activeEnginePath } : {}),
        avoidRepetition: Boolean(a.antiDraw),
        contemptLevel: effContempt,
        useOpeningBook: Boolean(a.useBook) && !['pure', 'loseless', 'kingless', 'randomless', 'custom'].includes(apiStyle),
        elo: state.elo
      }),
      signal: ac.signal
    });
    const data = await res.json();
    if (token !== a.runToken || !a.running || a.paused || state.mode !== 'arena') return;
    a.abortController = null;
    if (!res.ok || !data.result) {
      stopArena();
      showToast(data.error || 'Arena-Fehler');
      return;
    }
    state.analysis = data.result;
    if (data.result.nativeFallbackWarning && a.warnedNativeFallback !== data.result.nativeFallbackWarning) {
      a.warnedNativeFallback = data.result.nativeFallbackWarning;
      showToast(`⚠ ${data.result.nativeFallbackWarning}`);
    }
    if (!data.result.isBook) {
      state.displayedEval = {
        scoreType: data.result.scoreType,
        scoreWhite: data.result.scoreWhite,
        mateWhite: data.result.mateWhite,
        wdlWhite: data.result.wdlWhite || null
      };
    }
    cbs.executeMoveObject(
      { from: data.result.from, to: data.result.to, promotion: data.result.promotion || undefined },
      { fromEngine: true, brilliantFlag: Boolean(data.result.isBrilliant) }
    );
    if (state.chess.isGameOver()) {
      await handleArenaGameEnded(token);
      return;
    }
    const adj = checkArenaAdjudication(state.chess, data.result, a.adjudicationStreak, {
      adjudicate: Boolean(a.adjudicate),
      plyCount: state.moves.length
    });
    if (adj) {
      await handleArenaGameEnded(token, adj);
      return;
    }
    renderArenaPanel();
    clearArenaTimer();
    a.timerId = setTimeout(() => stepArenaMove(token), Math.max(40, a.delayMs || 500));
  } catch (err) {
    if (err?.name === 'AbortError' || token !== a.runToken) return;
    stopArena();
    showToast(`Arena abgebrochen: ${err.message}`);
  }
}

function getGameResultForChess(chess) {
  if (!chess) return { result: '1/2-1/2', reason: 'Remis' };
  if (chess.isCheckmate()) {
    return {
      result: chess.turn() === 'w' ? '0-1' : '1-0',
      reason: 'Schachmatt'
    };
  }
  if (chess.isStalemate()) return { result: '1/2-1/2', reason: 'Patt' };
  if (chess.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'Zugwiederholung' };
  if (typeof chess.isDrawByFiftyMoves === 'function' && chess.isDrawByFiftyMoves()) {
    return { result: '1/2-1/2', reason: '50-Züge-Regel' };
  }
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'Materialmangel' };
  return { result: '1/2-1/2', reason: 'Remis' };
}

function findCheckedKingSquareLocal(chess) {
  if (!chess || !chess.isCheck()) return null;
  const turn = chess.turn();
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq && sq.type === 'k' && sq.color === turn) return sq.square;
    }
  }
  return null;
}

function createSlotState(slotIndex) {
  return {
    slotIndex,
    matchId: null,
    slotGameId: null,
    whiteModel: null,
    blackModel: null,
    startName: '',
    baseFen: '',
    chess: null,
    moves: [],
    displayedEval: null,
    lastAnalysis: null,
    reviewByPly: new Map(),
    adjudicationStreak: makeEmptyAdjudicationStreak(),
    status: 'idle',
    result: null,
    reason: '',
    isTiebreak: false,
    timerId: null,
    abortController: null,
    flashUntil: 0,
    archiveId: null,
    recordedBrilliants: { w: 0, b: 0 }
  };
}

function createSlotDom(slotIndex) {
  const card = document.createElement('div');
  card.className = 'mb-card is-idle';
  card.dataset.slot = String(slotIndex);

  const makePlayerRow = (isTop) => {
    const row = document.createElement('div');
    row.className = `mb-player ${isTop ? 'mb-top' : 'mb-bot'}`;
    const dot = document.createElement('span');
    dot.className = 'tourn-dot';
    const name = document.createElement('span');
    name.className = 'mb-player-name';
    name.textContent = isTop ? 'Schwarz' : 'Weiß';
    const bril = document.createElement('span');
    bril.className = 'mb-bril-chip';
    bril.hidden = true;
    const pill = document.createElement('span');
    pill.className = isTop ? 'mb-eval-pill' : 'mb-move-pill';
    pill.textContent = isTop ? '0.0' : '–';
    row.append(dot, name, bril, pill);
    return { row, dot, name, bril, pill };
  };

  const top = makePlayerRow(true);
  const body = document.createElement('div');
  body.className = 'mb-body';

  const evalBar = document.createElement('div');
  evalBar.className = 'mb-eval-bar';
  const evalWhite = document.createElement('div');
  evalWhite.className = 'mb-eval-white';
  evalBar.appendChild(evalWhite);

  const boardWrap = document.createElement('div');
  boardWrap.className = 'mb-board-wrap';
  const board = document.createElement('div');
  board.className = 'mb-board';

  const cells = [];
  for (let i = 0; i < 64; i++) {
    const sqEl = document.createElement('div');
    sqEl.className = 'mb-sq';
    const img = document.createElement('img');
    img.className = 'mb-piece';
    img.draggable = false;
    img.hidden = true;
    sqEl.appendChild(img);
    board.appendChild(sqEl);
    cells.push({ el: sqEl, img, cachedKey: '' });
  }

  const resultPill = document.createElement('div');
  resultPill.className = 'mb-result-pill';
  resultPill.hidden = true;
  boardWrap.append(board, resultPill);
  body.append(evalBar, boardWrap);

  const bot = makePlayerRow(false);
  card.append(top.row, body, bot.row);

  card.addEventListener('click', () => {
    focusSlot(slotIndex, { switchToFocus: true });
  });

  return { card, top, bot, evalWhite, cells, resultPill };
}

function mountMultiBoardDom(slotCount) {
  if (!el.multiboardGrid) return;
  el.multiboardGrid.innerHTML = '';
  el.multiboardGrid.dataset.activeCount = String(slotCount);
  slotDomRefs = [];
  const frag = document.createDocumentFragment();
  for (let i = 0; i < slotCount; i++) {
    const dom = createSlotDom(i);
    slotDomRefs.push(dom);
    frag.appendChild(dom.card);
  }
  el.multiboardGrid.appendChild(frag);
}

function countSlotBrilliants(slot) {
  const summary = buildLiveSummary(slot?.moves || [], slot?.reviewByPly || new Map());
  return { w: summary.whiteBrilliants, b: summary.blackBrilliants, total: summary.totalBrilliants, summary };
}

function renderSlotCard(slot) {
  if (!slot) return;
  const dom = slotDomRefs[slot.slotIndex];
  if (!dom) return;

  const isFocused = state.arena.focusedSlotIndex === slot.slotIndex;
  const isFlashing = Date.now() < (slot.flashUntil || 0);
  const isIdle = slot.status === 'idle' || !slot.chess;
  dom.card.classList.toggle('is-focused', isFocused);
  dom.card.classList.toggle('is-brilliant-flash', isFlashing);
  dom.card.classList.toggle('is-idle', isIdle);

  if (isIdle) {
    dom.top.name.textContent = `Brett ${slot.slotIndex + 1} · Frei`;
    dom.bot.name.textContent = 'Wartet auf Paarung';
    dom.top.bril.hidden = true;
    dom.bot.bril.hidden = true;
    dom.top.pill.textContent = '–';
    dom.bot.pill.textContent = 'Frei';
    dom.bot.pill.classList.remove('is-thinking');
    dom.evalWhite.style.height = '50%';
    dom.resultPill.hidden = true;
    for (const c of dom.cells) {
      if (c.cachedKey) {
        c.cachedKey = '';
        c.img.hidden = true;
        c.img.removeAttribute('src');
      }
    }
    return;
  }

  const wMeta = resolveModelMeta(slot.whiteModel);
  const bMeta = resolveModelMeta(slot.blackModel);
  const bril = countSlotBrilliants(slot);
  const ev = evalToBarState(slot.displayedEval);

  dom.top.dot.style.setProperty('--mode-accent', bMeta.accent || '#81b64c');
  dom.top.name.textContent = bMeta.label;
  dom.top.bril.hidden = bril.b <= 0;
  dom.top.bril.textContent = `${bril.b}!!`;
  dom.top.pill.textContent = slot.displayedEval
    ? formatWhiteScore(slot.displayedEval.scoreType, slot.displayedEval.scoreWhite, slot.displayedEval.mateWhite)
    : '0.0';

  dom.bot.dot.style.setProperty('--mode-accent', wMeta.accent || '#81b64c');
  dom.bot.name.textContent = wMeta.label;
  dom.bot.bril.hidden = bril.w <= 0;
  dom.bot.bril.textContent = `${bril.w}!!`;

  const moveNum = Math.floor(slot.moves.length / 2) + 1;
  const lastMv = slot.moves.length > 0 ? slot.moves[slot.moves.length - 1] : null;
  if (slot.status === 'finished') {
    dom.bot.pill.textContent = slot.result || 'Ende';
    dom.bot.pill.classList.remove('is-thinking');
  } else if (slot.status === 'starting') {
    dom.bot.pill.textContent = 'Start…';
    dom.bot.pill.classList.add('is-thinking');
  } else {
    const mvTxt = lastMv ? ` ${lastMv.sanDe || formatSanDe(lastMv.san)}` : '';
    dom.bot.pill.textContent = `Z${moveNum}${mvTxt}`;
    dom.bot.pill.classList.add('is-thinking');
  }

  dom.evalWhite.style.height = `${ev.pct}%`;
  dom.card.title = `Brett ${slot.slotIndex + 1}: ${wMeta.label} vs. ${bMeta.label}${slot.startName ? ` · ${slot.startName}` : ''} (Klicken für Fokus)`;

  if (slot.status === 'finished') {
    dom.resultPill.hidden = false;
    dom.resultPill.textContent = `${slot.result || 'Ende'} · ${slot.reason || 'Beendet'}`;
  } else {
    dom.resultPill.hidden = true;
  }

  const checkedKing = findCheckedKingSquareLocal(slot.chess);
  const pSet = getPieceSet();
  let idx = 0;
  for (let rIdx = 0; rIdx < 8; rIdx++) {
    const rank = RANKS[rIdx];
    for (let fIdx = 0; fIdx < 8; fIdx++) {
      const file = FILES[fIdx];
      const sq = `${file}${rank}`;
      const isLight = (fIdx + parseInt(rank, 10)) % 2 === 1;
      const cell = dom.cells[idx++];
      let cls = `mb-sq ${isLight ? 'light' : 'dark'}`;
      if (lastMv && (lastMv.from === sq || lastMv.to === sq)) cls += ' last-move';
      if (checkedKing === sq) cls += ' in-check';
      if (cell.el.className !== cls) cell.el.className = cls;

      const piece = slot.chess.get(sq);
      const code = piece ? `${piece.color}${piece.type}` : '';
      const key = code ? `${pSet}:${code}` : '';
      if (cell.cachedKey !== key) {
        cell.cachedKey = key;
        if (code) {
          cell.img.src = pieceDataUri(code);
          cell.img.alt = `${piece.color === 'w' ? 'W' : 'S'} ${pieceNameDe(piece.type)}`;
          cell.img.hidden = false;
        } else {
          cell.img.hidden = true;
          cell.img.removeAttribute('src');
        }
      }
    }
  }
}

function renderFocusStrip() {
  if (!el.arenaFocusStrip) return;
  const a = state.arena;
  if (!a.parallelMode || !Array.isArray(a.slots) || a.slots.length === 0) {
    el.arenaFocusStrip.innerHTML = '';
    return;
  }
  el.arenaFocusStrip.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const slot of a.slots) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mb-strip-pill${a.focusedSlotIndex === slot.slotIndex ? ' is-active' : ''}${slot.status === 'finished' ? ' is-done' : ''}`;
    if (!slot.chess) {
      btn.textContent = `B${slot.slotIndex + 1} · Frei`;
      btn.disabled = true;
    } else {
      const wShort = resolveModelMeta(slot.whiteModel).label.slice(0, 8);
      const bShort = resolveModelMeta(slot.blackModel).label.slice(0, 8);
      const statusTxt = slot.status === 'finished'
        ? (slot.result || 'Ende')
        : (slot.displayedEval ? formatWhiteScore(slot.displayedEval.scoreType, slot.displayedEval.scoreWhite, slot.displayedEval.mateWhite) : '0.0');
      btn.textContent = `B${slot.slotIndex + 1}: ${wShort}–${bShort} (${statusTxt})`;
    }
    btn.addEventListener('click', () => {
      focusSlot(slot.slotIndex, { switchToFocus: true });
    });
    frag.appendChild(btn);
  }
  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'mb-strip-pill';
  backBtn.textContent = '⊞ Alle Bretter';
  backBtn.addEventListener('click', () => {
    a.viewMode = 'grid';
    syncMultiBoardLayout();
    renderArenaMultiBoard();
    renderArenaPanel();
  });
  frag.appendChild(backBtn);
  el.arenaFocusStrip.appendChild(frag);
}

export function renderArenaMultiBoard() {
  syncMultiBoardLayout();
  const a = state.arena;
  if (state.mode !== 'arena' || !a.parallelMode || !Array.isArray(a.slots) || a.slots.length === 0) return;

  if (el.multiboardGrid && el.multiboardGrid.children.length !== a.slots.length) {
    mountMultiBoardDom(a.slots.length);
  }
  if (el.multiboardTitle && a.tournament) {
    const prog = getTournamentProgress(a.tournament);
    const liveCount = a.slots.filter((s) => s.status === 'running' || s.status === 'starting').length;
    el.multiboardTitle.textContent = `${a.tournament.badge} · R${prog.currentRound}/${prog.totalRounds} · ${prog.played}/${prog.total} Partien (${liveCount} live)`;
  }
  if (a.viewMode === 'grid') {
    for (const slot of a.slots) renderSlotCard(slot);
  } else {
    renderFocusStrip();
  }
}

function syncFocusedSlotToMainState(slot, { animateMove = null } = {}) {
  const a = state.arena;
  if (state.mode !== 'arena' || !a.parallelMode || a.viewMode !== 'focus' || !slot || !slot.chess) return;
  state.baseFen = slot.baseFen;
  state.moves = [...slot.moves];
  state.chess = new Chess(slot.chess.fen());
  state.viewPly = slot.moves.length;
  state.displayedEval = slot.displayedEval ? { ...slot.displayedEval } : null;
  state.analysis = slot.lastAnalysis || null;
  state.reviewByPly = new Map(slot.reviewByPly);
  state.evalHistory = new Map();
  for (const [ply, rev] of slot.reviewByPly.entries()) {
    state.evalHistory.set(ply, {
      scoreType: rev.mateWhite !== null && rev.mateWhite !== undefined ? 'mate' : 'cp',
      scoreWhite: rev.scoreWhite ?? 0,
      mateWhite: rev.mateWhite ?? null,
      wdlWhite: rev.wdlWhite || null
    });
  }
  a.whiteModel = slot.whiteModel;
  a.blackModel = slot.blackModel;
  a.currentStartName = slot.startName;
  state.gameoverDismissed = slot.status !== 'finished';
  cbs.renderAll(animateMove);
}

function focusSlot(slotIndex, { switchToFocus = false } = {}) {
  const a = state.arena;
  if (!a.parallelMode || !a.slots[slotIndex]) return;
  const slot = a.slots[slotIndex];
  if (!slot.chess) return;
  a.focusedSlotIndex = slotIndex;
  if (switchToFocus) {
    a.viewMode = 'focus';
  }
  syncMultiBoardLayout();
  syncFocusedSlotToMainState(slot);
  renderArenaMultiBoard();
  renderArenaPanel();
}

function toggleMultiBoardView() {
  const a = state.arena;
  if (!a.parallelMode || !a.slots.length) return;
  if (a.viewMode === 'grid') {
    const idx = a.slots[a.focusedSlotIndex]?.chess
      ? a.focusedSlotIndex
      : Math.max(0, a.slots.findIndex((s) => s.chess));
    focusSlot(idx, { switchToFocus: true });
  } else {
    a.viewMode = 'grid';
    syncMultiBoardLayout();
    renderArenaMultiBoard();
    renderArenaPanel();
  }
}

function assignMatchToSlot(slot, match, { isTiebreak = false } = {}) {
  const a = state.arena;
  markMatchRunning(a.tournament, match.id);
  const pack = isTiebreak
    ? 'tcec_battle'
    : (a.startPack === 'current' ? 'tcec_battle' : a.startPack);
  const start = pickArenaStartPosition(pack, (a.seriesPlayed || 0) + slot.slotIndex);
  slot.matchId = match.id;
  slot.slotGameId = `slot-${slot.slotIndex}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  slot.whiteModel = match.whiteId;
  slot.blackModel = match.blackId;
  slot.startName = start.name;
  slot.baseFen = start.fen;
  slot.chess = new Chess(start.fen);
  slot.moves = [];
  slot.displayedEval = null;
  slot.lastAnalysis = null;
  slot.reviewByPly = new Map();
  slot.adjudicationStreak = makeEmptyAdjudicationStreak();
  slot.status = 'starting';
  slot.result = null;
  slot.reason = '';
  slot.isTiebreak = Boolean(isTiebreak);
  slot.flashUntil = 0;
  slot.archiveId = null;
  slot.recordedBrilliants = { w: 0, b: 0 };
}

function fillIdleSlots(token) {
  const a = state.arena;
  if (token !== a.runToken || !a.running || a.paused || !a.inTournament || !a.tournament || !a.parallelMode) return;
  const freeSlots = a.slots.filter((s) => s.status === 'idle' || s.status === 'finished');
  if (freeSlots.length === 0) return;

  const nextMatches = getNextPendingMatches(a.tournament, freeSlots.length);
  for (let i = 0; i < nextMatches.length; i++) {
    const slot = freeSlots[i];
    const match = nextMatches[i];
    assignMatchToSlot(slot, match, { isTiebreak: (match.tiebreakAttempt || 0) > 0 });
    renderSlotCard(slot);
    clearSlotTimer(slot);
    slot.timerId = setTimeout(() => {
      if (token !== a.runToken || !a.running || a.paused || slot.status !== 'starting') return;
      slot.status = 'running';
      renderSlotCard(slot);
      if (a.viewMode === 'focus' && a.focusedSlotIndex === slot.slotIndex) {
        syncFocusedSlotToMainState(slot);
      }
      stepSlotMove(slot, token);
    }, 850);
  }
  renderArenaMultiBoard();
  renderArenaPanel();
  if (el.tournamentModal && !el.tournamentModal.hidden && a.tournamentTab === 'standings') {
    renderTournamentStandings();
  }
}

async function handleSlotGameEnded(slot, token, override = null) {
  const a = state.arena;
  const baseRes = getGameResultForChess(slot.chess);
  const result = override?.adjudicatedResult || baseRes.result;
  const reason = override?.adjudicatedReason || baseRes.reason;
  slot.status = 'finished';
  slot.result = result;
  slot.reason = reason;
  slot.adjudicationStreak = makeEmptyAdjudicationStreak();
  clearSlotTimer(slot);

  const wMeta = resolveModelMeta(slot.whiteModel);
  const bMeta = resolveModelMeta(slot.blackModel);
  const summary = buildLiveSummary(slot.moves, slot.reviewByPly);
  const archiveId = `arena-${Date.now()}-${slot.slotIndex}-${Math.random().toString(36).slice(2, 6)}`;
  slot.archiveId = archiveId;
  slot.recordedBrilliants = { w: summary.whiteBrilliants, b: summary.blackBrilliants };

  recordArenaGameResult({
    whiteModel: slot.whiteModel,
    blackModel: slot.blackModel,
    whiteLabel: wMeta.label,
    blackLabel: bMeta.label,
    result,
    whiteBrilliants: summary.whiteBrilliants,
    blackBrilliants: summary.blackBrilliants,
    whiteAccuracy: summary.whiteAccuracy,
    blackAccuracy: summary.blackAccuracy
  });
  saveGameToArchive({
    id: archiveId,
    source: 'arena',
    whiteLabel: wMeta.label,
    blackLabel: bMeta.label,
    whiteModel: slot.whiteModel,
    blackModel: slot.blackModel,
    result,
    reason,
    plyCount: slot.moves.length,
    brilliants: summary.totalBrilliants,
    whiteBrilliants: summary.whiteBrilliants,
    blackBrilliants: summary.blackBrilliants,
    accuracyW: summary.whiteAccuracy,
    accuracyB: summary.blackAccuracy,
    counts: summary.counts,
    baseFen: slot.baseFen,
    moves: [...slot.moves]
  });

  if (result === '1/2-1/2') a.seriesScore.draws += 1;
  else if (result === '1-0') a.seriesScore.aWins += 1;
  else a.seriesScore.bWins += 1;
  a.seriesPlayed += 1;

  if (a.tournament && slot.matchId) {
    recordTournamentMatchResult(a.tournament, slot.matchId, result, {
      reason,
      startName: slot.startName,
      whiteBrilliants: summary.whiteBrilliants,
      blackBrilliants: summary.blackBrilliants,
      plies: slot.moves.length,
      archiveId
    });
  }

  const now = Date.now();
  if (now - lastEndSoundAt > 250) {
    lastEndSoundAt = now;
    playSound('gameOver');
  }

  if (slot.slotGameId) {
    finishedSlotGames.set(slot.slotGameId, {
      archiveId,
      matchId: slot.matchId,
      whiteModel: slot.whiteModel,
      blackModel: slot.blackModel,
      moves: [...slot.moves],
      reviewByPly: new Map(slot.reviewByPly),
      recordedBrilliants: { ...slot.recordedBrilliants }
    });
    while (finishedSlotGames.size > MAX_FINISHED_SLOT_GAMES) {
      const oldestKey = finishedSlotGames.keys().next().value;
      finishedSlotGames.delete(oldestKey);
    }
  }

  renderSlotCard(slot);
  if (a.viewMode === 'focus' && a.focusedSlotIndex === slot.slotIndex) {
    syncFocusedSlotToMainState(slot);
  }
  renderArenaMultiBoard();
  renderArenaPanel();
  if (el.tournamentModal && !el.tournamentModal.hidden && a.tournamentTab === 'standings') {
    renderTournamentStandings();
  }

  const anyActive = a.slots.some((s) => s.status === 'running' || s.status === 'starting');
  const hasPending = a.tournament ? getNextPendingMatches(a.tournament, 1).length > 0 : false;
  if (a.tournament && a.tournament.status === 'finished' && !anyActive && token === a.runToken) {
    const prog = getTournamentProgress(a.tournament);
    const champName = prog.champion?.label || 'Unbekannt';
    saveFinishedTournamentOnce(a.tournament);
    a.running = false;
    a.paused = false;
    a.activeMatchId = null;
    renderArenaMultiBoard();
    renderArenaPanel();
    openTournamentModal('standings');
    showToast(`🏆 ${a.tournament.label} beendet! Sieger: ${champName}`);
    cbs.renderAll();
    return;
  }

  if (token === a.runToken && a.running && !a.paused && hasPending) {
    clearSlotTimer(slot);
    slot.timerId = setTimeout(() => fillIdleSlots(token), 1400);
  }
}

async function stepSlotMove(slot, token) {
  const a = state.arena;
  if (!a.running || a.paused || token !== a.runToken || state.mode !== 'arena' || !a.parallelMode || slot.status !== 'running') {
    return;
  }
  if (!slot.chess || slot.chess.isGameOver()) {
    await handleSlotGameEnded(slot, token);
    return;
  }

  const turn = slot.chess.turn();
  const activeModel = turn === 'w' ? slot.whiteModel : slot.blackModel;
  const activeMeta = resolveModelMeta(activeModel);
  const apiStyle = activeMeta.isCustom ? 'custom' : (activeMeta.isEngineEntrant ? (activeMeta.modelId || 'pure') : activeModel);
  const activeEnginePath = activeMeta.isEngineEntrant
    ? activeMeta.enginePath
    : (turn === 'w' ? (a.whiteEngine || '') : (a.blackEngine || ''));
  const effContempt = Number(a.contemptLevel) || 0;
  const fen = slot.chess.fen();
  const uciMoves = slot.moves.map((m) => m.uci);
  const ac = new AbortController();
  slot.abortController = ac;

  try {
    const res = await fetch('/api/move', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fen,
        baseFen: slot.baseFen,
        uciMoves,
        depth: a.depth,
        multiPV: apiStyle === 'pure' ? ((a.antiDraw || effContempt >= 2) ? 2 : 1) : (apiStyle === 'loseless' ? 20 : (apiStyle === 'dirtyless' ? 10 : 8)),
        style: apiStyle,
        pureMode: apiStyle === 'pure',
        ...(activeMeta.isCustom ? { customProfile: activeMeta.profile } : {}),
        ...(apiStyle === 'nemesis' && state.weaknessProfile ? { weaknessProfile: state.weaknessProfile } : {}),
        ...(activeEnginePath ? { enginePath: activeEnginePath } : {}),
        avoidRepetition: Boolean(a.antiDraw),
        contemptLevel: effContempt,
        useOpeningBook: Boolean(a.useBook) && !['pure', 'loseless', 'kingless', 'randomless', 'custom'].includes(apiStyle),
        elo: state.elo,
        workerSlot: slot.slotIndex
      }),
      signal: ac.signal
    });
    const data = await res.json();
    if (token !== a.runToken || !a.running || a.paused || state.mode !== 'arena' || !a.parallelMode || slot.status !== 'running') {
      return;
    }
    slot.abortController = null;
    if (!res.ok || !data.result) {
      stopArena();
      showToast(data.error || `Brett ${slot.slotIndex + 1}: Arena-Fehler`);
      return;
    }

    const fenBefore = slot.chess.fen();
    const uciMovesBefore = slot.moves.map((m) => m.uci);
    const moved = slot.chess.move({
      from: data.result.from,
      to: data.result.to,
      ...(data.result.promotion ? { promotion: data.result.promotion } : {})
    });
    if (!moved) {
      await handleSlotGameEnded(slot, token);
      return;
    }
    const fenAfter = slot.chess.fen();
    const uci = `${moved.from}${moved.to}${moved.promotion || ''}`;
    const isBril = Boolean(data.result.isBrilliant);
    const moveRecord = {
      uci,
      san: moved.san,
      sanDe: formatSanDe(moved.san),
      from: moved.from,
      to: moved.to,
      promotion: moved.promotion || null,
      fenBefore,
      fenAfter,
      isBrilliant: isBril
    };
    slot.moves.push(moveRecord);
    slot.lastAnalysis = data.result;
    if (!data.result.isBook) {
      slot.displayedEval = {
        scoreType: data.result.scoreType,
        scoreWhite: data.result.scoreWhite,
        mateWhite: data.result.mateWhite,
        wdlWhite: data.result.wdlWhite || null
      };
    }
    if (isBril) {
      slot.flashUntil = Date.now() + 1800;
    }

    const capturedGameId = slot.slotGameId;
    const capturedMatchId = slot.matchId;
    const capturedWhite = slot.whiteModel;
    const capturedBlack = slot.blackModel;
    const capturedPly = slot.moves.length;
    const capturedArchiveId = slot.archiveId;
    const sanHistoryAfter = slot.moves.map((m) => m.san);
    enqueueSlotMoveClassification(
      {
        slotGameId: capturedGameId,
        ply: capturedPly,
        color: moved.color,
        uci,
        san: moved.san,
        fenBefore,
        fenAfter,
        baseFen: slot.baseFen,
        sanHistory: sanHistoryAfter,
        uciMovesBefore,
        isKnownBrilliant: isBril
      },
      (clsData) => {
        const cls = clsData?.classification;
        if (!cls) return;
        if (slot.slotGameId === capturedGameId && slot.moves[capturedPly - 1] === moveRecord) {
          moveRecord.classification = cls.type;
          moveRecord.symbol = cls.symbol;
          if (cls.type === 'brilliant') {
            moveRecord.isBrilliant = true;
            slot.flashUntil = Date.now() + 1600;
          }
          slot.reviewByPly.set(capturedPly, {
            ply: capturedPly,
            color: moved.color,
            move: uci,
            san: moved.san,
            fenBefore,
            fenAfter,
            scoreWhite: clsData.scoreWhite ?? 0,
            mateWhite: clsData.mateWhite ?? null,
            wdlWhite: clsData.wdlWhite || null,
            classification: cls,
            bestAnalysis: clsData.bestAnalysis || null
          });
          const summary = buildLiveSummary(slot.moves, slot.reviewByPly);
          if (slot.archiveId && slot.archiveId !== capturedArchiveId) {
            const dw = Math.max(0, summary.whiteBrilliants - slot.recordedBrilliants.w);
            const db = Math.max(0, summary.blackBrilliants - slot.recordedBrilliants.b);
            if (dw > 0 || db > 0) {
              slot.recordedBrilliants = { w: summary.whiteBrilliants, b: summary.blackBrilliants };
              addArenaBrilliantsDelta(capturedWhite, capturedBlack, dw, db);
              if (a.tournament) {
                if (a.tournament.players[capturedWhite]) a.tournament.players[capturedWhite].brilliants = (a.tournament.players[capturedWhite].brilliants || 0) + dw;
                if (a.tournament.players[capturedBlack]) a.tournament.players[capturedBlack].brilliants = (a.tournament.players[capturedBlack].brilliants || 0) + db;
                const matchObj = a.tournament.matches.find((m) => m.id === capturedMatchId);
                if (matchObj) {
                  matchObj.whiteBrilliants = (matchObj.whiteBrilliants || 0) + dw;
                  matchObj.blackBrilliants = (matchObj.blackBrilliants || 0) + db;
                }
              }
            }
            updateArchiveGame(slot.archiveId, {
              brilliants: summary.totalBrilliants,
              whiteBrilliants: summary.whiteBrilliants,
              blackBrilliants: summary.blackBrilliants,
              accuracyW: summary.whiteAccuracy,
              accuracyB: summary.blackAccuracy,
              counts: summary.counts
            });
          }
          if (a.viewMode === 'grid') renderSlotCard(slot);
          else if (a.focusedSlotIndex === slot.slotIndex) {
            state.reviewByPly.set(capturedPly, slot.reviewByPly.get(capturedPly));
            renderFocusStrip();
          }
        } else {
          const fin = finishedSlotGames.get(capturedGameId);
          if (fin && fin.moves[capturedPly - 1]) {
            const finMv = fin.moves[capturedPly - 1];
            finMv.classification = cls.type;
            finMv.symbol = cls.symbol;
            if (cls.type === 'brilliant') finMv.isBrilliant = true;
            fin.reviewByPly.set(capturedPly, {
              ply: capturedPly,
              color: moved.color,
              move: uci,
              san: moved.san,
              fenBefore,
              fenAfter,
              scoreWhite: clsData.scoreWhite ?? 0,
              mateWhite: clsData.mateWhite ?? null,
              wdlWhite: clsData.wdlWhite || null,
              classification: cls,
              bestAnalysis: clsData.bestAnalysis || null
            });
            const summary = buildLiveSummary(fin.moves, fin.reviewByPly);
            const dw = Math.max(0, summary.whiteBrilliants - fin.recordedBrilliants.w);
            const db = Math.max(0, summary.blackBrilliants - fin.recordedBrilliants.b);
            if (dw > 0 || db > 0) {
              fin.recordedBrilliants = { w: summary.whiteBrilliants, b: summary.blackBrilliants };
              addArenaBrilliantsDelta(fin.whiteModel, fin.blackModel, dw, db);
              if (a.tournament) {
                if (a.tournament.players[fin.whiteModel]) a.tournament.players[fin.whiteModel].brilliants = (a.tournament.players[fin.whiteModel].brilliants || 0) + dw;
                if (a.tournament.players[fin.blackModel]) a.tournament.players[fin.blackModel].brilliants = (a.tournament.players[fin.blackModel].brilliants || 0) + db;
                const matchObj = a.tournament.matches.find((m) => m.id === fin.matchId);
                if (matchObj) {
                  matchObj.whiteBrilliants = (matchObj.whiteBrilliants || 0) + dw;
                  matchObj.blackBrilliants = (matchObj.blackBrilliants || 0) + db;
                }
              }
              if (el.tournamentModal && !el.tournamentModal.hidden && a.tournamentTab === 'standings') {
                renderTournamentStandings();
              }
            }
            if (fin.archiveId) {
              updateArchiveGame(fin.archiveId, {
                brilliants: summary.totalBrilliants,
                whiteBrilliants: summary.whiteBrilliants,
                blackBrilliants: summary.blackBrilliants,
                accuracyW: summary.whiteAccuracy,
                accuracyB: summary.blackAccuracy,
                counts: summary.counts
              });
            }
          }
        }
      }
    );

    const now = Date.now();
    if (isBril && now - lastBrilSoundAt > 180) {
      lastBrilSoundAt = now;
      playSound('brilliant');
    } else if (a.viewMode === 'focus' && a.focusedSlotIndex === slot.slotIndex && now - lastMoveSoundAt > 280) {
      lastMoveSoundAt = now;
      if (slot.chess.isCheck()) playSound('check');
      else if (moved.captured) playSound('capture');
      else playSound('move');
    }

    if (slot.chess.isGameOver()) {
      await handleSlotGameEnded(slot, token);
      return;
    }

    const adj = checkArenaAdjudication(slot.chess, data.result, slot.adjudicationStreak, {
      adjudicate: Boolean(a.adjudicate),
      plyCount: slot.moves.length
    });
    if (adj) {
      await handleSlotGameEnded(slot, token, adj);
      return;
    }

    if (a.viewMode === 'grid') {
      renderSlotCard(slot);
    } else if (a.focusedSlotIndex === slot.slotIndex) {
      syncFocusedSlotToMainState(slot, { animateMove: { from: moved.from, to: moved.to } });
    } else {
      renderFocusStrip();
    }

    clearSlotTimer(slot);
    slot.timerId = setTimeout(() => stepSlotMove(slot, token), Math.max(40, a.delayMs || 500));
  } catch (err) {
    if (err?.name === 'AbortError' || token !== a.runToken) return;
    stopArena();
    showToast(`Arena abgebrochen (Brett ${slot.slotIndex + 1}): ${err.message}`);
  }
}

async function startConfiguredTournament() {
  cbs.stopStream();
  const a = state.arena;
  const cfg = getTournamentConfig();
  const participants = (cfg.participants || []).map((id) => {
    const m = resolveModelMeta(id);
    return {
      id,
      label: m.label,
      accent: m.accent || '#81b64c',
      enginePath: m.enginePath || null,
      modelId: m.modelId || m.id
    };
  });
  let tournament;
  try {
    tournament = createTournament({
      format: cfg.format,
      participants,
      rounds: cfg.format === 'king_of_the_hill' ? cfg.kothGames : cfg.rounds,
      doubleRound: Boolean(cfg.doubleRound),
      focusId: cfg.focusId
    });
  } catch (err) {
    showToast(err.message || 'Turnier konnte nicht gestartet werden');
    return;
  }

  const maxPar = getMaxParallelBoards();
  const reqParallel = cfg.format === 'king_of_the_hill'
    ? 1
    : Math.max(1, Math.min(maxPar, Number(cfg.parallelBoards) || Math.min(4, maxPar)));
  const initialMatches = getNextPendingMatches(tournament, reqParallel);
  if (initialMatches.length === 0) {
    showToast('Keine Partien im Turnierplan');
    return;
  }

  clearArenaTimer();
  clearAllSlotTimers();
  abortAllSlotRequests();
  resetSlotLiveEval();
  finishedSlotGames.clear();

  a.tournament = tournament;
  a.inTournament = true;
  a.tournamentQueue = null;
  a.seriesPlayed = 0;
  a.seriesScore = { aWins: 0, bWins: 0, draws: 0 };
  a.running = true;
  a.paused = false;
  const token = ++a.runToken;
  closeTournamentModal();

  if (reqParallel <= 1 || initialMatches.length <= 1) {
    a.parallelMode = false;
    a.slots = [];
    slotDomRefs = [];
    if (el.multiboardGrid) el.multiboardGrid.innerHTML = '';
    syncMultiBoardLayout();
    showToast(`${tournament.badge} gestartet!`);
    await startTournamentMatch(initialMatches[0], token);
    return;
  }

  const slotCount = Math.min(reqParallel, maxPar);
  a.parallelMode = true;
  a.viewMode = 'grid';
  a.focusedSlotIndex = 0;
  a.activeMatchId = null;
  a.slots = [];
  for (let i = 0; i < slotCount; i++) {
    a.slots.push(createSlotState(i));
  }
  mountMultiBoardDom(slotCount);

  for (let i = 0; i < initialMatches.length && i < slotCount; i++) {
    assignMatchToSlot(a.slots[i], initialMatches[i], { isTiebreak: (initialMatches[i].tiebreakAttempt || 0) > 0 });
    a.slots[i].status = 'running';
  }

  syncMultiBoardLayout();
  renderArenaMultiBoard();
  renderArenaPanel();
  showToast(`${tournament.badge} gestartet (${initialMatches.length} Bretter gleichzeitig)!`);

  for (let i = 0; i < initialMatches.length && i < slotCount; i++) {
    const slot = a.slots[i];
    slot.timerId = setTimeout(() => stepSlotMove(slot, token), 150 + i * 140);
  }
}

function applyRosterPreset(preset) {
  const cfg = getTournamentConfig();
  const all = getAllSelectableModels();
  if (preset === 'engines') {
    const engines = Array.isArray(state.availableEngines) ? state.availableEngines : [];
    if (engines.length < 2) {
      showToast('Mind. 2 lokale Engines nötig — lade z. B. Stockfish unter ⚙ Parameter → Engine-Manager herunter.');
      return;
    }
    const ids = engines.map((e) => `eng::${e.path}::pure`);
    if (engines.length === 2) {
      ids.push(...engines.map((e) => `eng::${e.path}::brilliant`));
    }
    cfg.participants = ids;
    cfg.parallelBoards = Math.min(Math.max(1, Math.floor(ids.length / 2)), getMaxParallelBoards());
    showToast(`🤖 Engine-vs-Engine: ${ids.length} Teilnehmer gewählt`);
  } else if (preset === 'engines_pack') {
    cfg.participants = ['sf19', 'sf18', 'sf17', 'sf16', 'sf15', 'leela', 'alphazero', 'maia', 'torch', 'dragon', 'obsidian', 'berserk'].filter((id) => all.some((m) => m.id === id));
    cfg.parallelBoards = Math.min(6, getMaxParallelBoards());
    showToast(`🐟 SF 15–19, Leela & Legenden: ${cfg.participants.length} Modelle gewählt`);
  } else if (preset === 'newv8') {
    cfg.participants = ['pure', 'nemesis', 'knightless', 'bishopless', 'speedless', 'centerless', 'queenless'].filter((id) => all.some((m) => m.id === id));
    cfg.parallelBoards = Math.min(3, getMaxParallelBoards());
  } else if (preset === 'allstars') {
    cfg.participants = ['pure', 'nemesis', 'dirtyless', 'trickieless', 'gambitless', 'speedless', 'knightless', 'bishopless', 'centerless', 'aggressive', 'crazy', 'brilliant'].filter((id) => all.some((m) => m.id === id));
    cfg.parallelBoards = Math.min(6, getMaxParallelBoards());
  } else if (preset === 'top12') {
    cfg.participants = ['pure', 'dirtyless', 'trickieless', 'gambitless', 'checkless', 'aggressive', 'crazy', 'brilliant', 'endgameless', 'fortressless', 'pawnless', 'tradeless'].filter((id) => all.some((m) => m.id === id));
    cfg.parallelBoards = Math.min(6, getMaxParallelBoards());
  } else if (preset === 'top8') {
    cfg.participants = ['pure', 'dirtyless', 'trickieless', 'gambitless', 'checkless', 'aggressive', 'crazy', 'brilliant'].filter((id) => all.some((m) => m.id === id));
  } else if (preset === 'top6') {
    cfg.participants = ['pure', 'dirtyless', 'trickieless', 'gambitless', 'checkless', 'aggressive'].filter((id) => all.some((m) => m.id === id));
  } else if (preset === 'reckless') {
    cfg.participants = all.filter((m) => m.group === 'reckless').map((m) => m.id);
  } else if (preset === 'fun') {
    cfg.participants = all.filter((m) => m.group === 'fun' || m.id === 'dirtyless').map((m) => m.id);
  } else if (preset === 'all') {
    cfg.participants = all.filter((m) => !m.isEngineEntrant).map((m) => m.id);
  } else if (preset === 'clear') {
    cfg.participants = [];
  }
  persistArenaSettings();
  refreshTournamentRoster();
}

export function initArena(callbacks) {
  cbs = { ...cbs, ...callbacks };
  if (!el.arenaControls) return;
  restoreArenaSettings();
  populateArenaModelSelects();
  populateArenaEngineSelects();

  el.arenaWhiteModel?.addEventListener('change', () => {
    state.arena.whiteModel = el.arenaWhiteModel.value;
    state.arena.baseWhiteModel = el.arenaWhiteModel.value;
    persistArenaSettings();
    renderArenaPanel();
  });
  el.arenaBlackModel?.addEventListener('change', () => {
    state.arena.blackModel = el.arenaBlackModel.value;
    state.arena.baseBlackModel = el.arenaBlackModel.value;
    persistArenaSettings();
    renderArenaPanel();
  });
  el.btnArenaSwap?.addEventListener('click', () => {
    const tmp = state.arena.whiteModel;
    state.arena.whiteModel = state.arena.blackModel;
    state.arena.blackModel = tmp;
    state.arena.baseWhiteModel = state.arena.whiteModel;
    state.arena.baseBlackModel = state.arena.blackModel;
    persistArenaSettings();
    renderArenaPanel();
  });
  el.arenaStartPack?.addEventListener('change', () => {
    state.arena.startPack = el.arenaStartPack.value || 'tcec_battle';
    persistArenaSettings();
  });
  el.arenaSeriesTotal?.addEventListener('change', () => {
    state.arena.seriesTotal = Math.max(1, Math.min(20, parseInt(el.arenaSeriesTotal.value, 10) || 4));
    persistArenaSettings();
    renderArenaPanel();
  });
  el.arenaDepth?.addEventListener('change', () => {
    state.arena.depth = Math.max(6, Math.min(24, parseInt(el.arenaDepth.value, 10) || 12));
    persistArenaSettings();
  });
  el.arenaDelay?.addEventListener('change', () => {
    state.arena.delayMs = Math.max(40, Math.min(3000, parseInt(el.arenaDelay.value, 10) || 500));
    persistArenaSettings();
  });
  el.arenaUseBook?.addEventListener('change', () => {
    state.arena.useBook = Boolean(el.arenaUseBook.checked);
    persistArenaSettings();
  });
  el.arenaAntiDraw?.addEventListener('change', () => {
    state.arena.antiDraw = Boolean(el.arenaAntiDraw.checked);
    persistArenaSettings();
  });
  el.arenaContempt?.addEventListener('change', () => {
    state.arena.contemptLevel = Math.max(0, Math.min(2, parseInt(el.arenaContempt.value, 10) || 0));
    persistArenaSettings();
  });
  el.arenaAdjudicate?.addEventListener('change', () => {
    state.arena.adjudicate = Boolean(el.arenaAdjudicate.checked);
    persistArenaSettings();
  });
  el.arenaWhiteEngine?.addEventListener('change', () => {
    state.arena.whiteEngine = el.arenaWhiteEngine.value || '';
  });
  el.arenaBlackEngine?.addEventListener('change', () => {
    state.arena.blackEngine = el.arenaBlackEngine.value || '';
  });

  el.btnArenaStart?.addEventListener('click', async () => {
    cbs.stopStream();
    const a = state.arena;
    if (a.paused && a.parallelMode && a.slots.length > 0) {
      a.running = true;
      a.paused = false;
      const token = ++a.runToken;
      renderArenaPanel();
      a.slots.forEach((slot, idx) => {
        if (slot.status === 'running' || slot.status === 'starting') {
          slot.status = 'running';
          clearSlotTimer(slot);
          slot.timerId = setTimeout(() => stepSlotMove(slot, token), 120 + idx * 120);
        }
      });
      fillIdleSlots(token);
      renderArenaMultiBoard();
      return;
    }
    if (!a.paused) {
      a.parallelMode = false;
      a.slots = [];
      slotDomRefs = [];
      if (el.multiboardGrid) el.multiboardGrid.innerHTML = '';
      syncMultiBoardLayout();
      a.inTournament = false;
      a.activeMatchId = null;
      a.adjudicationStreak = makeEmptyAdjudicationStreak();
      a.baseWhiteModel = a.whiteModel;
      a.baseBlackModel = a.blackModel;
      a.seriesPlayed = 0;
      a.seriesScore = { aWins: 0, bWins: 0, draws: 0 };
      a.tournamentQueue = null;
      if (a.startPack && a.startPack !== 'current') {
        const start = pickArenaStartPosition(a.startPack, 0);
        a.currentStartName = start.name;
        await cbs.startNewGame(start.fen, { preserveArena: true });
      } else if (state.chess.isGameOver()) {
        showToast('Stellung beendet — bitte Startpaket wählen oder Neues Spiel starten');
        return;
      } else {
        a.currentStartName = 'Aktuelle Stellung';
      }
    }
    a.running = true;
    a.paused = false;
    const token = ++a.runToken;
    renderArenaPanel();
    stepArenaMove(token);
  });

  el.btnArenaTournament?.addEventListener('click', () => {
    openTournamentModal('setup');
  });
  el.btnArenaTournamentStandings?.addEventListener('click', () => {
    openTournamentModal('standings');
  });
  el.btnArenaViewToggle?.addEventListener('click', toggleMultiBoardView);
  el.btnMultiboardFocus?.addEventListener('click', toggleMultiBoardView);
  el.btnMultiboardStandings?.addEventListener('click', () => {
    openTournamentModal('standings');
  });

  el.btnArenaPause?.addEventListener('click', () => {
    if (state.arena.running) {
      state.arena.paused = true;
      stopArena({ keepPaused: true });
    } else if (state.arena.paused) {
      el.btnArenaStart?.click();
    }
  });

  el.btnArenaStop?.addEventListener('click', () => {
    stopArena({ keepPaused: false });
  });

  el.btnArenaReview?.addEventListener('click', () => {
    const a = state.arena;
    if (a.parallelMode && Array.isArray(a.slots) && a.slots.length > 0) {
      const targetSlot = (a.slots[a.focusedSlotIndex]?.moves?.length > 0 ? a.slots[a.focusedSlotIndex] : null)
        || a.slots.find((s) => s.moves && s.moves.length > 0);
      if (targetSlot && targetSlot.chess) {
        a.viewMode = 'focus';
        syncFocusedSlotToMainState(targetSlot);
      }
    }
    stopArena();
    cbs.startReview();
  });

  el.btnArenaLeaderboard?.addEventListener('click', () => {
    cbs.openLeaderboard?.();
  });

  // Turnier-Modal Bindings
  el.btnCloseTournament?.addEventListener('click', closeTournamentModal);
  el.tournamentModal?.addEventListener('click', (e) => {
    if (e.target === el.tournamentModal) closeTournamentModal();
  });
  el.tournamentTabSetup?.addEventListener('click', () => setTournamentModalTab('setup'));
  el.tournamentTabStandings?.addEventListener('click', () => setTournamentModalTab('standings'));

  el.tournFormat?.addEventListener('change', () => {
    getTournamentConfig().format = el.tournFormat.value || 'swiss';
    persistArenaSettings();
    syncTournamentFormatOptions();
  });
  el.tournRounds?.addEventListener('change', () => {
    getTournamentConfig().rounds = Math.max(1, Math.min(12, parseInt(el.tournRounds.value, 10) || 4));
    persistArenaSettings();
  });
  el.tournDouble?.addEventListener('change', () => {
    getTournamentConfig().doubleRound = Boolean(el.tournDouble.checked);
    persistArenaSettings();
  });
  el.tournFocus?.addEventListener('change', () => {
    getTournamentConfig().focusId = el.tournFocus.value || '';
    persistArenaSettings();
  });
  el.tournKothGames?.addEventListener('change', () => {
    getTournamentConfig().kothGames = Math.max(3, Math.min(30, parseInt(el.tournKothGames.value, 10) || 8));
    persistArenaSettings();
  });
  el.tournParallel?.addEventListener('change', () => {
    const maxPar = getMaxParallelBoards();
    getTournamentConfig().parallelBoards = Math.max(1, Math.min(maxPar, parseInt(el.tournParallel.value, 10) || Math.min(4, maxPar)));
    persistArenaSettings();
    syncTournamentFormatOptions();
  });

  document.querySelectorAll('.tourn-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyRosterPreset(btn.dataset.preset));
  });

  document.querySelectorAll('.arena-qm-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const w = btn.dataset.qmW;
      const b = btn.dataset.qmB;
      if (!w || !b || state.arena.running) return;
      state.arena.whiteModel = w;
      state.arena.blackModel = b;
      state.arena.baseWhiteModel = w;
      state.arena.baseBlackModel = b;
      persistArenaSettings();
      renderArenaPanel();
      showToast(`Duell geladen: ${resolveModelMeta(w).label} vs. ${resolveModelMeta(b).label}`);
    });
  });

  el.btnTournLaunch?.addEventListener('click', () => {
    startConfiguredTournament();
  });

  renderArenaPanel();
  syncTournamentFormatOptions();
}
