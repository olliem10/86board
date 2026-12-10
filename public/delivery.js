// 86 Board: Delivery mode.
// Pick a style, tap the sizes that arrived, and their X (or /) clears straight away.
// Tapping a size again puts back what it was, for mis-taps. Then Done.

import { el } from './dom.js';

const MARKS = { out: 'X', last: '/' };

/**
 * board: { styles, sizes, status }
 * getState(code, size) -> 'in' | 'out' | 'last' | 'na'
 * change(code, size, state): records a change (source 'delivery')
 */
export function initDelivery({ board, getState, change }) {
  const dialog = document.getElementById('delivery-dialog');
  const title = document.getElementById('delivery-title');
  const help = document.getElementById('delivery-help');
  const body = document.getElementById('delivery-body');
  const back = document.getElementById('delivery-back');
  const done = document.getElementById('delivery-done');

  let code = null;          // style being cleared, or null for the style list
  let arrived = new Map();  // "code|size" -> state before it was cleared in this delivery

  const key = (c, s) => `${c}|${s}`;
  const marked = (c) => board.styles.find((s) => s.code === c).sizes
    .filter((s) => ['out', 'last'].includes(getState(c, s)));

  function styleList() {
    title.textContent = 'Delivery';
    help.textContent = 'Pick a style that came in. Only styles with an X or / have anything to clear.';
    back.hidden = true;

    const groups = [];
    for (const s of board.styles) {
      if (groups.at(-1)?.name !== s.group) groups.push({ name: s.group, styles: [] });
      groups.at(-1).styles.push(s);
    }
    return groups.map((g) => el('section', { class: 'dl-group' },
      el('h3', {}, g.name),
      el('div', { class: 'dl-styles' }, ...g.styles.map((s) => {
        const outs = s.sizes.filter((z) => getState(s.code, z) === 'out').length;
        const lasts = s.sizes.filter((z) => getState(s.code, z) === 'last').length;
        const cleared = [...arrived.keys()].filter((k) => k.startsWith(`${s.code}|`)).length;
        const nothing = !outs && !lasts && !cleared;
        return el('button', {
          type: 'button', class: `dl-style${nothing ? ' is-empty' : ''}`,
          dataset: { code: s.code }, ...(nothing ? { disabled: '' } : {}),
        },
        el('span', { class: 'dl-code' }, s.code),
        el('span', { class: 'dl-count' },
          [outs && `${outs} X`, lasts && `${lasts} /`, cleared && `${cleared} arrived`].filter(Boolean).join(' · ') || 'nothing to clear'));
      })),
    ));
  }

  function sizeList() {
    title.textContent = `Delivery: ${code}`;
    help.textContent = 'Tap each size that arrived. Its X clears straight away. Tap again to undo.';
    back.hidden = false;

    const style = board.styles.find((s) => s.code === code);
    return [el('div', { class: 'dl-sizes' }, ...style.sizes.map((size) => {
      const state = getState(code, size);
      const wasCleared = arrived.has(key(code, size)) && state === 'in';
      const label = wasCleared ? 'arrived' : state === 'in' ? 'in stock' : state === 'out' ? 'out' : 'last pair';
      return el('button', {
        type: 'button',
        class: `dl-size is-${wasCleared ? 'arrived' : state}`,
        dataset: { size },
        'aria-label': `UK ${size}: ${label}`,
        ...(state === 'in' && !wasCleared ? { disabled: '' } : {}),
      },
      el('span', { class: 'dl-size-uk' }, `UK ${size}`),
      el('span', { class: 'dl-size-mark', 'aria-hidden': 'true' }, wasCleared ? '✓' : MARKS[state] || ''),
      el('span', { class: 'dl-size-label' }, label));
    }))];
  }

  function render() {
    if (!dialog.open) return;
    body.replaceChildren(...(code ? sizeList() : styleList()));
  }

  body.addEventListener('click', (e) => {
    const styleBtn = e.target.closest('.dl-style');
    if (styleBtn) {
      code = styleBtn.dataset.code;
      render();
      body.scrollTop = 0;
      return;
    }
    const sizeBtn = e.target.closest('.dl-size');
    if (!sizeBtn) return;
    const size = sizeBtn.dataset.size;
    const k = key(code, size);
    const state = getState(code, size);
    if (arrived.has(k) && state === 'in') {
      change(code, size, arrived.get(k)); // mis-tap: put the X (or /) back
      arrived.delete(k);
    } else if (state === 'out' || state === 'last') {
      arrived.set(k, state);
      change(code, size, 'in');
    }
    render();
  });

  back.addEventListener('click', () => { code = null; render(); });
  done.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { code = null; arrived = new Map(); });

  return {
    open() {
      code = null;
      arrived = new Map();
      dialog.showModal();
      render();
      done.focus();
    },
    refresh: render, // another iPad changed something
  };
}
