// 86 Board: grid (step 2).
// Board state is held in this page only for now. Step 4 moves it to the
// shared server store so every iPad sees the same board.

const LONG_PRESS_MS = 500;
const MOVE_TOLERANCE_PX = 10;

// MADE-UP demo data for testing only. Not real stock.
const DEMO_STATUS = {
  '992TB': { '9': 'out', '10': 'last' },
  '990OV4': { '6.5': 'out' },
  'W990GL6': { '5': 'out', '5.5': 'out' },
  '1500PNV': { '11': 'last' },
  '993GL': { '8': 'out' },
};

const LABELS = { in: 'in stock', out: 'out of stock', last: 'last pair' };

const board = {
  styles: [],
  sizes: [],
  status: structuredClone(DEMO_STATUS), // { code: { size: 'out' | 'last' } }
};

function getState(code, size) {
  return board.status[code]?.[size] || 'in';
}

function setState(code, size, state) {
  if (state === 'in') {
    if (board.status[code]) {
      delete board.status[code][size];
      if (!Object.keys(board.status[code]).length) delete board.status[code];
    }
  } else {
    (board.status[code] ||= {})[size] = state;
  }
  paintCell(code, size);
}

// ---------- Rendering ----------

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

function cellSelector(code, size) {
  return `.cell[data-code="${CSS.escape(code)}"][data-size="${CSS.escape(size)}"]`;
}

function paintCell(code, size, button = document.querySelector(cellSelector(code, size))) {
  if (!button) return;
  const state = getState(code, size);
  button.dataset.state = state;
  button.setAttribute('aria-label', `${code} UK ${size}: ${LABELS[state]}`);
}

function renderBoard() {
  const headRow = el('tr', {},
    el('th', { class: 'corner', scope: 'col' }, 'Style'),
    ...board.sizes.map((s) => el('th', { scope: 'col' }, el('small', {}, 'UK'), s)),
  );

  const body = el('tbody');
  let prevGroup = null;
  for (const style of board.styles) {
    const made = new Set(style.sizes);
    const row = el('tr', { class: style.group !== prevGroup ? 'group-start' : '' },
      el('th', { scope: 'row' },
        el('span', { class: 'code' }, style.code),
        el('span', { class: 'group' }, style.group),
      ),
    );
    for (const size of board.sizes) {
      if (!made.has(size)) {
        // Rule 1: a size the style isn't made in is hatched, never blank, and can't be tapped.
        row.append(el('td', { class: 'na', title: 'Not made in this size' },
          el('span', { class: 'visually-hidden' }, 'not made')));
        continue;
      }
      const button = el('button', { type: 'button', class: 'cell', dataset: { code: style.code, size } });
      paintCell(style.code, size, button);
      row.append(el('td', {}, button));
    }
    body.append(row);
    prevGroup = style.group;
  }

  const table = el('table', { class: 'board', 'aria-label': '86 Board stock grid' },
    el('thead', {}, headRow),
    body,
  );
  const wrap = document.getElementById('board-wrap');
  wrap.replaceChildren(table);
  wireCells(table);
}

// ---------- Tap / long-press ----------
// Tap: toggle in stock <-> X (a "/" cell goes back to in stock).
// Long-press: set "/" (last pair).

function wireCells(table) {
  let press = null; // { button, x, y, timer, fired }

  const cancel = () => {
    if (!press) return;
    clearTimeout(press.timer);
    press.button.classList.remove('pressing');
    if (!press.fired) press = null;
  };

  table.addEventListener('pointerdown', (e) => {
    const button = e.target.closest('.cell');
    if (!button || e.button > 0) return;
    press = { button, x: e.clientX, y: e.clientY, fired: false };
    button.classList.add('pressing');
    press.timer = setTimeout(() => {
      press.fired = true;
      button.classList.remove('pressing');
      setState(button.dataset.code, button.dataset.size, 'last');
    }, LONG_PRESS_MS);
  });

  table.addEventListener('pointermove', (e) => {
    if (press && !press.fired &&
        Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_TOLERANCE_PX) cancel();
  });
  table.addEventListener('pointerup', cancel);
  table.addEventListener('pointercancel', () => { cancel(); press = null; }); // scrolling started

  table.addEventListener('click', (e) => {
    const button = e.target.closest('.cell');
    if (!button) return;
    if (press?.fired && press.button === button) { press = null; return; } // the long-press already acted
    press = null;
    const { code, size } = button.dataset;
    setState(code, size, getState(code, size) === 'in' ? 'out' : 'in');
  });

  // No browser menu on long-press / right-click; right-click acts as long-press on a computer.
  table.addEventListener('contextmenu', (e) => {
    const button = e.target.closest('.cell');
    if (!button) return;
    e.preventDefault();
    if (e.pointerType === 'mouse' || e.button === 2) setState(button.dataset.code, button.dataset.size, 'last');
  });

  // Keyboard: Enter/Space toggle (native button click); "/" sets last pair.
  table.addEventListener('keydown', (e) => {
    const button = e.target.closest('.cell');
    if (button && e.key === '/') {
      e.preventDefault();
      setState(button.dataset.code, button.dataset.size, 'last');
    }
  });
}

// ---------- Start ----------

async function start() {
  try {
    const res = await fetch('styles.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`styles.json: ${res.status}`);
    const data = await res.json();
    board.sizes = data.sizes;
    board.styles = data.styles;
    // Made-up data is always in use at this stage; also flag unconfirmed size ranges.
    document.getElementById('placeholder-warning').hidden = false;
    renderBoard();
  } catch (err) {
    document.getElementById('board-wrap').replaceChildren(
      el('p', { class: 'error' }, `Couldn't load the style list. ${err.message}`));
  }
}

start();
