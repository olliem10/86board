// 86 Board: search (step 3).
// Shoe box: part of a style code, any case ("992", "992tb"). It also understands
// "992TB 9" or "992TB UK 9" typed in one go. Size box: a UK size ("9", "9.5", "9½").

import { el } from './dom.js';

const MAX_SIZE_STEP = 1; // nearest-size suggestions look at most 1 UK size up or down
const SIZE_TOKEN = /^(uk)?\d{1,2}([.,]5|½)?$/i;

/**
 * getRowFilter(): returns a function (style) => boolean while a grid filter
 * such as "Only styles with an X" is on, otherwise null.
 */
export function initSearch({ board, getState, markGroupStarts, getRowFilter }) {
  const shoeInput = document.getElementById('q-shoe');
  const sizeInput = document.getElementById('q-size');
  const clearBtn = document.getElementById('q-clear');
  const form = document.getElementById('search');
  const answer = document.getElementById('answer');
  const wrap = document.getElementById('board-wrap');

  const emptyNote = el('p', { class: 'empty-note', role: 'status' });
  let lastKey = '';

  // ---------- Parsing ----------

  // "9" / "UK 9" / "9,5" / "9½" / "09.0" -> "9" or "9.5"; null if not a half-size number.
  function normSize(raw) {
    const t = raw.toLowerCase().replace(/uk|\s/g, '').replace('½', '.5').replace(',', '.');
    if (!/^\d{1,2}(\.\d+)?$/.test(t)) return null;
    const n = Number(t);
    return Number.isInteger(n * 2) ? String(n) : null;
  }

  function parse() {
    const tokens = shoeInput.value.trim().split(/\s+/).filter(Boolean);
    let sizeText = sizeInput.value.trim();
    // One-box form: "992TB 9" or "992TB UK 9"
    if (!sizeText && tokens.length >= 2 && SIZE_TOKEN.test(tokens.at(-1))) {
      sizeText = tokens.pop();
      if (tokens.at(-1)?.toLowerCase() === 'uk') tokens.pop();
    }
    return {
      shoe: tokens.join('').toLowerCase(),
      sizeText,
      size: sizeText ? normSize(sizeText) : null,
    };
  }

  const matches = (style, shoe) =>
    !shoe ||
    style.code.toLowerCase().includes(shoe) ||
    style.group.toLowerCase().replace(/\s/g, '').includes(shoe);

  // ---------- Suggestions (rule 4: from the board's own data only) ----------

  const inStock = (code, size) => ['in', 'last'].includes(getState(code, size));

  function nearestSizes(style, size) {
    const target = Number(size);
    const made = style.sizes.map(Number);
    const pick = (dir) => made
      .filter((n) => (dir < 0 ? n < target : n > target) && Math.abs(n - target) <= MAX_SIZE_STEP)
      .sort((a, b) => Math.abs(a - target) - Math.abs(b - target))
      .map(String)
      .find((s) => inStock(style.code, s));
    return [pick(-1), pick(1)].filter(Boolean);
  }

  function otherColours(style, size) {
    return board.styles.filter((s) =>
      s.code !== style.code && s.group === style.group && inStock(s.code, size));
  }

  // ---------- Answer card ----------

  const sizeLabel = (code, size) => el('span', {}, `UK ${size}${getState(code, size) === 'last' ? ' (last pair)' : ''}`);

  function oneStyleCard(style, size) {
    const state = getState(style.code, size);
    const head = (cls, mark, text) => el('p', { class: `answer-head ${cls}` },
      el('span', { class: 'answer-mark', 'aria-hidden': 'true' }, mark),
      el('span', {}, `${style.code} · UK ${size} · `, el('strong', {}, text)));

    if (state === 'na') return [head('is-na', '', 'Not made in this size')];
    if (state === 'in') return [head('is-in', '✓', 'IN STOCK')];
    if (state === 'last') return [head('is-in', '/', 'IN STOCK: LAST PAIR')];

    // Out: suggest what's in.
    const near = nearestSizes(style, size);
    const colours = otherColours(style, size);
    const lines = [];
    if (near.length) {
      lines.push(el('li', {}, el('strong', {}, `${style.code} in `),
        ...near.flatMap((s, i) => [i ? ' or ' : '', sizeLabel(style.code, s)])));
    }
    if (colours.length) {
      lines.push(el('li', {}, el('strong', {}, `Same model, other colour, UK ${size}: `),
        ...colours.flatMap((s, i) => [i ? ', ' : '',
          el('button', { type: 'button', class: 'linkish', dataset: { code: s.code } },
            s.code + (getState(s.code, size) === 'last' ? ' (last pair)' : ''))])));
    }
    if (!lines.length) lines.push(el('li', {}, 'No nearby size or other colour in stock on the board.'));
    lines.push(el('li', { class: 'finder' }, 'Or order it with Finder+'));

    return [head('is-out', 'X', 'OUT'), el('ul', { class: 'suggestions' }, ...lines)];
  }

  function manyStylesCard(styles, size, shoe) {
    const by = { out: [], last: [], in: [], na: [] };
    for (const s of styles) by[getState(s.code, size)].push(s.code);
    const chips = (codes, cls) => codes.map((c) =>
      el('button', { type: 'button', class: `chip ${cls}`, dataset: { code: c } }, c));
    const row = (label, codes, cls) => codes.length
      ? el('div', { class: 'summary-row' }, el('span', { class: 'summary-label' }, `${label} (${codes.length})`), ...chips(codes, cls))
      : null;
    return [
      el('p', { class: 'answer-head' }, el('span', {},
        `UK ${size} · ${shoe ? `styles matching “${shoeInput.value.trim()}”` : 'all styles'}`)),
      row('Out', by.out, 'is-out'),
      row('Last pair', by.last, 'is-last'),
      row('In stock', by.in, 'is-in'),
      row('Not made', by.na, 'is-na'),
      el('p', { class: 'summary-tip' }, 'Tap a style for its answer.'),
    ];
  }

  // ---------- Apply ----------

  function apply() {
    const { shoe, sizeText, size } = parse();
    const sizeOnBoard = size && board.sizes.includes(size);
    // The answer card always answers for the searched styles; the
    // "Only styles with an X" filter only narrows the rows on the grid.
    const shown = board.styles.filter((s) => matches(s, shoe));
    const rowFilter = getRowFilter?.();
    const rowCodes = new Set(shown.filter((s) => !rowFilter || rowFilter(s)).map((s) => s.code));

    for (const row of document.querySelectorAll('.board tbody tr')) {
      row.hidden = !rowCodes.has(row.dataset.code);
    }
    markGroupStarts();

    emptyNote.textContent = rowFilter && !rowCodes.size
      ? (shoe ? 'None of these styles has an X.' : 'No styles have an X right now.')
      : '';
    emptyNote.hidden = !emptyNote.textContent;
    if (emptyNote.parentElement !== wrap) wrap.append(emptyNote);

    document.querySelectorAll('.board .col-hit').forEach((c) => c.classList.remove('col-hit'));
    if (sizeOnBoard) {
      document.querySelectorAll(`.board [data-size="${CSS.escape(size)}"]`)
        .forEach((c) => c.classList.contains('cell') ? c.parentElement.classList.add('col-hit') : c.classList.add('col-hit'));
    }

    clearBtn.hidden = !shoeInput.value && !sizeInput.value;

    let content = null;
    if (shoe && !shown.length) {
      content = [el('p', { class: 'answer-head is-na' }, el('span', {}, `No style matches “${shoeInput.value.trim()}”`))];
    } else if (sizeText && !sizeOnBoard) {
      content = [el('p', { class: 'answer-head is-na' }, el('span', {}, `“${sizeText}” isn't a UK size on the board`))];
    } else if (sizeOnBoard && shown.length === 1) {
      content = oneStyleCard(shown[0], size);
    } else if (sizeOnBoard) {
      content = manyStylesCard(shown, size, shoe);
    }
    answer.hidden = !content;
    answer.replaceChildren(...(content || []).filter(Boolean));

    // When the search changes, bring the matching rows and size column into view.
    const key = `${shoe}|${size}`;
    if (key !== lastKey) {
      lastKey = key;
      const th = sizeOnBoard && document.querySelector(`.board thead th[data-size="${CSS.escape(size)}"]`);
      const codeCol = document.querySelector('.board thead th.corner')?.offsetWidth || 0;
      wrap.scrollTo({
        top: 0,
        left: th ? Math.max(0, th.offsetLeft - codeCol - (wrap.clientWidth - codeCol - th.offsetWidth) / 2) : wrap.scrollLeft,
      });
    }
  }

  function clear() {
    shoeInput.value = '';
    sizeInput.value = '';
    apply();
    shoeInput.focus();
  }

  shoeInput.addEventListener('input', apply);
  sizeInput.addEventListener('input', apply);
  clearBtn.addEventListener('click', clear);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    document.activeElement?.blur(); // hide the iPad keyboard
  });
  form.addEventListener('keydown', (e) => { if (e.key === 'Escape') clear(); });

  // Tapping a style in the answer card narrows the search to it, keeping the size.
  answer.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-code]');
    if (!btn) return;
    const { size } = parse();
    shoeInput.value = btn.dataset.code;
    if (size) sizeInput.value = size;
    apply();
  });

  apply();
  return { refresh: apply };
}
