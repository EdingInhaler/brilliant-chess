import {
  TOURNAMENT_FORMATS,
  createTournament,
  getNextPendingMatch,
  getTournamentProgress,
  getTournamentStandings,
  markMatchRunning,
  recordTournamentMatchResult
} from '/tournament.js';
import { PLAY_MODE_META, el, showToast, state } from './state.js';
import { pickArenaStartPosition } from './arenaPresets.js';
import { recordArenaGameResult, saveGameToArchive } from './archive.js';
import { buildLiveSummary, waitForLiveEvalDrain } from './liveEval.js';

let cbs = {
  executeMoveObject: () => false,
  renderAll: () => {},
  startReview: () => {},
  stopStream: () => {},
  startNewGame: () => {},
  openLeaderboard: () => {}
};

function clearArenaTimer() {
  if (state.arena.timerId) {
    clearTimeout(state.arena.timerId);
    state.arena.timerId = null;
  }
}

export function resolveModelMeta(id) {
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
  return [...builtIn, ...custom];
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
      participants: ['pure', 'dirtyless', 'trickieless', 'gambitless', 'checkless', 'aggressive']
    };
  }
  return state.arena.tournamentConfig;
}

function syncTournamentFormatOptions() {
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

  const selectedCount = (cfg.participants || []).length;
  if (el.tournRosterCount) {
    el.tournRosterCount.textContent = `${selectedCount} ausgewählt · min. ${fmt.minPlayers}`;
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

  if (prog.finished && prog.champion) {
    const champ = document.createElement('div');
    champ.className = 'tourn-champion-banner';
    champ.textContent = `🏆 Turniersieger (${t.label}): ${prog.champion.label}`;
    el.tournamentStandingsBody.appendChild(champ);
  }

  const banner = document.createElement('div');
  banner.className = 'tourn-banner';
  const left = document.createElement('span');
  left.textContent = `${t.badge} · Runde ${prog.currentRound}/${prog.totalRounds} · ${prog.played}/${prog.total} Partien`;
  const right = document.createElement('span');
  right.className = 'mono muted-meta';
  if (t.format === 'king_of_the_hill' && t.koth && t.players[t.koth.kingId]) {
    right.textContent = `👑 Thron: ${t.players[t.koth.kingId].label}`;
  } else if (prog.leader) {
    right.textContent = `Führt: ${prog.leader.label} (${prog.leader.points})`;
  }
  banner.append(left, right);
  el.tournamentStandingsBody.appendChild(banner);

  // Tabelle
  const table = document.createElement('table');
  table.className = 'leaderboard-table';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  let headers = [];
  if (t.format === 'swiss') {
    headers = ['#', 'Modell', 'Sp', 'S/R/N', 'Pkt', 'Buchholz', 'SB'];
  } else if (t.format === 'knockout') {
    headers = ['#', 'Modell', 'Status', 'S/R/N', 'Pkt'];
  } else if (t.format === 'king_of_the_hill') {
    headers = ['#', 'Modell', 'Thron', 'Max-Serie', 'S/R/N', 'Pkt'];
  } else {
    headers = ['#', 'Modell', 'Sp', 'S/R/N', 'Pkt', 'SB', 'Perf%'];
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
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  el.tournamentStandingsBody.appendChild(table);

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
      row.className = `tourn-match-row${m.status === 'running' ? ' is-running' : ''}`;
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
        tag.textContent = '▶ Läuft';
      } else if (m.status === 'done') {
        tag.classList.add('is-win');
        tag.textContent = m.tiebreakAttempt > 0 ? `${m.result} TB` : m.result;
      } else {
        tag.textContent = m.tiebreakAttempt > 0 ? `TB #${m.tiebreakAttempt}` : 'Offen';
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

export function stopArena({ keepPaused = false } = {}) {
  state.arena.runToken += 1;
  clearArenaTimer();
  if (state.arena.abortController) {
    try { state.arena.abortController.abort(); } catch { /* ignore */ }
    state.arena.abortController = null;
  }
  state.arena.running = false;
  if (!keepPaused) {
    if (state.arena.inTournament && state.arena.tournament && state.arena.activeMatchId) {
      const active = state.arena.tournament.matches.find((m) => m.id === state.arena.activeMatchId);
      if (active && active.status === 'running') active.status = 'pending';
    }
    state.arena.paused = false;
    state.arena.tournamentQueue = null;
    state.arena.inTournament = false;
    state.arena.activeMatchId = null;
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

  if (el.arenaScoreboard) {
    const aMeta = resolveModelMeta(a.baseWhiteModel || a.whiteModel);
    const bMeta2 = resolveModelMeta(a.baseBlackModel || a.blackModel);
    const sc = a.seriesScore || { aWins: 0, bWins: 0, draws: 0 };
    if (a.inTournament && a.tournament) {
      const prog = getTournamentProgress(a.tournament);
      el.arenaScoreboard.textContent = `${a.tournament.badge} · R${prog.currentRound}/${prog.totalRounds} · ${prog.played}/${prog.total} Partien`;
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
    el.btnArenaPause.disabled = !a.running;
    el.btnArenaPause.textContent = a.paused ? '▶ Weiter' : '⏸ Pause';
  }
  if (el.btnArenaStop) el.btnArenaStop.disabled = !a.running && !a.paused;
  if (el.btnArenaReview) {
    el.btnArenaReview.hidden = !(state.moves.length > 0 && !a.running);
  }

  if (el.arenaStatus) {
    const moveNum = Math.floor(state.moves.length / 2) + 1;
    if (state.chess.isGameOver()) {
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
  a.adjudicationStreak = { side: null, plies: 0 };
  const pack = isTiebreak
    ? 'extreme_chaos'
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
  a.adjudicationStreak = { side: null, plies: 0 };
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
    blackBrilliants: summary.blackBrilliants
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
      startName: a.currentStartName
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
  const apiStyle = activeMeta.isCustom ? 'custom' : activeModel;
  const activeEnginePath = turn === 'w' ? (a.whiteEngine || '') : (a.blackEngine || '');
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
        multiPV: apiStyle === 'pure' ? ((effContempt > 0 || a.antiDraw) ? 6 : 1) : (apiStyle === 'loseless' ? 20 : (apiStyle === 'dirtyless' ? 10 : 8)),
        style: apiStyle,
        pureMode: apiStyle === 'pure',
        ...(activeMeta.isCustom ? { customProfile: activeMeta.profile } : {}),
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
    // TCEC-Gewinnentscheidung bei >= +6.0 (oder Matt > 4) über 6 aufeinanderfolgende Halbzüge
    if (a.adjudicate && !data.result.isBook) {
      const sw = data.result.scoreWhite;
      const mw = data.result.mateWhite;
      const hasBigCp = data.result.scoreType === 'cp' && Number.isFinite(sw) && Math.abs(sw) >= 600;
      const hasLongMate = mw !== null && mw !== undefined && Math.abs(mw) > 4;
      if (hasBigCp || hasLongMate) {
        const winSide = (mw !== null && mw !== undefined ? mw > 0 : sw > 0) ? 'w' : 'b';
        if (a.adjudicationStreak?.side === winSide) {
          a.adjudicationStreak.plies += 1;
        } else {
          a.adjudicationStreak = { side: winSide, plies: 1 };
        }
        if (a.adjudicationStreak.plies >= 6) {
          await handleArenaGameEnded(token, {
            adjudicatedResult: winSide === 'w' ? '1-0' : '0-1',
            adjudicatedReason: 'TCEC-Entscheidung (≥ +6.0)'
          });
          return;
        }
      } else {
        a.adjudicationStreak = { side: null, plies: 0 };
      }
    }
    renderArenaPanel();
    clearArenaTimer();
    a.timerId = setTimeout(() => stepArenaMove(token), Math.max(100, a.delayMs || 500));
  } catch (err) {
    if (err?.name === 'AbortError' || token !== a.runToken) return;
    stopArena();
    showToast(`Arena abgebrochen: ${err.message}`);
  }
}

async function startConfiguredTournament() {
  cbs.stopStream();
  const a = state.arena;
  const cfg = getTournamentConfig();
  const participants = (cfg.participants || []).map((id) => {
    const m = resolveModelMeta(id);
    return { id, label: m.label, accent: m.accent || '#81b64c' };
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

  const firstMatch = getNextPendingMatch(tournament);
  if (!firstMatch) {
    showToast('Keine Partien im Turnierplan');
    return;
  }

  a.tournament = tournament;
  a.inTournament = true;
  a.tournamentQueue = null;
  a.seriesPlayed = 0;
  a.seriesScore = { aWins: 0, bWins: 0, draws: 0 };
  a.running = true;
  a.paused = false;
  const token = ++a.runToken;
  closeTournamentModal();
  showToast(`${tournament.badge} gestartet!`);
  await startTournamentMatch(firstMatch, token);
}

function applyRosterPreset(preset) {
  const cfg = getTournamentConfig();
  const all = getAllSelectableModels();
  if (preset === 'top6') {
    cfg.participants = ['pure', 'dirtyless', 'trickieless', 'gambitless', 'checkless', 'aggressive'].filter((id) => all.some((m) => m.id === id));
  } else if (preset === 'reckless') {
    cfg.participants = all.filter((m) => m.group === 'reckless').map((m) => m.id);
  } else if (preset === 'fun') {
    cfg.participants = all.filter((m) => m.group === 'fun' || m.id === 'dirtyless').map((m) => m.id);
  } else if (preset === 'all') {
    cfg.participants = all.map((m) => m.id);
  } else if (preset === 'clear') {
    cfg.participants = [];
  }
  refreshTournamentRoster();
}

export function initArena(callbacks) {
  cbs = { ...cbs, ...callbacks };
  if (!el.arenaControls) return;
  populateArenaModelSelects();
  populateArenaEngineSelects();

  el.arenaWhiteModel?.addEventListener('change', () => {
    state.arena.whiteModel = el.arenaWhiteModel.value;
    state.arena.baseWhiteModel = el.arenaWhiteModel.value;
    renderArenaPanel();
  });
  el.arenaBlackModel?.addEventListener('change', () => {
    state.arena.blackModel = el.arenaBlackModel.value;
    state.arena.baseBlackModel = el.arenaBlackModel.value;
    renderArenaPanel();
  });
  el.btnArenaSwap?.addEventListener('click', () => {
    const tmp = state.arena.whiteModel;
    state.arena.whiteModel = state.arena.blackModel;
    state.arena.blackModel = tmp;
    state.arena.baseWhiteModel = state.arena.whiteModel;
    state.arena.baseBlackModel = state.arena.blackModel;
    renderArenaPanel();
  });
  el.arenaStartPack?.addEventListener('change', () => {
    state.arena.startPack = el.arenaStartPack.value || 'tcec_battle';
  });
  el.arenaSeriesTotal?.addEventListener('change', () => {
    state.arena.seriesTotal = Math.max(1, Math.min(20, parseInt(el.arenaSeriesTotal.value, 10) || 4));
    renderArenaPanel();
  });
  el.arenaDepth?.addEventListener('change', () => {
    state.arena.depth = Math.max(6, Math.min(24, parseInt(el.arenaDepth.value, 10) || 12));
  });
  el.arenaDelay?.addEventListener('change', () => {
    state.arena.delayMs = Math.max(100, Math.min(3000, parseInt(el.arenaDelay.value, 10) || 500));
  });
  el.arenaUseBook?.addEventListener('change', () => {
    state.arena.useBook = Boolean(el.arenaUseBook.checked);
  });
  el.arenaAntiDraw?.addEventListener('change', () => {
    state.arena.antiDraw = Boolean(el.arenaAntiDraw.checked);
  });
  el.arenaContempt?.addEventListener('change', () => {
    state.arena.contemptLevel = Math.max(0, Math.min(2, parseInt(el.arenaContempt.value, 10) || 0));
  });
  el.arenaAdjudicate?.addEventListener('change', () => {
    state.arena.adjudicate = Boolean(el.arenaAdjudicate.checked);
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
    if (!a.paused) {
      a.inTournament = false;
      a.activeMatchId = null;
      a.adjudicationStreak = { side: null, plies: 0 };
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

  el.btnArenaPause?.addEventListener('click', () => {
    if (!state.arena.running) return;
    state.arena.paused = true;
    stopArena({ keepPaused: true });
  });

  el.btnArenaStop?.addEventListener('click', () => {
    stopArena({ keepPaused: false });
  });

  el.btnArenaReview?.addEventListener('click', () => {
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
    syncTournamentFormatOptions();
  });
  el.tournRounds?.addEventListener('change', () => {
    getTournamentConfig().rounds = Math.max(1, Math.min(12, parseInt(el.tournRounds.value, 10) || 4));
  });
  el.tournDouble?.addEventListener('change', () => {
    getTournamentConfig().doubleRound = Boolean(el.tournDouble.checked);
  });
  el.tournFocus?.addEventListener('change', () => {
    getTournamentConfig().focusId = el.tournFocus.value || '';
  });
  el.tournKothGames?.addEventListener('change', () => {
    getTournamentConfig().kothGames = Math.max(3, Math.min(30, parseInt(el.tournKothGames.value, 10) || 8));
  });

  document.querySelectorAll('.tourn-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyRosterPreset(btn.dataset.preset));
  });

  el.btnTournLaunch?.addEventListener('click', () => {
    startConfiguredTournament();
  });

  renderArenaPanel();
  syncTournamentFormatOptions();
}
