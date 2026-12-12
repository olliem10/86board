// 86 Board: search (step 3).
// Shoe box: part of a style code, any case ("992", "992tb"). It also understands
// "992TB 9", "992TB UK 9", "992TB 43" or "992TB EU 43" typed in one go.
// Size box: a UK size ("9", "9.5", "9½", "UK 9") or an EU size ("43", "EU 43").
// Any number 30 or above is an EU size; below 30 is a UK size. The grid stays UK only.

import { el } from './dom.js';

const MAX_SIZE_STEP = 1; // nearest-size suggestions look at most 1 UK size up or down
const SIZE_TOKEN = /^(uk|eu)?\d{1,2}([.,]5|½)?$/i;
const EU_FROM = 30;

// New Balance UK size guide, adult footwear: EU size -> UK size.
const EU_TO_UK = {
  '35.5': '3', '36': '3.5', '37': '4', '37.5': '4.5', '38': '5', '38.5': '5.5',
  '39.5': '6', '40': '6.5', '40.5': '7', '41.5': '7.5', '42': '8', '42.5': '8.5',
  '43': '9', '44': '9.5', '44.5': '10', '45': '10.5', '45.5': '11', '46.5': '11.5',
  '47': '12', '47.5': '12.5', '49': '13.5', '50': '14.5',
};
const OFF_BOARD_EU = { '48.5': '13' }; // UK 13 isn't a column on the board
const UK_TO_EU = Object.fromEntries(Object.entries(EU_TO_UK).map(([eu, uk]) => [uk, eu]));
const EU_LIST = Object.keys(EU_TO_UK).map(Number).sort((a, b) => a - b);

// "UK 9 (EU 43)", or just "UK 9" if there's no EU size for it.
const bothSizes = (uk) => (UK_TO_EU[uk] ? `UK ${uk} (EU ${UK_TO_EU[uk]})` : `UK ${uk}`);

export function initSearch({ board, getState, markGroupStarts }) {
  const shoeInput = document.getElementById('q-shoe');
  const sizeInput = document.getElementById('q-size');
  const clearBtn = document.getElementById('q-clear');
  const form = document.getElementById('search');
  const answer = document.getElementById('answer');
  const wrap = document.getElementById('board-wrap');

  let lastKey = '';

  // ---------- Parsing ----------

  // Reads a size as typed. Returns { uk } for a UK size on any scale, or
  // { eu, uk } for an EU size (uk is null when there's no exact match), or null.
  //   "9" / "UK 9" / "9,5" / "9½"  -> UK      "43" / "EU 43" / "eu43" -> EU 43 = UK 9
  function readSize(raw) {
    const t = raw.toLowerCase().replace(/\s/g, '').replace('½', '.5').replace(',', '.');
    const m = t.match(/^(uk|eu)?(\d{1,2}(\.\d+)?)$/);
    if (!m) return null;
    const n = Number(m[2]);
    if (!Number.isInteger(n * 2)) return null;
    const isEu = m[1] === 'eu' || (m[1] !== 'uk' && n >= EU_FROM);
    if (!isEu) return n < EU_FROM ? { uk: String(n) } : null;
    const eu = String(n);
    return { eu, uk: EU_TO_UK[eu] || null };
  }

  function parse() {
    const tokens = shoeInput.value.trim().split(/\s+/).filter(Boolean);
    let sizeText = sizeInput.value.trim();
    // One-box form: "992TB 9", "992TB UK 9", "992TB 43" or "992TB EU 43"
    if (!sizeText && tokens.length >= 2 && SIZE_TOKEN.test(tokens.at(-1))) {
      sizeText = tokens.pop();
      if (['uk', 'eu'].includes(tokens.at(-1)?.toLowerCase())) sizeText = `${tokens.pop()} ${sizeText}`;
    }
    const read = sizeText ? readSize(sizeText) : null;
    return {
      shoe: tokens.join('').toLowerCase(),
      sizeText,
      read,
      size: read?.uk || null, // always the UK size: the grid is UK only
    };
  }

  // The answer when an EU size has no UK column: off the board, or no exact match.
  function euMiss(eu) {
    if (OFF_BOARD_EU[eu]) return [`EU ${eu} = UK ${OFF_BOARD_EU[eu]}, not on this board`];
    const n = Number(eu);
    const below = EU_LIST.filter((x) => x < n).at(-1);
    const above = EU_LIST.find((x) => x > n);
    const near = [below, above].filter((x) => x !== undefined).map((x) => `EU ${x} = UK ${EU_TO_UK[String(x)]}`);
    return [`No exact match for EU ${eu}`, near.join(' · ')];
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

  const sizeLabel = (code, size) => el('span', {}, `${bothSizes(size)}${getState(code, size) === 'last' ? ' (last pair)' : ''}`);

  function oneStyleCard(style, size) {
    const state = getState(style.code, size);
    const head = (cls, mark, text) => el('p', { class: `answer-head ${cls}` },
      el('span', { class: 'answer-mark', 'aria-hidden': 'true' }, mark),
      el('span', {}, `${style.code} · ${bothSizes(size)} · `, el('strong', {}, text)));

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
      lines.push(el('li', {}, el('strong', {}, `Same model, other colour, ${bothSizes(size)}: `),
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
        `${bothSizes(size)} · ${shoe ? `styles matching “${shoeInput.value.trim()}”` : 'all styles'}`)),
      row('Out', by.out, 'is-out'),
      row('Last pair', by.last, 'is-last'),
      row('In stock', by.in, 'is-in'),
      row('Not made', by.na, 'is-na'),
      el('p', { class: 'summary-tip' }, 'Tap a style for its answer.'),
    ];
  }

  // ---------- Apply ----------

  function apply() {
    const { shoe, sizeText, read, size } = parse();
    const sizeOnBoard = size && board.sizes.includes(size);
    const shown = board.styles.filter((s) => matches(s, shoe));
    const rowCodes = new Set(shown.map((s) => s.code));

    for (const row of document.querySelectorAll('.board tbody tr')) {
      row.hidden = !rowCodes.has(row.dataset.code);
    }
    markGroupStarts();

    document.querySelectorAll('.board .col-hit').forEach((c) => c.classList.remove('col-hit'));
    if (sizeOnBoard) {
      document.querySelectorAll(`.board [data-size="${CSS.escape(size)}"]`)
        .forEach((c) => c.classList.contains('cell') ? c.parentElement.classList.add('col-hit') : c.classList.add('col-hit'));
    }

    clearBtn.hidden = !shoeInput.value && !sizeInput.value;

    let content = null;
    if (shoe && !shown.length) {
      content = [el('p', { class: 'answer-head is-na' }, el('span', {}, `No style matches “${shoeInput.value.trim()}”`))];
    } else if (read?.eu && !sizeOnBoard) {
      const [head, near] = euMiss(read.eu);
      content = [el('p', { class: 'answer-head is-na' }, el('span', {}, head)),
        near ? el('p', { class: 'summary-tip' }, near) : null];
    } else if (sizeText && !sizeOnBoard) {
      content = [el('p', { class: 'answer-head is-na' }, el('span', {},
        read?.uk ? `UK ${read.uk} isn't on this board` : `“${sizeText}” isn't a size on the board`))];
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
    const { sizeText } = parse();
    shoeInput.value = btn.dataset.code;
    if (sizeText) sizeInput.value = sizeText; // keep EU if it was searched in EU
    apply();
  });

  apply();
  return { refresh: apply };
}
