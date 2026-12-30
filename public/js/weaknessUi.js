import {
  DEFAULT_WEAKNESS_PROFILE,
  WEAKNESS_DIMENSIONS,
  analyzeGamesForWeaknesses,
  extractWeaknessPuzzles,
  normalizeWeaknessProfile
} from '/weakness.js';
import { detectOpening } from '/openings.js';
import { loadArchive } from './archive.js';
import {
  SAVED_BRILLIANTS_KEY,
  WEAKNESS_PROFILE_KEY,
  clearAnalysisCache,
  el,
  saveJsonStorage,
  showToast,
  state
} from './state.js';

let cbs = {
  onPlayNemesis: () => {},
  onOpenTrainer: () => {}
};

export function getEffectiveWeaknessProfile() {
  return normalizeWeaknessProfile(state.weaknessProfile || DEFAULT_WEAKNESS_PROFILE);
}

function saveWeaknessProfile(profile) {
  const normalized = normalizeWeaknessProfile(profile);
  state.weaknessProfile = normalized;
  saveJsonStorage(WEAKNESS_PROFILE_KEY, normalized);
  clearAnalysisCache();
  return normalized;
}

export function renderWeaknessModal() {
  if (!el.weaknessModal) return;
  const prof = getEffectiveWeaknessProfile();

  if (el.weaknessUsername && !el.weaknessUsername.value && state.lastImportedUsername) {
    el.weaknessUsername.value = state.lastImportedUsername;
  }

  // KPI-Zusammenfassung
  if (el.weaknessSummary) {
    el.weaknessSummary.innerHTML = '';
    const cards = [
      {
        label: 'Partien gescannt',
        value: String(prof.gamesAnalyzed || 0),
        sub: prof.gamesAnalyzed > 0 ? `${prof.wins}S / ${prof.draws}R / ${prof.losses}N` : 'Noch kein Scan'
      },
      {
        label: 'Score-Quote',
        value: prof.gamesAnalyzed > 0 ? `${prof.winRatePct}%` : '–',
        sub: prof.source === 'default' ? 'Standard-Profil' : 'Aktiv für Nemesis'
      },
      {
        label: 'Größte Schwäche',
        value: `${prof.topWeakness?.score ?? 65}`,
        sub: prof.topWeakness?.label || 'Königssicherheit'
      },
      {
        label: 'Phasen-Fehler',
        value: `${prof.phaseErrors.opening}/${prof.phaseErrors.middlegame}/${prof.phaseErrors.endgame}`,
        sub: 'Eröffn. / Mittel / End'
      }
    ];
    for (const c of cards) {
      const card = document.createElement('div');
      card.className = 'weakness-kpi';
      const lbl = document.createElement('span');
      lbl.className = 'muted-meta';
      lbl.textContent = c.label;
      const val = document.createElement('strong');
      val.className = 'mono';
      val.textContent = c.value;
      const sub = document.createElement('span');
      sub.className = 'weakness-kpi-sub muted-meta';
      sub.textContent = c.sub;
      card.append(lbl, val, sub);
      el.weaknessSummary.appendChild(card);
    }
  }

  // 6 Dimensionen mit Balken & Slider
  if (el.weaknessBars) {
    el.weaknessBars.innerHTML = '';
    for (const dim of WEAKNESS_DIMENSIONS) {
      const score = prof.weights[dim.key] ?? 50;
      const row = document.createElement('div');
      row.className = 'weakness-bar-row';

      const head = document.createElement('div');
      head.className = 'weakness-bar-head';
      const name = document.createElement('span');
      name.textContent = `${dim.icon} ${dim.label}`;
      const val = document.createElement('strong');
      val.className = 'mono';
      val.textContent = `${score}/100`;
      head.append(name, val);

      const track = document.createElement('div');
      track.className = 'weakness-bar-track';
      const fill = document.createElement('div');
      fill.className = `weakness-bar-fill${score >= 70 ? ' is-high' : (score >= 50 ? ' is-mid' : '')}`;
      fill.style.width = `${score}%`;
      track.appendChild(fill);

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '0';
      slider.max = '100';
      slider.step = '5';
      slider.value = String(score);
      slider.className = 'weakness-slider';
      slider.title = `Nemesis-Gewichtung für ${dim.label} anpassen`;
      slider.addEventListener('input', () => {
        const nextVal = Number(slider.value) || 0;
        val.textContent = `${nextVal}/100`;
        fill.style.width = `${nextVal}%`;
        fill.className = `weakness-bar-fill${nextVal >= 70 ? ' is-high' : (nextVal >= 50 ? ' is-mid' : '')}`;
      });
      slider.addEventListener('change', () => {
        const cur = getEffectiveWeaknessProfile();
        cur.weights[dim.key] = Number(slider.value) || 0;
        cur.source = cur.source === 'default' ? 'manual' : cur.source;
        cur.updatedAt = new Date().toISOString();
        saveWeaknessProfile(cur);
        renderWeaknessModal();
      });

      row.append(head, track, slider);
      el.weaknessBars.appendChild(row);
    }
  }

  // Eröffnungs-Auswertung
  if (el.weaknessOpenings) {
    el.weaknessOpenings.innerHTML = '';
    const stats = Array.isArray(prof.openingStats) ? prof.openingStats : [];
    const weakCodes = new Set(prof.weakOpenings || []);
    if (stats.length === 0) {
      const p = document.createElement('p');
      p.className = 'muted-meta';
      p.textContent = 'Noch keine Eröffnungsstatistik vorhanden. Scanne deine Partien, damit Nemesis deine schwächsten ECO-Varianten ansteuert.';
      el.weaknessOpenings.appendChild(p);
    } else {
      const sorted = [...stats].sort((a, b) => a.scorePct - b.scorePct || b.losses - a.losses);
      for (const op of sorted.slice(0, 8)) {
        const item = document.createElement('div');
        const isWeak = op.eco && weakCodes.has(op.eco);
        item.className = `weakness-op-item${isWeak ? ' is-weak' : (op.scorePct >= 60 ? ' is-strong' : '')}`;
        const left = document.createElement('span');
        left.textContent = `${isWeak ? '🎯 ' : (op.scorePct >= 60 ? '★ ' : '')}${op.eco ? `${op.eco} ` : ''}${op.name}`;
        const right = document.createElement('span');
        right.className = 'mono muted-meta';
        right.textContent = `${op.scorePct}% (${op.games})`;
        item.append(left, right);
        el.weaknessOpenings.appendChild(item);
      }
    }
  }

  // Tipps
  if (el.weaknessTips) {
    el.weaknessTips.innerHTML = '';
    for (const tip of prof.tips || []) {
      const li = document.createElement('li');
      li.textContent = tip;
      el.weaknessTips.appendChild(li);
    }
  }

  if (el.btnScanOnlineWeakness) {
    const n = Array.isArray(state.lastImportedGames) ? state.lastImportedGames.length : 0;
    el.btnScanOnlineWeakness.textContent = n > 0
      ? `🌐 Online + Archiv (${n} gel.)`
      : '🌐 Online-Import scannen';
  }
}

