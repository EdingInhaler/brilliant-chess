import {
  CUSTOM_MODELS_KEY,
  DAILY_CHALLENGE_KEY,
  PLAY_MODE_META,
  SAVED_BRILLIANTS_KEY,
  TRAINER_SOLVED_KEY,
  TRAINER_STREAK_KEY,
  WEAKNESS_PROFILE_KEY,
  el,
  loadJsonStorage,
  saveJsonStorage,
  showToast,
  state
} from './state.js';

export const ARCHIVE_KEY = 'brilliant-chess-v6-archive';
export const ARENA_STATS_KEY = 'brilliant-chess-v6-arena-stats';
export const PERSONAL_STATS_KEY = 'brilliant-chess-v6-personal-stats';
export const TOURNAMENT_HISTORY_KEY = 'brilliant-chess-v7-tournaments';

const MAX_ARCHIVE = 100;
const MAX_TOURNAMENTS = 20;

export function loadArchive() {
  const arr = loadJsonStorage(ARCHIVE_KEY, []);
  return Array.isArray(arr) ? arr : [];
}

export function saveGameToArchive(entry) {
  if (!entry || !entry.id) return;
  const list = loadArchive().filter((g) => g.id !== entry.id);
  const wBril = Number.isFinite(entry.whiteBrilliants) ? entry.whiteBrilliants : 0;
  const bBril = Number.isFinite(entry.blackBrilliants) ? entry.blackBrilliants : 0;
  const totalBril = Number.isFinite(entry.brilliants) ? entry.brilliants : (wBril + bBril);
  list.unshift({
    id: entry.id,
    date: entry.date || new Date().toISOString(),
    source: entry.source || 'play',
    whiteLabel: entry.whiteLabel || 'Weiß',
    blackLabel: entry.blackLabel || 'Schwarz',
    whiteModel: entry.whiteModel || null,
    blackModel: entry.blackModel || null,
    result: entry.result || '*',
    reason: entry.reason || '',
    plyCount: Number(entry.plyCount) || (Array.isArray(entry.moves) ? entry.moves.length : 0),
    brilliants: Math.max(0, totalBril),
    whiteBrilliants: Math.max(0, wBril),
    blackBrilliants: Math.max(0, bBril),
    counts: entry.counts || null,
    mistakes: Array.isArray(entry.mistakes) ? entry.mistakes.slice(0, 8) : [],
    accuracyW: Number.isFinite(entry.accuracyW) ? entry.accuracyW : null,
    accuracyB: Number.isFinite(entry.accuracyB) ? entry.accuracyB : null,
    baseFen: entry.baseFen,
    moves: Array.isArray(entry.moves) ? entry.moves : []
  });
  saveJsonStorage(ARCHIVE_KEY, list.slice(0, MAX_ARCHIVE));
}

export function updateArchiveGame(id, patch = {}) {
  if (!id || !patch || typeof patch !== 'object') return false;
  const list = loadArchive();
  const idx = list.findIndex((g) => g.id === id);
  if (idx === -1) return false;
  const cur = list[idx];
  list[idx] = {
    ...cur,
    ...patch,
    id: cur.id
  };
  saveJsonStorage(ARCHIVE_KEY, list);
  return true;
}

export function deleteArchiveGame(id) {
  const next = loadArchive().filter((g) => g.id !== id);
  saveJsonStorage(ARCHIVE_KEY, next);
}

export function clearArchive() {
  saveJsonStorage(ARCHIVE_KEY, []);
}

export function loadTournamentHistory() {
  const arr = loadJsonStorage(TOURNAMENT_HISTORY_KEY, []);
  return Array.isArray(arr) ? arr : [];
}

export function saveTournamentToHistory(entry) {
  if (!entry || !entry.id) return;
  const list = loadTournamentHistory().filter((t) => t.id !== entry.id);
  list.unshift({
    id: entry.id,
    date: entry.date || new Date().toISOString(),
    format: entry.format || 'swiss',
    label: entry.label || 'Turnier',
    badge: entry.badge || '🏆 Turnier',
    totalGames: Number(entry.totalGames) || 0,
    decisivePct: Number(entry.decisivePct) || 0,
    totalBrilliants: Number(entry.totalBrilliants) || 0,
    championLabel: entry.championLabel || 'Unbekannt',
    podium: Array.isArray(entry.podium) ? entry.podium.slice(0, 3) : [],
    brilliantKing: entry.brilliantKing || null
  });
  saveJsonStorage(TOURNAMENT_HISTORY_KEY, list.slice(0, MAX_TOURNAMENTS));
}

