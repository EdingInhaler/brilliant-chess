import { IMPORT_STORAGE_KEY, el, loadJsonStorage, saveJsonStorage, showToast, state } from './state.js';

let cbs = {
  onLoadGame: () => {},
  onCloseEditor: () => {}
};

function formatShortDate(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  try {
    return new Date(ms).toLocaleDateString('de-AT', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit'
    });
  } catch {
    return '';
  }
}

function outcomeInfo(outcome, score) {
  if (outcome === 'win') return { label: 'Sieg', cls: 'is-win' };
  if (outcome === 'loss') return { label: 'Niederlage', cls: 'is-loss' };
  if (outcome === 'draw') return { label: 'Remis', cls: 'is-draw' };
  return { label: score || '*', cls: 'is-draw' };
}

function saveImportPrefs() {
  saveJsonStorage(IMPORT_STORAGE_KEY, {
    platform: el.importPlatform?.value || 'chesscom',
    username: (el.importUsername?.value || '').trim()
  });
}

function restoreImportPrefs() {
  const prefs = loadJsonStorage(IMPORT_STORAGE_KEY, null);
  if (!prefs) return;
  if (el.importPlatform && ['chesscom', 'lichess'].includes(prefs.platform)) {
    el.importPlatform.value = prefs.platform;
  }
  if (el.importUsername && typeof prefs.username === 'string') {
    el.importUsername.value = prefs.username;
  }
}

function setStatus(text, isError = false) {
  if (!el.importStatus) return;
  el.importStatus.textContent = text;
  el.importStatus.classList.toggle('is-err', isError);
}

function renderGamesList(games) {
  if (!el.importedGamesList) return;
  el.importedGamesList.innerHTML = '';

  if (!Array.isArray(games) || games.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Keine Standard-Schachpartien gefunden.';
    el.importedGamesList.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const game of games) {
    const row = document.createElement('div');
    row.className = 'import-game-row';

    const main = document.createElement('div');
    main.className = 'import-game-main';

    const topLine = document.createElement('div');
    topLine.className = 'import-game-top';

    const info = outcomeInfo(game.userOutcome, game.score);
    const pill = document.createElement('span');
    pill.className = `outcome-pill ${info.cls}`;
    pill.textContent = info.label;

    const pairing = document.createElement('span');
    pairing.className = 'import-pairing';
    const wRate = game.white?.rating ? ` (${game.white.rating})` : '';
    const bRate = game.black?.rating ? ` (${game.black.rating})` : '';
    pairing.textContent = `${game.white?.username || 'Weiß'}${wRate} vs. ${game.black?.username || 'Schwarz'}${bRate}`;

    topLine.append(pill, pairing);

    const meta = document.createElement('div');
    meta.className = 'import-game-meta muted-meta';
    const metaParts = [];
    if (game.timeControl) metaParts.push(game.timeControl);
    if (game.timeClass) metaParts.push(game.timeClass);
    const dateStr = formatShortDate(game.endTime);
    if (dateStr) metaParts.push(dateStr);
    if (game.opening) metaParts.push(game.opening);
    meta.textContent = metaParts.join(' · ');

    main.append(topLine, meta);

    const actions = document.createElement('div');
    actions.className = 'import-game-actions';

    const btnLoad = document.createElement('button');
    btnLoad.type = 'button';
    btnLoad.className = 'btn btn-secondary btn-xs';
    btnLoad.textContent = 'Laden';
    btnLoad.addEventListener('click', () => {
      cbs.onLoadGame(game, { autoReview: false });
    });

    const btnReview = document.createElement('button');
    btnReview.type = 'button';
    btnReview.className = 'btn btn-accent btn-xs';
    btnReview.textContent = 'Auswerten';
    btnReview.addEventListener('click', () => {
      cbs.onLoadGame(game, { autoReview: true });
    });

    actions.append(btnLoad, btnReview);
    row.append(main, actions);
    frag.appendChild(row);
  }
  el.importedGamesList.appendChild(frag);
}

async function fetchGames() {
  const platform = el.importPlatform?.value || 'chesscom';
  const username = (el.importUsername?.value || '').trim();
  if (!username) {
    setStatus('Bitte zuerst einen Benutzernamen eingeben.', true);
    el.importUsername?.focus();
    return;
  }

  saveImportPrefs();
  if (el.btnFetchGames) el.btnFetchGames.disabled = true;
  setStatus(`Lade Partien von ${platform === 'lichess' ? 'Lichess' : 'Chess.com'}…`);
  if (el.importedGamesList) el.importedGamesList.innerHTML = '';

  try {
    const qs = new URLSearchParams({ platform, username, limit: '12' });
    const res = await fetch(`/api/import/games?${qs.toString()}`);
    const raw = await res.text();
    let data = {};
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      data = {};
    }
    if (!res.ok) {
      const msg = data.error || `HTTP ${res.status}: Partien konnten nicht geladen werden.`;
      setStatus(msg, true);
      showToast(msg);
      return;
    }
    const gamesList = Array.isArray(data.games) ? data.games : [];
    const count = gamesList.length;
    state.lastImportedGames = gamesList;
    state.lastImportedUsername = data.username || username;
    if (el.btnScanImportedWeakness) el.btnScanImportedWeakness.hidden = count === 0;
    setStatus(`${count} ${count === 1 ? 'Partie' : 'Partien'} für „${data.username}“ geladen.`);
    renderGamesList(gamesList);
  } catch (err) {
    setStatus(`Netzwerkfehler: ${err.message}`, true);
  } finally {
    if (el.btnFetchGames) el.btnFetchGames.disabled = false;
  }
}

export function closeOnlineImport() {
  if (el.onlineImportPanel) el.onlineImportPanel.hidden = true;
  if (el.btnOnlineImport) el.btnOnlineImport.classList.remove('active');
}

export function initOnlineImport(callbacks = {}) {
  cbs = { ...cbs, ...callbacks };
  restoreImportPrefs();

  if (!el.btnOnlineImport || !el.onlineImportPanel) return;

  el.btnOnlineImport.addEventListener('click', () => {
    const willOpen = el.onlineImportPanel.hidden;
    if (willOpen && state.editorActive) {
      cbs.onCloseEditor();
    }
    el.onlineImportPanel.hidden = !willOpen;
    el.btnOnlineImport.classList.toggle('active', willOpen);
    if (willOpen) el.importUsername?.focus();
  });

  el.importPlatform?.addEventListener('change', saveImportPrefs);
  el.btnFetchGames?.addEventListener('click', () => fetchGames());
  el.importUsername?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      fetchGames();
    }
  });
}
