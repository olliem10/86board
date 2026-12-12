// 86 Board: History screen. Every change with its time, initials and how it was
// made, plus a summary for today and a CSV download (the evidence for the pitch).

import { el } from './dom.js';

const STATE = { in: 'in stock', out: 'X', last: '/' };
const HOW = { tap: 'tap', hold: 'long-press', delivery: 'delivery', undo: 'undo', sizes: 'size columns change' };

function when(iso) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
}

export function initHistory() {
  const dialog = document.getElementById('history-dialog');
  const body = document.getElementById('history-body');
  const summary = document.getElementById('history-summary');

  async function load() {
    body.replaceChildren(el('p', { class: 'history-note' }, 'Loading…'));
    summary.textContent = '';
    try {
      const res = await fetch('/api/log?limit=300', { cache: 'no-store' });
      if (!res.ok) throw new Error(res.status === 401 ? 'locked' : `server ${res.status}`);
      const { entries, total } = await res.json();
      render(entries, total);
    } catch (err) {
      body.replaceChildren(el('p', { class: 'history-note' },
        err.message === 'locked' ? 'Locked: enter the PIN again to see the history.'
          : "Can't load the history while offline."));
    }
  }

  function render(entries, total) {
    const today = new Date().toDateString();
    const todays = entries.filter((e) => e.applied && new Date(e.at).toDateString() === today);
    const marked = todays.filter((e) => e.type === 'cell' && e.to === 'out').length;
    const cleared = todays.filter((e) => e.type === 'cell' && e.from === 'out' && e.to !== 'out').length;
    const checks = todays.filter((e) => e.type === 'checked').length;
    summary.textContent = `Today: ${marked} X marked · ${cleared} X cleared · checked ${checks} time${checks === 1 ? '' : 's'}`
      + (total > entries.length ? ` · showing the latest ${entries.length} of ${total} changes` : '');

    if (!entries.length) {
      body.replaceChildren(el('p', { class: 'history-note' }, 'No changes yet.'));
      return;
    }

    const rows = entries.map((e) => {
      const overridden = !e.applied;
      const change = e.type === 'checked' ? 'Marked as checked'
        : e.type === 'style' ? `Settings: ${e.details}`
          : `${STATE[e.from] || e.from} → ${STATE[e.to] || e.to}`;
      return el('tr', { class: overridden ? 'overridden' : '' },
        el('td', {}, when(e.at)),
        el('td', { class: 'h-code' }, e.code || ''),
        el('td', {}, e.size ? `UK ${e.size}` : ''),
        el('td', {}, change, overridden ? el('span', { class: 'h-flag' }, ' (overridden by a newer change)') : null),
        el('td', {}, e.by),
        el('td', {}, e.type === 'cell' ? HOW[e.source] || 'tap' : e.type === 'style' ? 'settings' : ''));
    });

    body.replaceChildren(el('table', { class: 'history-table' },
      el('thead', {}, el('tr', {},
        ...['Time', 'Style', 'Size', 'Change', 'By', 'How'].map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, ...rows)));
  }

  document.getElementById('history-close').addEventListener('click', () => dialog.close());

  return {
    open() {
      dialog.showModal();
      document.getElementById('history-close').focus();
      load();
    },
  };
}