export function deleteTournamentHistoryEntry(id) {
  saveJsonStorage(TOURNAMENT_HISTORY_KEY, loadTournamentHistory().filter((t) => t.id !== id));
}

export function clearTournamentHistory() {
  saveJsonStorage(TOURNAMENT_HISTORY_KEY, []);
}

export function loadArenaStats() {
  const obj = loadJsonStorage(ARENA_STATS_KEY, {});
  return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
}

function ensureStat(stats, key, label) {
  if (!stats[key]) {
    stats[key] = {
      id: key,
      label: label || PLAY_MODE_META[key]?.label || key,
      games: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      brilliants: 0,
      accSum: 0,
      accCount: 0,
      h2h: {},
      elo: 1500
    };
  }
  if (!Number.isFinite(stats[key].brilliants)) stats[key].brilliants = 0;
  if (!Number.isFinite(stats[key].accSum)) stats[key].accSum = 0;
  if (!Number.isFinite(stats[key].accCount)) stats[key].accCount = 0;
  if (!stats[key].h2h || typeof stats[key].h2h !== 'object') stats[key].h2h = {};
  if (label) stats[key].label = label;
  return stats[key];
}

export function recordArenaGameResult({
  whiteModel,
  blackModel,
  whiteLabel,
  blackLabel,
  result,
  whiteBrilliants = 0,
  blackBrilliants = 0,
  whiteAccuracy = null,
  blackAccuracy = null
}) {
  if (!whiteModel || !blackModel) return;
  const stats = loadArenaStats();
  const w = ensureStat(stats, whiteModel, whiteLabel);
  const b = ensureStat(stats, blackModel, blackLabel);
  const scoreW = result === '1-0' ? 1 : result === '0-1' ? 0 : 0.5;
  const scoreB = 1 - scoreW;

  w.games += 1;
  b.games += 1;
  w.brilliants += Math.max(0, Number(whiteBrilliants) || 0);
  b.brilliants += Math.max(0, Number(blackBrilliants) || 0);
  if (Number.isFinite(whiteAccuracy)) {
    w.accSum += whiteAccuracy;
    w.accCount += 1;
  }
  if (Number.isFinite(blackAccuracy)) {
    b.accSum += blackAccuracy;
    b.accCount += 1;
  }
  if (!w.h2h[blackModel]) w.h2h[blackModel] = { label: b.label, w: 0, d: 0, l: 0 };
  if (!b.h2h[whiteModel]) b.h2h[whiteModel] = { label: w.label, w: 0, d: 0, l: 0 };
  w.h2h[blackModel].label = b.label;
  b.h2h[whiteModel].label = w.label;

  if (scoreW === 1) {
    w.wins += 1; b.losses += 1;
    w.h2h[blackModel].w += 1; b.h2h[whiteModel].l += 1;
  } else if (scoreW === 0) {
    w.losses += 1; b.wins += 1;
    w.h2h[blackModel].l += 1; b.h2h[whiteModel].w += 1;
  } else {
    w.draws += 1; b.draws += 1;
    w.h2h[blackModel].d += 1; b.h2h[whiteModel].d += 1;
  }

  const K = 24;
  const expW = 1 / (1 + Math.pow(10, (b.elo - w.elo) / 400));
  const expB = 1 - expW;
  w.elo = Math.round(w.elo + K * (scoreW - expW));
  b.elo = Math.round(b.elo + K * (scoreB - expB));
  saveJsonStorage(ARENA_STATS_KEY, stats);
}

export function addArenaBrilliantsDelta(whiteModel, blackModel, deltaW = 0, deltaB = 0) {
  const dw = Math.max(0, Number(deltaW) || 0);
  const db = Math.max(0, Number(deltaB) || 0);
  if (dw === 0 && db === 0) return;
  const stats = loadArenaStats();
  let changed = false;
  if (dw > 0 && whiteModel) {
    ensureStat(stats, whiteModel).brilliants += dw;
    changed = true;
  }
  if (db > 0 && blackModel) {
    ensureStat(stats, blackModel).brilliants += db;
    changed = true;
  }
  if (changed) saveJsonStorage(ARENA_STATS_KEY, stats);
}

export function resetArenaStats() {
  saveJsonStorage(ARENA_STATS_KEY, {});
}

