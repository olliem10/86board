// 86 Board: Settings. Add, edit, remove and reorder styles without touching code.
//
// Every change is saved on the server (into styles.json), goes in the History
// log with time and initials, and redraws the board on every iPad straight away.
// Settings need a live connection: they change the shape of the board, so they
// aren't queued offline like taps are. Uses the same PIN session as the board.

import { el } from './dom.js';
import { newId } from './sync.js';

const CODE = /^[A-Z0-9]{2,12}$/;
const MARK = { out: 'X', last: '/' };

export function initSettings({ board, getState, isLive, getBy, onSaved, onLocked, toast }) {
  const dialog = document.getElementById('settings-dialog');
  const title = document.getElementById('settings-title');
  const help = document.getElementById('settings-help');
  const body = document.getElementById('settings-body');
  const back = document.getElementById('settings-back');
  const groupsList = document.getElementById('groups-list');

  let editing = null;   // code of the style being edited, or null for the list
  let draft = null;     // { group, sizes: Set, confirmed }
  let busy = false;
  let message = '';     // error or note shown at the top of the screen
  let focusAfter = null; // selector to focus after the next render

  const style = (code) => board.styles.find((s) => s.code === code);
  const groups = () => [...new Set(board.styles.map((s) => s.group))];
  const marksOn = (code, sizes) => sizes.filter((z) => ['out', 'last'].includes(getState(code, z)));

  function rangeText(sizes) {
    if (!sizes.length) return 'no sizes';
    const idx = sizes.map((s) => board.sizes.indexOf(s));
    const joined = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
    return joined ? `UK ${sizes[0]}–${sizes.at(-1)}` : `UK ${sizes.join(', ')}`;
  }

  // ---------- Saving ----------

  async function save(change, okText) {
    if (busy) return false;
    if (!isLive()) {
      message = 'Settings need the Wi-Fi. Reconnect, then try again.';
      render();
      return false;
    }
    const by = await getBy();
    if (!by) return false;
    busy = true;
    message = '';
    render();
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ change: { id: newId(), at: new Date().toISOString(), by, ...change } }),
      });
      if (res.status === 401) { busy = false; dialog.close(); onLocked(); return false; }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { message = data.error || 'Could not save.'; return false; }
      onSaved(data.snapshot);
      toast(okText);
      return true;
    } catch {
      message = "Can't reach the board. Check the Wi-Fi and try again.";
      return false;
    } finally {
      busy = false;
      render();
    }
  }

  // Small "Are you sure?" box. Resolves true or false.
  function confirmBox(heading, text, okLabel) {
    const box = document.getElementById('confirm-dialog');
    document.getElementById('confirm-title').textContent = heading;
    document.getElementById('confirm-text').textContent = text;
    document.getElementById('confirm-ok').textContent = okLabel;
    box.returnValue = '';
    box.showModal();
    box.querySelector('[value="cancel"]').focus();
    return new Promise((resolve) => box.addEventListener('close', () => resolve(box.returnValue === 'ok'), { once: true }));
  }

  // ---------- List view ----------

  function listView() {
    title.textContent = 'Settings';
    help.textContent = 'Add, edit, remove or reorder styles. Changes show on every iPad straight away.';
    back.hidden = true;
    groupsList.replaceChildren(...groups().map((g) => el('option', { value: g })));

    const addForm = el('form', { class: 'st-add', id: 'st-add-form', autocomplete: 'off' },
      el('h3', {}, 'Add a style'),
      el('div', { class: 'st-add-row' },
        el('label', { class: 'st-field' }, el('span', {}, 'Style code'),
          el('input', { id: 'st-code', type: 'text', maxlength: '12', autocapitalize: 'characters',
            autocorrect: 'off', spellcheck: 'false', placeholder: 'e.g. 992WT' })),
        el('label', { class: 'st-field' }, el('span', {}, 'Model group (pick or type)'),
          el('input', { id: 'st-group', type: 'text', maxlength: '40', list: 'groups-list',
            autocorrect: 'off', spellcheck: 'false', placeholder: 'e.g. 992' })),
        el('button', { type: 'submit', class: 'st-btn st-primary', ...(busy ? { disabled: '' } : {}) }, 'Add style')));

    const n = board.styles.length;
    const rows = board.styles.map((s, i) => {
      const marks = marksOn(s.code, s.sizes);
      const disabled = busy ? { disabled: '' } : {};
      return el('li', { class: 'st-row', dataset: { code: s.code } },
        el('div', { class: 'st-move' },
          el('button', { type: 'button', class: 'st-icon', dataset: { act: 'up' }, 'aria-label': `Move ${s.code} up`,
            ...(i === 0 || busy ? { disabled: '' } : {}) }, '↑'),
          el('button', { type: 'button', class: 'st-icon', dataset: { act: 'down' }, 'aria-label': `Move ${s.code} down`,
            ...(i === n - 1 || busy ? { disabled: '' } : {}) }, '↓')),
        el('div', { class: 'st-info' },
          el('span', { class: 'st-code' }, s.code),
          el('span', { class: 'st-meta' }, `${s.group} · ${rangeText(s.sizes)}`),
          el('span', { class: `st-badge ${s.unconfirmed === false ? 'is-ok' : 'is-todo'}` },
            s.unconfirmed === false ? '✓ Range confirmed' : 'Range not confirmed'),
          marks.length ? el('span', { class: 'st-marks' }, `${marks.length} X or / on the board`) : null),
        el('div', { class: 'st-actions' },
          el('button', { type: 'button', class: 'st-btn', dataset: { act: 'edit' }, ...disabled }, 'Edit'),
          el('button', { type: 'button', class: 'st-btn st-danger', dataset: { act: 'remove' }, ...disabled }, 'Remove')));
    });

    return [addForm, el('h3', { class: 'st-list-head' }, `Styles on the board (${n}), in grid order`), el('ol', { class: 'st-list' }, ...rows)];
  }

  // ---------- Edit view ----------

  function editView() {
    const s = style(editing);
    if (!s) { // removed on another iPad meanwhile
      editing = null;
      message = 'That style was removed on another iPad.';
      return listView();
    }
    title.textContent = `Edit ${s.code}`;
    help.textContent = 'Tap sizes on or off. Off means not made, shown hatched on the board.';
    back.hidden = false;
    groupsList.replaceChildren(...groups().map((g) => el('option', { value: g })));

    const marked = new Set(marksOn(s.code, s.sizes));
    const losing = [...marked].filter((z) => !draft.sizes.has(z));
    const changed = draft.group.trim() !== s.group
      || board.sizes.filter((z) => draft.sizes.has(z)).join() !== s.sizes.join()
      || draft.confirmed !== (s.unconfirmed === false);

    return [
      el('label', { class: 'st-field st-wide' }, el('span', {}, 'Model group (pick or type)'),
        el('input', { id: 'st-edit-group', type: 'text', maxlength: '40', list: 'groups-list', value: draft.group,
          autocorrect: 'off', spellcheck: 'false' })),
      el('div', { class: 'st-sizes-head' },
        el('h3', {}, `Size range: ${rangeText(board.sizes.filter((z) => draft.sizes.has(z)))}`),
        el('button', { type: 'button', class: 'st-btn', dataset: { act: 'all-on' } }, 'All on'),
        el('button', { type: 'button', class: 'st-btn', dataset: { act: 'all-off' } }, 'All off')),
      el('div', { class: 'st-sizes' }, ...board.sizes.map((z) => {
        const on = draft.sizes.has(z);
        const mark = marked.has(z) ? MARK[getState(s.code, z)] : '';
        return el('button', {
          type: 'button', class: `st-size${on ? ' is-on' : ''}${mark ? ' has-mark' : ''}`,
          dataset: { size: z }, 'aria-pressed': String(on),
          'aria-label': `UK ${z}: ${on ? 'made' : 'not made'}${mark ? `, has ${mark} on the board` : ''}`,
        },
        el('span', { class: 'st-size-uk' }, `UK ${z}`),
        el('span', { class: 'st-size-state' }, on ? 'made' : 'not made'),
        mark ? el('span', { class: 'st-size-mark' }, mark) : null);
      })),
      losing.length
        ? el('p', { class: 'st-warn', role: 'alert' },
          `Turning off ${losing.map((z) => `UK ${z}`).join(', ')} removes the X or / there.`)
        : null,
      el('label', { class: 'st-check' },
        el('input', { id: 'st-confirmed', type: 'checkbox', ...(draft.confirmed ? { checked: '' } : {}) }),
        el('span', {}, 'Size range confirmed from shelf label')),
      el('div', { class: 'st-save-row' },
        el('button', { type: 'button', class: 'st-btn', dataset: { act: 'cancel' } }, 'Cancel'),
        el('button', { type: 'button', class: 'st-btn st-primary', dataset: { act: 'save' },
          ...(!changed || busy || !draft.sizes.size || !draft.group.trim() ? { disabled: '' } : {}) },
        busy ? 'Saving…' : 'Save changes')),
      !draft.sizes.size ? el('p', { class: 'st-warn' }, 'A style needs at least one size.') : null,
    ];
  }

  // ---------- Render ----------

  function render() {
    if (!dialog.open) return;
    const active = document.activeElement;
    const keep = active && body.contains(active) && active.id ? `#${active.id}` : null;
    const caret = keep && active.selectionStart;

    const status = !isLive()
      ? el('p', { class: 'st-message is-offline', role: 'status' }, 'Offline: settings can’t be changed until the Wi-Fi is back.')
      : message ? el('p', { class: 'st-message', role: 'alert' }, message) : null;
    const codeValue = document.getElementById('st-code')?.value || '';
    const groupValue = document.getElementById('st-group')?.value || '';

    body.replaceChildren(...[status, ...(editing ? editView() : listView())].filter(Boolean));

    // keep what was typed in the add form across live redraws
    if (!editing) {
      document.getElementById('st-code').value = codeValue;
      document.getElementById('st-group').value = groupValue;
    }
    // While saving, buttons are disabled; put focus back once the save is done.
    const target = (!busy && focusAfter) || keep;
    if (!busy) focusAfter = null;
    if (target) {
      let node = body.querySelector(target);
      // A style moved to the top or bottom: its ↑ or ↓ is now disabled, so use the other one.
      if (node?.disabled && node.classList.contains('st-icon')) node = node.parentElement.querySelector('.st-icon:not(:disabled)');
      node?.focus();
      if (node && caret != null && node.setSelectionRange) node.setSelectionRange(caret, caret);
    }
  }

  // ---------- Events ----------

  body.addEventListener('submit', async (e) => {
    if (e.target.id !== 'st-add-form') return;
    e.preventDefault();
    const codeInput = document.getElementById('st-code');
    const code = codeInput.value.toUpperCase().replace(/\s+/g, '');
    const group = document.getElementById('st-group').value.replace(/\s+/g, ' ').trim();
    codeInput.value = code;
    if (!CODE.test(code)) { message = 'Style codes are 2 to 12 letters and numbers.'; render(); return; }
    if (style(code)) { message = `${code} is already on the board.`; render(); return; }
    if (!group) { message = 'Pick or type a model group.'; render(); return; }
    if (await save({ action: 'add', code, group }, `Added ${code}. Now set its size range.`)) {
      document.getElementById('st-code').value = '';
      document.getElementById('st-group').value = '';
      openEdit(code);
    }
  });

  body.addEventListener('input', (e) => {
    if (e.target.id === 'st-code') {
      const pos = e.target.selectionStart;
      e.target.value = e.target.value.toUpperCase();
      e.target.setSelectionRange(pos, pos);
    }
    if (e.target.id === 'st-edit-group') { draft.group = e.target.value; render(); }
  });

  body.addEventListener('change', (e) => {
    if (e.target.id === 'st-confirmed') { draft.confirmed = e.target.checked; render(); }
  });

  body.addEventListener('click', async (e) => {
    const sizeBtn = e.target.closest('.st-size');
    if (sizeBtn) {
      const z = sizeBtn.dataset.size;
      if (draft.sizes.has(z)) draft.sizes.delete(z); else draft.sizes.add(z);
      focusAfter = `.st-size[data-size="${CSS.escape(z)}"]`;
      render();
      return;
    }
    const btn = e.target.closest('button[data-act]');
    if (!btn || btn.disabled) return;
    const code = btn.closest('.st-row')?.dataset.code;
    const act = btn.dataset.act;

    if (act === 'up' || act === 'down') {
      const i = board.styles.findIndex((s) => s.code === code);
      const to = act === 'up' ? i - 1 : i + 1;
      focusAfter = `.st-row[data-code="${CSS.escape(code)}"] [data-act="${act}"]`;
      await save({ action: 'move', code, index: to }, `Moved ${code} ${act}.`);
    } else if (act === 'edit') {
      openEdit(code);
    } else if (act === 'remove') {
      const s = style(code);
      const marks = marksOn(code, s.sizes);
      const warning = marks.length
        ? ` It has ${marks.map((z) => `${MARK[getState(code, z)]} on UK ${z}`).join(', ')} on the board right now, which will go too.`
        : '';
      const ok = await confirmBox(`Remove ${code}?`,
        `Are you sure? ${code} will disappear from the board on every iPad.${warning} Its history stays in the log.`,
        `Remove ${code}`);
      if (ok) await save({ action: 'remove', code }, `Removed ${code}.`);
    } else if (act === 'all-on') {
      draft.sizes = new Set(board.sizes); render();
    } else if (act === 'all-off') {
      draft.sizes = new Set(); render();
    } else if (act === 'cancel') {
      editing = null; message = ''; render();
    } else if (act === 'save') {
      const s = style(editing);
      const sizes = board.sizes.filter((z) => draft.sizes.has(z));
      const losing = marksOn(s.code, s.sizes).filter((z) => !draft.sizes.has(z));
      if (losing.length && !(await confirmBox('Remove marks?',
        `${losing.map((z) => `UK ${z}`).join(', ')} ${losing.length === 1 ? 'has' : 'have'} an X or / on the board. Turning ${losing.length === 1 ? 'it' : 'them'} off removes ${losing.length === 1 ? 'it' : 'them'}.`,
        'Turn off'))) return;
      const done = await save({
        action: 'edit', code: s.code, group: draft.group.trim(), sizes, confirmed: draft.confirmed,
      }, `Saved ${s.code}.`);
      if (done) { editing = null; render(); }
    }
  });

  function openEdit(code) {
    const s = style(code);
    if (!s) { render(); return; }
    editing = code;
    draft = { group: s.group, sizes: new Set(s.sizes), confirmed: s.unconfirmed === false };
    message = '';
    render();
    body.scrollTop = 0;
  }

  back.addEventListener('click', () => { editing = null; message = ''; render(); });
  document.getElementById('settings-done').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { editing = null; message = ''; });

  return {
    open() {
      editing = null;
      message = '';
      dialog.showModal();
      render();
      document.getElementById('settings-done').focus();
    },
    refresh: render, // the board or style list changed (maybe on another iPad)
  };
}
