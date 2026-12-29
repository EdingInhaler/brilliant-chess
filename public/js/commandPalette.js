// Command Palette (Strg+K / Cmd+K) für blitzschnellen Zugriff auf Modelle, Modi & Aktionen
import { el } from './state.js';

let getActionsFn = () => [];
let filteredItems = [];
let activeIdx = 0;

function matchQuery(item, q) {
  if (!q) return true;
  const hay = `${item.group || ''} ${item.label || ''} ${item.sub || ''} ${item.keywords || ''}`.toLowerCase();
  const tokens = q.split(/\s+/).filter(Boolean);
  return tokens.every((tok) => hay.includes(tok));
}

function renderList() {
  if (!el.cmdList) return;
  el.cmdList.innerHTML = '';
  if (filteredItems.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Kein passender Befehl gefunden.';
    el.cmdList.appendChild(empty);
    return;
  }
  const frag = document.createDocumentFragment();
  filteredItems.forEach((item, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cmd-item${idx === activeIdx ? ' active' : ''}`;
    btn.dataset.idx = String(idx);
    if (item.accent) btn.style.setProperty('--mode-accent', item.accent);

    const left = document.createElement('span');
    left.className = 'cmd-item-left';
    const dot = document.createElement('span');
    dot.className = 'tourn-dot';
    dot.style.setProperty('--mode-accent', item.accent || '#1baca6');
    const txt = document.createElement('span');
    txt.className = 'cmd-item-txt';
    const title = document.createElement('strong');
    title.textContent = item.label || item.id;
    txt.appendChild(title);
    if (item.sub) {
      const sub = document.createElement('span');
      sub.className = 'cmd-item-sub muted-meta';
      sub.textContent = item.sub;
      txt.appendChild(sub);
    }
    left.append(dot, txt);

    const right = document.createElement('span');
    right.className = 'cmd-item-right';
    if (item.group) {
      const grp = document.createElement('span');
      grp.className = 'cmd-group-tag';
      grp.textContent = item.group;
      right.appendChild(grp);
    }
    if (item.shortcut) {
      const kbd = document.createElement('kbd');
      kbd.className = 'cmd-kbd';
      kbd.textContent = item.shortcut;
      right.appendChild(kbd);
    }

    btn.append(left, right);
    btn.addEventListener('mouseenter', () => {
      activeIdx = idx;
      el.cmdList.querySelectorAll('.cmd-item').forEach((n, i) => {
        n.classList.toggle('active', i === activeIdx);
      });
    });
    btn.addEventListener('click', () => runItem(idx));
    frag.appendChild(btn);
  });
  el.cmdList.appendChild(frag);
}

function refreshFilter() {
  const q = (el.cmdInput?.value || '').trim().toLowerCase();
  const all = getActionsFn() || [];
  filteredItems = all.filter((item) => matchQuery(item, q)).slice(0, 60);
  activeIdx = 0;
  renderList();
}

function runItem(idx) {
  const item = filteredItems[idx];
  if (!item) return;
  closeCommandPalette();
  try { item.run?.(); } catch { /* ignore */ }
}

export function isCommandPaletteOpen() {
  return Boolean(el.commandModal && !el.commandModal.hidden);
}

export function openCommandPalette() {
  if (!el.commandModal) return;
  el.commandModal.hidden = false;
  if (el.cmdInput) {
    el.cmdInput.value = '';
    setTimeout(() => el.cmdInput?.focus(), 10);
  }
  refreshFilter();
}

export function closeCommandPalette() {
  if (el.commandModal) el.commandModal.hidden = true;
}

export function initCommandPalette({ getActions } = {}) {
  if (typeof getActions === 'function') getActionsFn = getActions;
  if (!el.commandModal) return;

  el.btnCloseCommand?.addEventListener('click', closeCommandPalette);
  el.commandModal.addEventListener('click', (e) => {
    if (e.target === el.commandModal) closeCommandPalette();
  });
  el.cmdInput?.addEventListener('input', refreshFilter);
  el.cmdInput?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredItems.length > 0) {
        activeIdx = (activeIdx + 1) % filteredItems.length;
        renderList();
        el.cmdList?.querySelector(`.cmd-item[data-idx="${activeIdx}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredItems.length > 0) {
        activeIdx = (activeIdx - 1 + filteredItems.length) % filteredItems.length;
        renderList();
        el.cmdList?.querySelector(`.cmd-item[data-idx="${activeIdx}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(activeIdx);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeCommandPalette();
    }
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (isCommandPaletteOpen()) closeCommandPalette();
      else openCommandPalette();
    }
  });
}