export function loadPersonalStats() {
  const obj = loadJsonStorage(PERSONAL_STATS_KEY, { games: 0, wins: 0, draws: 0, losses: 0, brilliants: 0, bestAccuracy: null, byModel: {} });
  if (!obj || typeof obj !== 'object') return { games: 0, wins: 0, draws: 0, losses: 0, brilliants: 0, bestAccuracy: null, byModel: {} };
  if (!obj.byModel || typeof obj.byModel !== 'object') obj.byModel = {};
  if (!Number.isFinite(obj.brilliants)) obj.brilliants = 0;
  return obj;
}

export function recordPersonalGameResult({ model, outcome, brilliants = 0, accuracy = null }) {
  const s = loadPersonalStats();
  s.games += 1;
  if (outcome === 'win') s.wins += 1;
  else if (outcome === 'loss') s.losses += 1;
  else s.draws += 1;
  s.brilliants += Math.max(0, Number(brilliants) || 0);
  if (Number.isFinite(accuracy) && (s.bestAccuracy === null || accuracy > s.bestAccuracy)) {
    s.bestAccuracy = accuracy;
  }
  if (model) {
    if (!s.byModel[model]) s.byModel[model] = { games: 0, wins: 0, draws: 0, losses: 0 };
    s.byModel[model].games += 1;
    if (outcome === 'win') s.byModel[model].wins += 1;
    else if (outcome === 'loss') s.byModel[model].losses += 1;
    else s.byModel[model].draws += 1;
  }
  saveJsonStorage(PERSONAL_STATS_KEY, s);
}

export function addPersonalBrilliantsDelta(delta = 0) {
  const d = Math.max(0, Number(delta) || 0);
  if (d === 0) return;
  const s = loadPersonalStats();
  s.brilliants += d;
  saveJsonStorage(PERSONAL_STATS_KEY, s);
}

export function exportAllUserData() {
  return {
    app: 'brilliant-chess',
    version: '9.0.0',
    exportedAt: new Date().toISOString(),
    archive: loadArchive(),
    arenaStats: loadArenaStats(),
    personalStats: loadPersonalStats(),
    tournaments: loadTournamentHistory(),
    customModels: Array.isArray(state.customModels) ? state.customModels : [],
    savedBrilliants: Array.isArray(state.savedBrilliants) ? state.savedBrilliants : [],
    trainerStreak: Number(state.trainerStreak) || 0,
    trainerSolvedIds: Array.isArray(state.trainerSolvedIds) ? state.trainerSolvedIds : [],
    weaknessProfile: state.weaknessProfile || null,
    dailyChallenge: state.dailyChallenge || null
  };
}

export function importAllUserData(payload) {
  if (!payload || typeof payload !== 'object' || payload.app !== 'brilliant-chess') {
    throw new Error('Ungültige Brilliant-Chess-Backup-Datei.');
  }
  let imported = { games: 0, tournaments: 0, customModels: 0 };
  if (Array.isArray(payload.archive)) {
    saveJsonStorage(ARCHIVE_KEY, payload.archive.slice(0, MAX_ARCHIVE));
    imported.games = Math.min(payload.archive.length, MAX_ARCHIVE);
  }
  if (payload.arenaStats && typeof payload.arenaStats === 'object' && !Array.isArray(payload.arenaStats)) {
    saveJsonStorage(ARENA_STATS_KEY, payload.arenaStats);
  }
  if (payload.personalStats && typeof payload.personalStats === 'object' && !Array.isArray(payload.personalStats)) {
    saveJsonStorage(PERSONAL_STATS_KEY, payload.personalStats);
  }
  if (Array.isArray(payload.tournaments)) {
    saveJsonStorage(TOURNAMENT_HISTORY_KEY, payload.tournaments.slice(0, MAX_TOURNAMENTS));
    imported.tournaments = Math.min(payload.tournaments.length, MAX_TOURNAMENTS);
  }
  if (Array.isArray(payload.customModels)) {
    state.customModels = payload.customModels;
    saveJsonStorage(CUSTOM_MODELS_KEY, state.customModels);
    imported.customModels = payload.customModels.length;
  }
  if (Array.isArray(payload.savedBrilliants)) {
    state.savedBrilliants = payload.savedBrilliants;
    saveJsonStorage(SAVED_BRILLIANTS_KEY, state.savedBrilliants);
  }
  if (Number.isFinite(payload.trainerStreak)) {
    state.trainerStreak = Math.max(0, Math.round(payload.trainerStreak));
    saveJsonStorage(TRAINER_STREAK_KEY, state.trainerStreak);
  }
  if (Array.isArray(payload.trainerSolvedIds)) {
    state.trainerSolvedIds = [...new Set(payload.trainerSolvedIds.map(String))];
    saveJsonStorage(TRAINER_SOLVED_KEY, state.trainerSolvedIds);
  }
  if (payload.weaknessProfile && typeof payload.weaknessProfile === 'object') {
    state.weaknessProfile = payload.weaknessProfile;
    saveJsonStorage(WEAKNESS_PROFILE_KEY, state.weaknessProfile);
  }
  if (payload.dailyChallenge && typeof payload.dailyChallenge === 'object') {
    state.dailyChallenge = payload.dailyChallenge;
    saveJsonStorage(DAILY_CHALLENGE_KEY, state.dailyChallenge);
  }
  return imported;
}

