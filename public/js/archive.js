import { PLAY_MODE_META, el, loadJsonStorage, saveJsonStorage, showToast, state } from './state.js';

export const ARCHIVE_KEY = 'brilliant-chess-v6-archive';
export const ARENA_STATS_KEY = 'brilliant-chess-v6-arena-stats';
export const PERSONAL_STATS_KEY = 'brilliant-chess-v6-personal-stats';

const MAX_ARCHIVE = 100;

export function loadArchive() {
  const arr = loadJsonStorage(ARCHIVE_KEY, []);
  return Array.isArray(arr) ? arr : [];
}

export function saveGameToArchive(entry) {
  if (!entry || !entry.id) return;
  const list = loadArchive().filter((g) => g.id !== entry.id);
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
    brilliants: Number(entry.brilliants) || 0,
    accuracyW: Number.isFinite(entry.accuracyW) ? entry.accuracyW : null,
    accuracyB: Number.isFinite(entry.accuracyB) ? entry.accuracyB : null,
    baseFen: entry.baseFen,
    moves: Array.isArray(entry.moves) ? entry.moves : []
  });
  saveJsonStorage(ARCHIVE_KEY, list.slice(0, MAX_ARCHIVE));
}

export function deleteArchiveGame(id) {
  const next = loadArchive().filter((g) => g.id !== id);
  saveJsonStorage(ARCHIVE_KEY, next);
}

export function clearArchive() {
  saveJsonStorage(ARCHIVE_KEY, []);
}

export function loadArenaStats() {
  const obj = loadJsonStorage(ARENA_STATS_KEY, {});
  return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
}

function ensureStat(stats, key, label) {
  if (!stats[key]) {
    stats[key] = { id: key, label: label || PLAY_MODE_META[key]?.label || key, games: 0, wins: 0, draws: 0, losses: 0, elo: 1500 };
  }
  if (label) stats[key].label = label;
  return stats[key];
}

export function recordArenaGameResult({ whiteModel, blackModel, whiteLabel, blackLabel, result }) {
  if (!whiteModel || !blackModel) return;
  const stats = loadArenaStats();
  const w = ensureStat(stats, whiteModel, whiteLabel);
  const b = ensureStat(stats, blackModel, blackLabel);
  const scoreW = result === '1-0' ? 1 : result === '0-1' ? 0 : 0.5;
  const scoreB = 1 - scoreW;

  w.games += 1;
  b.games += 1;
  if (scoreW === 1) { w.wins += 1; b.losses += 1; }
  else if (scoreW === 0) { w.losses += 1; b.wins += 1; }
  else { w.draws += 1; b.draws += 1; }

  const K = 24;
  const expW = 1 / (1 + Math.pow(10, (b.elo - w.elo) / 400));
  const expB = 1 - expW;
  w.elo = Math.round(w.elo + K * (scoreW - expW));
  b.elo = Math.round(b.elo + K * (scoreB - expB));
  saveJsonStorage(ARENA_STATS_KEY, stats);
}

export function resetArenaStats() {
  saveJsonStorage(ARENA_STATS_KEY, {});
}

export function loadPersonalStats() {
  const obj = loadJsonStorage(PERSONAL_STATS_KEY, { games: 0, wins: 0, draws: 0, losses: 0, brilliants: 0, bestAccuracy: null, byModel: {} });
  if (!obj || typeof obj !== 'object') return { games: 0, wins: 0, draws: 0, losses: 0, brilliants: 0, bestAccuracy: null, byModel: {} };
  if (!obj.byModel || typeof obj.byModel !== 'object') obj.byModel = {};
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

export function renderArchiveModal({ onLoadGame, onReviewGame, filterText = '' } = {}) {
  const body = el.archiveModalBody;
  if (!body) return;
  const tab = state.archiveTab || 'games';

  el.archiveTabGames?.classList.toggle('active', tab === 'games');
  el.archiveTabStats?.classList.toggle('active', tab === 'stats');

  body.innerHTML = '';

  if (tab === 'games') {
    const controls = document.createElement('div');
    controls.className = 'archive-controls-row';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'text-input';
    input.placeholder = 'Filtern (Modell, Ergebnis, Datum)…';
    input.value = filterText;

    const btnClear = document.createElement('button');
    btnClear.type = 'button';
    btnClear.className = 'btn btn-secondary btn-xs';
    btnClear.textContent = 'Archiv leeren';
    btnClear.addEventListener('click', () => {
      clearArchive();
      showToast('Partien-Archiv geleert');
      renderArchiveModal({ onLoadGame, onReviewGame, filterText: '' });
    });

    controls.append(input, btnClear);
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
        sub.textContent = `${dStr} · ${srcTag} · ${g.result} · ${g.plyCount} HZ${g.brilliants > 0 ? ` · ${g.brilliants}!!` : ''}`;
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
  const pCard = document.createElement('div');
  pCard.className = 'stats-personal-grid';
  const statItems = [
    ['Partien', String(personal.games)],
    ['Siege / Remis / Nied.', `${personal.wins} / ${personal.draws} / ${personal.losses}`],
    ['Brillant-Züge (!!)', String(personal.brilliants)],
    ['Trainer-Streak', String(state.trainerStreak || 0)]
  ];
  for (const [k, v] of statItems) {
    const box = document.createElement('div');
    box.className = 'stat-box';
    const kl = document.createElement('span');
    kl.className = 'muted-meta';
    kl.textContent = k;
    const vl = document.createElement('strong');
    vl.className = 'mono';
    vl.textContent = v;
    box.append(kl, vl);
    pCard.appendChild(box);
  }
  body.appendChild(pCard);

  const headRow = document.createElement('div');
  headRow.className = 'panel-head';
  const lbl = document.createElement('span');
  lbl.className = 'section-label';
  lbl.textContent = '🏆 Arena-Leaderboard (Elo & Bilanz)';
  const btnReset = document.createElement('button');
  btnReset.type = 'button';
  btnReset.className = 'btn btn-secondary btn-xs';
  btnReset.textContent = 'Tabelle zurücksetzen';
  btnReset.addEventListener('click', () => {
    resetArenaStats();
    showToast('Arena-Leaderboard zurückgesetzt');
    renderArchiveModal({ onLoadGame, onReviewGame });
  });
  headRow.append(lbl, btnReset);
  body.appendChild(headRow);

  const rows = Object.values(loadArenaStats()).sort((a, b) => (b.elo - a.elo) || (b.wins - a.wins));
  if (rows.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Noch keine Arena-Matches beendet.';
    body.appendChild(empty);
    return;
  }

  const table = document.createElement('table');
  table.className = 'leaderboard-table mono';
  table.innerHTML = '<thead><tr><th>#</th><th>Modell</th><th>Elo</th><th>S</th><th>R</th><th>N</th><th>Pkt</th></tr></thead>';
  const tbody = document.createElement('tbody');
  rows.forEach((r, idx) => {
    const tr = document.createElement('tr');
    const pts = (r.wins + r.draws * 0.5).toFixed(1);
    tr.innerHTML = `<td>${idx + 1}</td><td></td><td>${r.elo}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td>${pts}</td>`;
    tr.children[1].textContent = r.label || r.id;
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  body.appendChild(table);
}
