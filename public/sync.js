// 86 Board: keeps this iPad in step with the one shared board on the server.
//
// - Listens for live changes (Server-Sent Events) and applies them straight away.
// - Every change made here goes into a queue saved on the iPad, is shown at once,
//   and is sent to the server. If the Wi-Fi drops, the queue waits and is sent on
//   reconnecting. The server decides the final value (latest change wins) and logs both.
// - The iPad keeps only a copy of the board, so it can still show it while offline.

const QUEUE_KEY = '86board.queue';
const SNAP_KEY = '86board.snapshot';
const MAX_BACKOFF_MS = 30_000;
const BATCH = 200;

export const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
  },
};

// crypto.randomUUID needs HTTPS or localhost; this works on plain http on the Wi-Fi too.
export function newId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

export const cachedSnapshot = () => store.get(SNAP_KEY, null);

/**
 * handlers: onSnapshot(snap), onCell({code,size,state}), onChecked(lastChecked),
 *           onStatus({live, pending}), onLocked()
 */
export function createSync(handlers) {
  let queue = store.get(QUEUE_KEY, []);
  let snap = cachedSnapshot() || { status: {}, lastChecked: null, demo: true };
  let es = null;
  let live = false;
  let flushing = false;
  let retryTimer = null;
  let backoff = 1000;
  let stopped = false;

  const report = () => handlers.onStatus({ live, pending: queue.length });
  const saveQueue = () => store.set(QUEUE_KEY, queue);
  const saveSnap = () => store.set(SNAP_KEY, snap);

  const pendingFor = (code, size) => queue.some((c) => c.type === 'cell' && c.code === code && c.size === size);
  const pendingChecked = () => queue.some((c) => c.type === 'checked');

  function setCell(status, { code, size, state }) {
    if (state === 'in') {
      if (status[code]) {
        delete status[code][size];
        if (!Object.keys(status[code]).length) delete status[code];
      }
    } else {
      (status[code] ||= {})[size] = state;
    }
  }

  // Server board + this iPad's changes that haven't reached the server yet.
  function withPending(s) {
    const view = { status: structuredClone(s.status || {}), lastChecked: s.lastChecked, demo: s.demo, styles: s.styles };
    for (const c of queue) {
      if (c.type === 'cell') setCell(view.status, { code: c.code, size: c.size, state: c.to });
      else if (c.type === 'checked') view.lastChecked = { at: c.at, by: c.by };
    }
    return view;
  }

  function connect() {
    if (stopped) return;
    es?.close();
    es = new EventSource('/api/events');

    es.addEventListener('snapshot', (e) => {
      snap = JSON.parse(e.data);
      saveSnap();
      live = true;
      backoff = 1000;
      handlers.onSnapshot(withPending(snap));
      report();
      flush();
    });

    es.addEventListener('cell', (e) => {
      const c = JSON.parse(e.data);
      setCell(snap.status, c);
      saveSnap();
      if (!pendingFor(c.code, c.size)) handlers.onCell(c);
    });

    es.addEventListener('checked', (e) => {
      snap.lastChecked = JSON.parse(e.data);
      saveSnap();
      if (!pendingChecked()) handlers.onChecked(snap.lastChecked);
    });

    es.addEventListener('locked', () => lockedOut());

    es.onerror = () => {
      live = false;
      report();
      // The browser retries a dropped connection by itself. If it has given up
      // (e.g. the server said "locked"), find out why and try again later.
      if (es.readyState === EventSource.CLOSED) {
        es = null;
        checkSessionThenReconnect();
      }
    };
  }

  async function checkSessionThenReconnect() {
    try {
      const res = await fetch('/api/session', { cache: 'no-store' });
      const s = await res.json();
      if (!s.unlocked) return lockedOut();
    } catch { /* offline: just retry */ }
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
  }

  function lockedOut() {
    es?.close();
    es = null;
    live = false;
    report();
    handlers.onLocked();
  }

  async function flush() {
    if (flushing || !queue.length || stopped) return;
    flushing = true;
    const batch = queue.slice(0, BATCH);
    try {
      const res = await fetch('/api/changes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changes: batch }),
      });
      if (res.status === 401) { flushing = false; return lockedOut(); }
      if (!res.ok) throw new Error(`server ${res.status}`);
      const { results } = await res.json();
      const done = new Set(results.map((r) => r.id));
      queue = queue.filter((c) => !done.has(c.id));
      saveQueue();
      for (const r of results) {
        if (r.cell) {
          setCell(snap.status, r.cell);
          // The server's answer is final, unless another tap on this cell is still waiting.
          if (!pendingFor(r.cell.code, r.cell.size)) handlers.onCell(r.cell);
        }
        if (r.lastChecked !== undefined) {
          snap.lastChecked = r.lastChecked;
          if (!pendingChecked()) handlers.onChecked(r.lastChecked);
        }
        if (!r.ok) console.warn('Change refused by the server:', r.error);
      }
      saveSnap();
      backoff = 1000;
      flushing = false;
      report();
      if (queue.length) flush();
    } catch {
      flushing = false;
      report();
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => { flush(); if (!es) connect(); }, backoff);
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
    }
  }

  function submit(change) {
    const c = { id: newId(), at: new Date().toISOString(), ...change };
    queue.push(c);
    saveQueue();
    report();
    flush();
    return c;
  }

  window.addEventListener('online', () => { backoff = 1000; flush(); if (!es) connect(); });

  return {
    start() { stopped = false; connect(); report(); },
    /** Show the board straight away from this iPad's copy, before the server answers. */
    initialView: () => withPending(snap),
    // source: 'tap' | 'hold' | 'delivery' | 'undo', kept in the log
    setCell: (code, size, state, by, source) => submit({ type: 'cell', code, size, to: state, by, source }),
    markChecked: (by) => submit({ type: 'checked', by }),
    reconnect() { backoff = 1000; connect(); flush(); },
    /** Take a full snapshot from a settings save; returns it with this device's waiting changes on top. */
    adopt(s) { snap = s; saveSnap(); return withPending(snap); },
    isLive: () => live,
  };
}