export function renderArchiveModal({ onLoadGame, onReviewGame, onBackupImported, filterText = '' } = {}) {
  const body = el.archiveModalBody;
  if (!body) return;
  const tab = state.archiveTab || 'games';

  el.archiveTabGames?.classList.toggle('active', tab === 'games');
  el.archiveTabStats?.classList.toggle('active', tab === 'stats');
  el.archiveTabTournaments?.classList.toggle('active', tab === 'tournaments');

  body.innerHTML = '';

  if (tab === 'tournaments') {
    const history = loadTournamentHistory();
    const head = document.createElement('div');
    head.className = 'panel-head';
    const lbl = document.createElement('span');
    lbl.className = 'section-label';
    lbl.textContent = `🏆 Abgeschlossene Turniere (${history.length})`;
    const btnClear = document.createElement('button');
    btnClear.type = 'button';
    btnClear.className = 'btn btn-secondary btn-xs';
    btnClear.textContent = 'Historie leeren';
    btnClear.addEventListener('click', () => {
      clearTournamentHistory();
      showToast('Turnier-Historie geleert');
      renderArchiveModal({ onLoadGame, onReviewGame, onBackupImported });
    });
    head.append(lbl, btnClear);
    body.appendChild(head);

    if (history.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'Noch keine abgeschlossenen Turniere gespeichert.';
      body.appendChild(empty);
      return;
    }

    const list = document.createElement('div');
    list.className = 'archive-list';
    for (const t of history) {
      const row = document.createElement('div');
      row.className = 'archive-row';
      const meta = document.createElement('div');
      meta.className = 'archive-meta';
      const title = document.createElement('strong');
      title.textContent = `${t.badge} — 🏆 ${t.championLabel}`;
      const sub = document.createElement('span');
      sub.className = 'muted-meta mono';
      const dStr = t.date ? t.date.slice(0, 10) : '';
      const podTxt = (t.podium || []).map((p, i) => `${['🥇', '🥈', '🥉'][i] || ''}${p.label}`).join(' · ');
      const kingTxt = t.brilliantKing ? ` · !!-König: ${t.brilliantKing.label} (${t.brilliantKing.brilliants})` : '';
      sub.textContent = `${dStr} · ${t.totalGames} Partien · ${t.decisivePct}% entschieden · ${t.totalBrilliants}!!${kingTxt}${podTxt ? ` · ${podTxt}` : ''}`;
      meta.append(title, sub);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-secondary btn-xs';
      del.textContent = '✕';
      del.title = 'Turnier löschen';
      del.addEventListener('click', () => {
        deleteTournamentHistoryEntry(t.id);
        renderArchiveModal({ onLoadGame, onReviewGame, onBackupImported });
      });
      row.append(meta, del);
      list.appendChild(row);
    }
    body.appendChild(list);
    return;
  }

  if (tab === 'games') {
    const controls = document.createElement('div');
    controls.className = 'archive-controls-row';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'text-input';
    input.placeholder = 'Filtern (Modell, Ergebnis, Datum)…';
    input.value = filterText;

    const btnBackup = document.createElement('button');
    btnBackup.type = 'button';
    btnBackup.className = 'btn btn-secondary btn-xs';
    btnBackup.textContent = '⬇ Backup';
    btnBackup.title = 'Alle Partien, Statistiken, Turniere & Custom-Modelle als JSON sichern';
    btnBackup.addEventListener('click', () => {
      const json = JSON.stringify(exportAllUserData(), null, 2);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `brilliant-chess-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Backup heruntergeladen!');
    });

    const fileInp = document.createElement('input');
    fileInp.type = 'file';
    fileInp.accept = '.json,application/json';
    fileInp.hidden = true;
    fileInp.addEventListener('change', async () => {
      const file = fileInp.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const res = importAllUserData(parsed);
        showToast(`Backup importiert: ${res.games} Partien, ${res.tournaments} Turniere, ${res.customModels} Modelle`);
        onBackupImported?.();
        renderArchiveModal({ onLoadGame, onReviewGame, onBackupImported });
      } catch (err) {
        showToast(`Import fehlgeschlagen: ${err.message}`);
      }
      fileInp.value = '';
    });

    const btnImport = document.createElement('button');
    btnImport.type = 'button';
    btnImport.className = 'btn btn-secondary btn-xs';
    btnImport.textContent = '⬆ Import';
    btnImport.addEventListener('click', () => fileInp.click());

    const btnClear = document.createElement('button');
    btnClear.type = 'button';
    btnClear.className = 'btn btn-secondary btn-xs';
    btnClear.textContent = 'Leeren';
    btnClear.addEventListener('click', () => {
      clearArchive();
      showToast('Partien-Archiv geleert');
      renderArchiveModal({ onLoadGame, onReviewGame, onBackupImported, filterText: '' });
    });

    controls.append(input, btnBackup, btnImport, fileInp, btnClear);
    body.appendChild(controls);

    const listWrap = document.createElement('div');
    listWrap.className = 'archive-list';
    body.appendChild(listWrap);

    const drawList = (q) => {
      const needle = q.trim().toLowerCase();
      const games = loadArchive().filter((g) => {
        if (!needle) return true;
        const hay = `${g.whiteLabel} ${g.blackLabel} ${g.result} ${g.reason} ${g.source} ${g.date}`.toLowerCase();
        return hay.includes(needle);
      });
      listWrap.innerHTML = '';
      if (games.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'Noch keine abgeschlossenen Partien gespeichert.';
        listWrap.appendChild(empty);
        return;
      }
      for (const g of games) {
        const row = document.createElement('div');
        row.className = 'archive-row';

        const meta = document.createElement('div');
        meta.className = 'archive-meta';
        const title = document.createElement('strong');
        title.textContent = `${g.whiteLabel} vs. ${g.blackLabel}`;
        const sub = document.createElement('span');
        sub.className = 'muted-meta mono';
        const dStr = g.date ? g.date.slice(0, 10) : '';
        const srcTag = g.source === 'arena' ? 'Arena' : 'Spiel';
        const accTag = Number.isFinite(g.accuracyW) && Number.isFinite(g.accuracyB)
          ? ` · W ${Math.round(g.accuracyW)}% · S ${Math.round(g.accuracyB)}%`
          : '';
        sub.textContent = `${dStr} · ${srcTag} · ${g.result} · ${g.plyCount} HZ${g.brilliants > 0 ? ` · ${g.brilliants}!!` : ''}${accTag}`;
        meta.append(title, sub);

        const acts = document.createElement('div');
        acts.className = 'archive-actions';

        const bLoad = document.createElement('button');
        bLoad.type = 'button';
        bLoad.className = 'btn btn-secondary btn-xs';
        bLoad.textContent = 'Laden';
        bLoad.addEventListener('click', () => onLoadGame?.(g));

        const bRev = document.createElement('button');
        bRev.type = 'button';
        bRev.className = 'btn btn-accent btn-xs';
        bRev.textContent = 'Auswerten';
        bRev.addEventListener('click', () => onReviewGame?.(g));

        const bDel = document.createElement('button');
        bDel.type = 'button';
        bDel.className = 'btn btn-secondary btn-xs';
        bDel.textContent = '✕';
        bDel.title = 'Eintrag löschen';
        bDel.addEventListener('click', () => {
          deleteArchiveGame(g.id);
          drawList(input.value);
        });

        acts.append(bLoad, bRev, bDel);
        row.append(meta, acts);
        listWrap.appendChild(row);
      }
    };

    input.addEventListener('input', () => drawList(input.value));
    drawList(filterText);
    return;
  }

  // Tab: Statistiken & Arena-Tabelle
  const personal = loadPersonalStats();
  const arenaRows = Object.values(loadArenaStats()).sort((a, b) => (b.elo - a.elo) || (b.wins - a.wins));
  const archive = loadArchive();
  const arenaGamesTotal = Math.round(arenaRows.reduce((s, r) => s + (r.games || 0), 0) / 2);
  const arenaBrilliantsTotal = arenaRows.reduce((s, r) => s + (r.brilliants || 0), 0);
  const archiveBrilliantsTotal = archive.reduce((s, g) => s + (g.brilliants || 0), 0);
  const totalBrilliants = Math.max(personal.brilliants + arenaBrilliantsTotal, archiveBrilliantsTotal);

  const pCard = document.createElement('div');
  pCard.className = 'stats-personal-grid';
  const statItems = [
    ['Eigene Partien', String(personal.games), `${personal.wins}S / ${personal.draws}R / ${personal.losses}N`],
    ['Arena-Partien', String(arenaGamesTotal), `${arenaRows.length} Modelle`],
    ['Brillant-Züge (!!)', String(totalBrilliants), `Du: ${personal.brilliants} · Arena: ${arenaBrilliantsTotal}`],
    ['Trainer-Streak', String(state.trainerStreak || 0), `${(state.trainerSolvedIds || []).length} gelöst`]
  ];
  for (const [k, v, subTxt] of statItems) {
    const box = document.createElement('div');
    box.className = 'stat-box';
    const kl = document.createElement('span');
    kl.className = 'muted-meta';
    kl.textContent = k;
    const vl = document.createElement('strong');
    vl.className = 'mono';
    vl.textContent = v;
    const sl = document.createElement('span');
    sl.className = 'stat-sub muted-meta mono';
    sl.textContent = subTxt;
    box.append(kl, vl, sl);
    pCard.appendChild(box);
  }
  body.appendChild(pCard);

  const headRow = document.createElement('div');
  headRow.className = 'panel-head';
  const lbl = document.createElement('span');
  lbl.className = 'section-label';
  lbl.textContent = '🏆 Arena-Leaderboard (klicken für Gegner-Bilanz)';
  const btnReset = document.createElement('button');
  btnReset.type = 'button';
  btnReset.className = 'btn btn-secondary btn-xs';
  btnReset.textContent = 'Tabelle zurücksetzen';
  btnReset.addEventListener('click', () => {
    resetArenaStats();
    showToast('Arena-Leaderboard zurückgesetzt');
    renderArchiveModal({ onLoadGame, onReviewGame, onBackupImported });
  });
  headRow.append(lbl, btnReset);
  body.appendChild(headRow);

  if (arenaRows.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Noch keine Arena-Matches beendet.';
    body.appendChild(empty);
    return;
  }

  const table = document.createElement('table');
  table.className = 'leaderboard-table mono';
  table.innerHTML = '<thead><tr><th>#</th><th>Modell</th><th>Elo</th><th>S/R/N</th><th>Sieg%</th><th>Ø Gen%</th><th>!!</th><th>Pkt</th></tr></thead>';
  const tbody = document.createElement('tbody');
  arenaRows.forEach((r, idx) => {
    const tr = document.createElement('tr');
    tr.className = 'leaderboard-row-click';
    const pts = (r.wins + r.draws * 0.5).toFixed(1);
    const winPct = r.games > 0 ? `${Math.round((r.wins / r.games) * 100)}%` : '–';
    const avgAcc = r.accCount > 0 ? `${Math.round(r.accSum / r.accCount)}%` : '–';
    tr.innerHTML = `<td>${idx + 1}</td><td></td><td>${r.elo}</td><td>${r.wins}/${r.draws}/${r.losses}</td><td>${winPct}</td><td>${avgAcc}</td><td>${r.brilliants || 0}</td><td>${pts}</td>`;
    tr.children[1].textContent = r.label || r.id;

    const h2hEntries = Object.entries(r.h2h || {});
    if (h2hEntries.length > 0) {
      tr.title = 'Klicken für Head-to-Head-Bilanz';
      const detailTr = document.createElement('tr');
      detailTr.className = 'h2h-row';
      detailTr.hidden = true;
      const td = document.createElement('td');
      td.colSpan = 8;
      const grid = document.createElement('div');
      grid.className = 'h2h-grid';
      h2hEntries
        .sort((a, b) => (b[1].w - a[1].w) || ((b[1].w + b[1].d + b[1].l) - (a[1].w + a[1].d + a[1].l)))
        .forEach(([oppId, rec]) => {
          const pill = document.createElement('span');
          pill.className = 'h2h-pill';
          pill.textContent = `vs. ${rec.label || oppId}: ${rec.w}-${rec.d}-${rec.l}`;
          grid.appendChild(pill);
        });
      td.appendChild(grid);
      detailTr.appendChild(td);
      tr.addEventListener('click', () => {
        detailTr.hidden = !detailTr.hidden;
      });
      tbody.append(tr, detailTr);
    } else {
      tbody.appendChild(tr);
    }
  });
  table.appendChild(tbody);
  body.appendChild(table);
}