export function scanWeaknesses({ includeOnline = false } = {}) {
  const archiveGames = loadArchive();
  const onlineGames = Array.isArray(state.lastImportedGames) ? state.lastImportedGames : [];
  const games = includeOnline
    ? [...onlineGames, ...archiveGames]
    : (onlineGames.length > 0 ? [...archiveGames, ...onlineGames] : archiveGames);

  const username = (el.weaknessUsername?.value || state.lastImportedUsername || '').trim();
  const result = analyzeGamesForWeaknesses(games, {
    username,
    detectOpeningFn: detectOpening
  });

  if (result.gamesAnalyzed === 0) {
    showToast('Keine passenden Spieler-Partien gefunden — spiele erst eine Partie oder lade Partien von Chess.com/Lichess.');
    renderWeaknessModal();
    return null;
  }

  const saved = saveWeaknessProfile(result);
  renderWeaknessModal();
  const ecoInfo = saved.weakOpenings.length > 0 ? ` · Schwache ECOs: ${saved.weakOpenings.slice(0, 3).join(', ')}` : '';
  showToast(`🎯 ${saved.gamesAnalyzed} Partien gescannt — Top-Schwäche: ${saved.topWeakness.label}${ecoInfo}`);
  return saved;
}

export function exportWeaknessPuzzlesToTrainer() {
  const username = (el.weaknessUsername?.value || state.lastImportedUsername || '').trim();
  const puzzles = extractWeaknessPuzzles(loadArchive(), { username, maxPuzzles: 10 });
  if (puzzles.length === 0) {
    showToast('Keine gespeicherten Fehler im Archiv gefunden. Bewerte eigene Partien per Auto-Live-Bewertung oder „Partie auswerten“!');
    return 0;
  }
  const existingFens = new Set((state.savedBrilliants || []).map((p) => p.fen));
  const added = [];
  for (const p of puzzles) {
    if (!existingFens.has(p.fen)) {
      existingFens.add(p.fen);
      added.push(p);
    }
  }
  if (added.length === 0) {
    showToast('Alle erkannten Schwachstellen-Puzzles sind bereits im Trainer.');
    return 0;
  }
  state.savedBrilliants = [...(state.savedBrilliants || []), ...added];
  saveJsonStorage(SAVED_BRILLIANTS_KEY, state.savedBrilliants);
  showToast(`+${added.length} Schwachstellen-Puzzle${added.length === 1 ? '' : 's'} im Trainer gespeichert!`);
  cbs.onOpenTrainer?.();
  return added.length;
}

