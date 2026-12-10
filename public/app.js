// 86 Board: starts the page and ties the parts together.

import { el } from './dom.js';
import { createGrid } from './grid.js';
import { initSearch } from './search.js';
import { createSync, cachedSnapshot, store } from './sync.js';
import { showLock, askInitials, getInitials } from './lock.js';

const STYLES_KEY = '86board.styles';

const board = { styles: [], sizes: [], status: {}, lastChecked: null, demo: true };
let grid = null;
let search = null;
let sync = null;

const $ = (id) => document.getElementById(id);

// ---------- Top bar ----------

function formatWhen(iso) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? time : `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
}

function showLastChecked() {
  const lc = board.lastChecked;
  $('last-checked').textContent = lc ? `Last checked: ${formatWhen(lc.at)} by ${lc.by}` : 'Last checked: not yet';
}

function showSync({ live, pending }) {
  const s = $('sync');
  const waiting = pending ? ` (${pending} waiting)` : '';
  if (live && !pending) { s.dataset.state = 'live'; s.textContent = 'Live'; }
  else if (live) { s.dataset.state = 'syncing'; s.textContent = `Syncing${waiting}`; }
  else { s.dataset.state = 'offline'; s.textContent = `Offline: changes will sync${waiting}`; }
}

function showWho() {
  $('who').textContent = getInitials() || '?';
  $('who').setAttribute('aria-label', `Your initials: ${getInitials() || 'not set'}. Tap to change.`);
}

function showWarning() {
  const unconfirmed = board.styles.some((s) => s.unconfirmed);
  const parts = [];
  if (board.demo) parts.push('made-up stock data');
  if (unconfirmed) parts.push('size ranges are placeholders (not yet confirmed from shelf labels)');
  $('placeholder-warning').hidden = !parts.length;
  $('placeholder-warning').textContent = `Test version: ${parts.join(', and ')}.`;
}

// ---------- Changes ----------

async function initialsOrAsk() {
  return getInitials() || (await askInitials('Your initials', 'Save'));
}

async function onCellChange(code, size, state) {
  const by = await initialsOrAsk();
  if (!by) return;
  applyCell({ code, size, state }); // show it straight away
  sync.setCell(code, size, state, by);
  showWho();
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
}

function applyView(view) {
  board.status = view.status;
  board.lastChecked = view.lastChecked;
  board.demo = view.demo;
  grid.paintAll();
  search?.refresh();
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
  board.sizes = styles.data.sizes;
  board.styles = styles.data.styles;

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
  search = initSearch({ board, getState: grid.getState, markGroupStarts: grid.markGroupStarts });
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
  $('who').addEventListener('click', async () => {
    await askInitials('Your initials', 'Save');
    showWho();
  });
}

start();
