// 86 Board: lock screen and initials.
// The PIN is checked by the server, never here. This page only sends what was typed.

import { store } from './sync.js';

const INITIALS_KEY = '86board.initials';
const INITIALS = /^[A-Z]{1,4}$/;

export const getInitials = () => store.get(INITIALS_KEY, '');
export const setInitials = (v) => store.set(INITIALS_KEY, v);
export const cleanInitials = (v) => String(v || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

/** Shows the lock screen; resolves once the server accepts the PIN. */
export function showLock(message = '') {
  const lock = document.getElementById('lock');
  const form = document.getElementById('lock-form');
  const pin = document.getElementById('lock-pin');
  const initials = document.getElementById('lock-initials');
  const error = document.getElementById('lock-error');
  const button = document.getElementById('lock-submit');

  initials.value = getInitials();
  pin.value = '';
  error.textContent = message;
  lock.hidden = false;
  document.body.classList.add('locked');
  pin.focus();

  return new Promise((resolve) => {
    async function onSubmit(e) {
      e.preventDefault();
      const who = cleanInitials(initials.value);
      initials.value = who;
      if (!/^\d{6}$/.test(pin.value)) { error.textContent = 'The PIN is 6 digits.'; pin.focus(); return; }
      if (!INITIALS.test(who)) { error.textContent = 'Add your initials (letters only).'; initials.focus(); return; }

      button.disabled = true;
      error.textContent = '';
      try {
        const res = await fetch('/api/unlock', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: pin.value }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          error.textContent = data.error || 'Could not unlock.';
          pin.value = '';
          pin.focus();
          return;
        }
        setInitials(who);
        store.set('86board.sessionUntil', data.expires);
        pin.value = '';
        lock.hidden = true;
        document.body.classList.remove('locked');
        form.removeEventListener('submit', onSubmit);
        resolve();
      } catch {
        error.textContent = "Can't reach the board. Check the Wi-Fi and try again.";
      } finally {
        button.disabled = false;
      }
    }
    form.addEventListener('submit', onSubmit);
  });
}

/** Asks for initials in a small dialog. Resolves with the initials, or null if cancelled. */
export function askInitials(title, confirmLabel) {
  const dialog = document.getElementById('initials-dialog');
  const input = document.getElementById('initials-input');
  const heading = document.getElementById('initials-title');
  const ok = document.getElementById('initials-ok');
  const error = document.getElementById('initials-error');

  heading.textContent = title;
  ok.textContent = confirmLabel;
  input.value = getInitials();
  error.textContent = '';
  dialog.returnValue = '';
  dialog.showModal();
  input.focus();
  input.select();

  return new Promise((resolve) => {
    const onSubmit = (e) => {
      if (e.submitter?.value === 'cancel') return; // dialog closes; handled in onClose
      const who = cleanInitials(input.value);
      if (!INITIALS.test(who)) {
        e.preventDefault();
        error.textContent = 'Initials only: 1 to 4 letters.';
        return;
      }
      input.value = who;
    };
    const onClose = () => {
      dialog.querySelector('form').removeEventListener('submit', onSubmit);
      if (dialog.returnValue === 'ok') {
        const who = cleanInitials(input.value);
        setInitials(who);
        resolve(who);
      } else {
        resolve(null);
      }
    };
    dialog.querySelector('form').addEventListener('submit', onSubmit);
    dialog.addEventListener('close', onClose, { once: true });
  });
}