export function openWeaknessModal() {
  if (!el.weaknessModal) return;
  renderWeaknessModal();
  el.weaknessModal.hidden = false;
}

export function closeWeaknessModal() {
  if (el.weaknessModal) el.weaknessModal.hidden = true;
}

export function initWeaknessUi(callbacks = {}) {
  cbs = { ...cbs, ...callbacks };
  el.btnOpenWeakness?.addEventListener('click', openWeaknessModal);
  el.btnCloseWeakness?.addEventListener('click', closeWeaknessModal);
  el.weaknessModal?.addEventListener('click', (e) => {
    if (e.target === el.weaknessModal) closeWeaknessModal();
  });
  el.btnScanArchiveWeakness?.addEventListener('click', () => scanWeaknesses({ includeOnline: false }));
  el.btnScanOnlineWeakness?.addEventListener('click', () => {
    if (!Array.isArray(state.lastImportedGames) || state.lastImportedGames.length === 0) {
      showToast('Lade zuerst Partien im Analyse-Labor unter „Chess.com / Lichess“.');
      return;
    }
    scanWeaknesses({ includeOnline: true });
  });
  el.btnResetWeakness?.addEventListener('click', () => {
    state.weaknessProfile = null;
    try { localStorage.removeItem(WEAKNESS_PROFILE_KEY); } catch { /* ignore */ }
    clearAnalysisCache();
    renderWeaknessModal();
    showToast('Schwachstellen-Profil auf Standard zurückgesetzt.');
  });
  el.btnPlayNemesis?.addEventListener('click', () => {
    closeWeaknessModal();
    cbs.onPlayNemesis?.();
  });
  el.btnExportWeaknessPuzzles?.addEventListener('click', () => {
    exportWeaknessPuzzlesToTrainer();
  });
  el.btnScanImportedWeakness?.addEventListener('click', () => {
    openWeaknessModal();
    scanWeaknesses({ includeOnline: true });
  });
}
