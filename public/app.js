// 86 Board: starts the page and ties the parts together.

import { el } from './dom.js';
import { createGrid } from './grid.js';
import { initSearch } from './search.js';
import { createSync, cachedSnapshot, store } from './sync.js';
import { showLock, askInitials, getInitials } from './lock.js';
import { initDelivery } from './delivery.js';
import { initHistory } from './history.js';
import { initSettings } from './settings.js';

const STYLES_KEY = '86board.styles';

const board = { styles: [], sizes: [], status: {}, lastChecked: null, demo: true, staleAfterHours: 4 };
let grid = null;
let search = null;
let sync = null;
let delivery = null;
let settings = null;

const $ = (id) => document.getElementById(id);

// ---------- Top bar ----------

function formatWhen(iso) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? time : `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
}

// The "Last checked" bar turns amber once the board hasn't been checked for
// staleAfterHours (set in styles.json).
function showLastChecked() {
  const lc = board.lastChecked;
  const el = $('last-checked');
  const hours = lc ? (Date.now() - new Date(lc.at)) / 3_600_000 : Infinity;
  const stale = hours >= board.staleAfterHours;
  el.classList.toggle('stale', stale);
  if (!lc) {
    el.textContent = 'Last checked: not yet';
  } else {
    const ago = stale ? ` · over ${Math.floor(hours)} hour${Math.floor(hours) === 1 ? '' : 's'} ago` : '';
    el.textContent = `Last checked: ${formatWhen(lc.at)} by ${lc.by}${ago}`;
  }
}
setInterval(() => { if (grid) showLastChecked(); }, 60_000);

function showSync({ live, pending }) {
  const s = $('sync');
  const waiting = pending ? ` (${pending} waiting)` : '';
  if (live && !pending) { s.dataset.state = 'live'; s.textContent = 'Live'; }
  else if (live) { s.dataset.state = 'syncing'; s.textContent = `Syncing${waiting}`; }
  else { s.dataset.state = 'offline'; s.textContent = `Offline: changes will sync${waiting}`; }
  if (s.dataset.was !== String(live)) { s.dataset.was = String(live); settings?.refresh(); }
}

function showWho() {
  $('who').textContent = getInitials() || '?';
  $('who').setAttribute('aria-label', `Your initials: ${getInitials() || 'not set'}. Tap to change.`);
}

// Yellow banner while any size range is unconfirmed; it goes once every
// style is ticked "Size range confirmed from shelf label" in Settings.
// The grey note stays while the board started from made-up demo data.
function showWarning() {
  const todo = board.styles.filter((s) => s.unconfirmed !== false).length;
  $('placeholder-warning').hidden = !todo;
  $('placeholder-warning').textContent =
    `Size ranges not yet confirmed from shelf labels for ${todo} of ${board.styles.length} styles. Confirm each one in Settings.`;
  $('demo-note').hidden = !board.demo;
}

// ---------- Changes ----------

// ---------- Undo (this iPad's own changes only) ----------

const undoStack = []; // { code, size, from, to }
const UNDO_LIMIT = 50;
const LABELS = { in: 'in stock', out: 'X', last: '/' };

function showUndo() {
  const last = undoStack.at(-1);
  const btn = $('undo');
  btn.disabled = !last;
  btn.textContent = last ? `Undo ${last.code} ${last.size}` : 'Undo';
  btn.setAttribute('aria-label', last
    ? `Undo: put ${last.code} UK ${last.size} back to ${LABELS[last.from]}`
    : 'Undo: nothing to undo');
}

function undo() {
  const last = undoStack.pop();
  if (!last) return;
  // Only undo if nobody has changed that cell since (e.g. from another iPad).
  if (grid.getState(last.code, last.size) !== last.to) {
    toast(`Not undone: ${last.code} UK ${last.size} has been changed since.`);
  } else {
    onCellChange(last.code, last.size, last.from, 'undo');
    toast(`Undone: ${last.code} UK ${last.size} is back to ${LABELS[last.from]}.`);
  }
  showUndo();
}

// ---------- Toast ----------

let toastTimer = null;
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
}

// ---------- Changes ----------

// Runs straight away (no waiting) when initials are already set, so the
// change shows on screen at once.
async function onCellChange(code, size, state, source = 'tap') {
  const by = getInitials() || (await askInitials('Your initials', 'Save'));
  if (!by) return;
  const from = grid.getState(code, size);
  if (from === state || from === 'na') return;
  if (source !== 'undo') {
    undoStack.push({ code, size, from, to: state });
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
    showUndo();
  }
  applyCell({ code, size, state }); // show it straight away
  sync.setCell(code, size, state, by, source);
  showWho();
}

// ---------- "Only styles with an X" ----------

let onlyX = false;
const hasX = (style) => style.sizes.some((s) => grid.getState(style.code, s) === 'out');

function setOnlyX(on) {
  onlyX = on;
  $('only-x').setAttribute('aria-pressed', String(on));
  search.refresh();
}

function applyCell({ code, size, state }) {
  if (state === 'in') {
    if (board.status[code]) {
      delete board.status[code][size];
      if (!Object.keys(board.status[code]).length) delete board.status[code];
    }
  } else {
    (board.status[code] ||= {})[size] = state;
  }
  grid.paintCell(code, size);
  search?.refresh();
  delivery?.refresh();
  settings?.refresh();
}

// Style list (from styles.json, or a live update after a Settings change).
let stylesJson = '';
function setStyles(data) {
  board.sizes = data.sizes;
  board.styles = data.styles;
  if (Number(data.staleAfterHours) > 0) board.staleAfterHours = Number(data.staleAfterHours);
  store.set(STYLES_KEY, data);
  const changed = JSON.stringify(data) !== stylesJson;
  stylesJson = JSON.stringify(data);
  return changed;
}

function applyView(view) {
  board.status = view.status;
  board.lastChecked = view.lastChecked;
  board.demo = view.demo;
  // A Settings change on any iPad: redraw the grid with the new style list.
  if (view.styles && setStyles(view.styles)) grid.render();
  else grid.paintAll();
  search?.refresh();
  delivery?.refresh();
  settings?.refresh();
  showLastChecked();
  showWarning();
}

// ---------- Start ----------

async function loadStyles() {
  try {
    const res = await fetch('styles.json', { cache: 'no-store' });
    if (res.status === 401) return { locked: true };
    if (!res.ok) throw new Error(`styles.json: ${res.status}`);
    const data = await res.json();
    store.set(STYLES_KEY, data);
    return { data };
  } catch (err) {
    const cached = store.get(STYLES_KEY, null);
    if (cached) return { data: cached };
    throw err;
  }
}

let lockOpen = false;
async function onLocked() {
  if (lockOpen) return;
  lockOpen = true;
  await showLock('Locked: the 12 hours are up, or the PIN has changed. Enter the PIN to carry on.');
  lockOpen = false;
  showWho();
  sync.reconnect();
}

async function start() {
  // 1. Is this iPad unlocked?
  let unlocked = false;
  let offline = false;
  try {
    const res = await fetch('/api/session', { cache: 'no-store' });
    unlocked = (await res.json()).unlocked;
  } catch {
    // Server unreachable: carry on from this iPad's copy if it was unlocked recently.
    offline = true;
    unlocked = store.get('86board.sessionUntil', 0) > Date.now() && !!cachedSnapshot();
  }
  if (!unlocked) {
    if (offline) {
      $('board-wrap').replaceChildren(el('p', { class: 'error' },
        "Can't reach the 86 Board. Check the Wi-Fi, then reload the page."));
      return;
    }
    await showLock();
  }
  showWho();

  // 2. Style list.
  let styles;
  try {
    styles = await loadStyles();
    if (styles.locked) { await showLock(); styles = await loadStyles(); }
  } catch (err) {
    $('board-wrap').replaceChildren(el('p', { class: 'error' }, `Couldn't load the style list. ${err.message}`));
    return;
  }
  setStyles(styles.data);

  // 3. Draw the board from this iPad's copy, then go live.
  sync = createSync({
    onSnapshot: applyView,
    onCell: applyCell,
    onChecked: (lc) => { board.lastChecked = lc; showLastChecked(); },
    onStatus: showSync,
    onLocked,
  });
  const view = sync.initialView();
  board.status = view.status;
  board.lastChecked = view.lastChecked;
  board.demo = view.demo;

  grid = createGrid(board, onCellChange);
  grid.render();
  search = initSearch({
    board,
    getState: grid.getState,
    markGroupStarts: grid.markGroupStarts,
    getRowFilter: () => (onlyX ? hasX : null),
  });
  delivery = initDelivery({
    board,
    getState: grid.getState,
    change: (code, size, state) => onCellChange(code, size, state, 'delivery'),
  });
  showLastChecked();
  showWarning();
  sync.start();

  // 4. Top bar buttons.
  $('mark-checked').addEventListener('click', async () => {
    const by = await askInitials('Mark the board as checked', 'Mark as checked');
    if (!by) return;
    const c = sync.markChecked(by);
    board.lastChecked = { at: c.at, by };
    showLastChecked();
    showWho();
  });
  $('undo').addEventListener('click', undo);
  $('only-x').addEventListener('click', () => setOnlyX(!onlyX));
  $('delivery').addEventListener('click', () => delivery.open());
  const history = initHistory();
  $('history').addEventListener('click', () => history.open());
  settings = initSettings({
    board,
    getState: grid.getState,
    isLive: () => sync.isLive(),
    getBy: async () => getInitials() || (await askInitials('Your initials', 'Save')),
    onSaved: (snapshot) => applyView(sync.adopt(snapshot)),
    onLocked,
    toast,
  });
  $('settings').addEventListener('click', () => settings.open());
  showUndo();

  $('who').addEventListener('click', async () => {
    await askInitials('Your initials', 'Save');
    showWho();
  });
}

// Lets the page open with no Wi-Fi (needs HTTPS, or localhost while testing).
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('Offline support unavailable:', err.message));
}

start();
