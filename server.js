// 86 Board dev server. Node.js built-ins only: nothing to install.
// DEVELOPMENT USE WITH MADE-UP DATA ONLY (docs/BRIEF.md, sections 8 and 9).
// The real shared store must be approved by James, Lauren and New Balance IT.
//
// What it does:
// - Holds the ONE shared board (status, last checked, change log) in data/.
// - Pushes every change to every connected iPad straight away (Server-Sent Events).
// - Accepts queued changes from iPads that were offline. Latest change wins per
//   cell; every change, winning or not, goes in the log.
// - Checks the 6-digit store PIN (EDIT_PIN, from .env) here on the server.
//   A correct PIN unlocks that iPad for 12 hours. Viewing needs it too.
// - Writes yesterday's log to exports/ as a CSV once a day.

import http from 'node:http';
import crypto from 'node:crypto';
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { readFile, writeFile, rename, appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');

const SESSION_HOURS = 12;
const COOKIE = 'nb86_session';
const PIN_TRIES = 5;               // wrong PINs allowed per device...
const PIN_WINDOW_MS = 5 * 60_000;  // ...in 5 minutes
const PIN_TRIES_ALL = 30;          // and across all devices in 5 minutes
const MAX_BODY = 256 * 1024;
const MAX_BATCH = 500;
const HEARTBEAT_MS = 20_000;

// ---------- Settings (.env) ----------

function loadEnvFile() {
  const file = path.join(ROOT, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}
loadEnvFile();

// Where the board lives. The defaults are right for normal use; tests point
// these somewhere else so they can never touch the real board or style list.
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
const EXPORT_DIR = path.resolve(ROOT, process.env.EXPORT_DIR || 'exports');
const STYLES_FILE = path.resolve(ROOT, process.env.STYLES_FILE || 'styles.json');
// Behind a hosting service's HTTPS proxy (TRUST_PROXY=1): read the visitor's
// address and https from the proxy's headers, and mark the PIN cookie Secure.
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const BOARD_FILE = path.join(DATA_DIR, 'board.json');
const LOG_FILE = path.join(DATA_DIR, 'log.ndjson');
const SECRET_FILE = path.join(DATA_DIR, 'secret');

const PIN = process.env.EDIT_PIN || '';
if (!/^\d{6}$/.test(PIN)) {
  console.error('EDIT_PIN is not set to a 6-digit PIN.');
  console.error('Copy .env.example to .env and put the store PIN after EDIT_PIN=. Not starting.');
  process.exit(1);
}
const PORT = Number(process.env.PORT) || 8686;
// Only this laptop by default. Set HOST=0.0.0.0 to test from another device on your own Wi-Fi.
const HOST = process.env.HOST || '127.0.0.1';

mkdirSync(DATA_DIR, { recursive: true });
mkdirSync(EXPORT_DIR, { recursive: true });

// On a host the style list lives on the data disk (STYLES_FILE=/data/styles.json),
// so Settings changes survive a redeploy. The first start copies the repo's list there.
const REPO_STYLES = path.join(ROOT, 'styles.json');
if (!existsSync(STYLES_FILE)) {
  mkdirSync(path.dirname(STYLES_FILE), { recursive: true });
  copyFileSync(REPO_STYLES, STYLES_FILE);
  console.log(`Style list copied from the repo to ${STYLES_FILE}.`);
}

// ---------- Sessions (signed cookie; changing the PIN signs everyone out) ----------

if (!existsSync(SECRET_FILE)) writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const SESSION_KEY = crypto.createHmac('sha256', readFileSync(SECRET_FILE, 'utf8').trim())
  .update(`session:${PIN}`).digest();

const sign = (text) => crypto.createHmac('sha256', SESSION_KEY).update(text).digest('base64url');

function makeSession() {
  const expires = Date.now() + SESSION_HOURS * 3_600_000;
  return { token: `${expires}.${sign(String(expires))}`, expires };
}

function readSession(req) {
  const raw = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return null;
  const [expStr, sig] = raw.slice(COOKIE.length + 1).split('.');
  const expires = Number(expStr);
  if (!expires || expires < Date.now() || !sig) return null;
  const want = Buffer.from(sign(expStr));
  const got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got) ? { expires } : null;
}

const isHttps = (req) => req.socket.encrypted
  || (TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');

function sessionCookie(req, token, maxAgeSec) {
  // Secure when served over HTTPS, so the cookie is never sent over plain http.
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}${isHttps(req) ? '; Secure' : ''}`;
}

// The visitor's address, for the wrong-PIN limit. Behind a proxy, the last
// X-Forwarded-For entry is the one the proxy added, so it can't be faked.
function clientIp(req) {
  if (TRUST_PROXY) {
    const last = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
    if (last) return last;
  }
  return req.socket.remoteAddress || '';
}

const pinMatches = (given) => crypto.timingSafeEqual(
  crypto.createHash('sha256').update(String(given)).digest(),
  crypto.createHash('sha256').update(PIN).digest(),
);

const tries = new Map(); // ip -> { count, resetAt }
let triesAll = { count: 0, resetAt: 0 };

function triesLeft(ip) {
  const now = Date.now();
  if (triesAll.resetAt < now) triesAll = { count: 0, resetAt: now + PIN_WINDOW_MS };
  let t = tries.get(ip);
  if (!t || t.resetAt < now) tries.set(ip, (t = { count: 0, resetAt: now + PIN_WINDOW_MS }));
  if (t.count >= PIN_TRIES || triesAll.count >= PIN_TRIES_ALL) {
    return { blocked: true, retryAfter: Math.ceil((Math.max(t.resetAt, triesAll.resetAt) - now) / 1000) };
  }
  return { blocked: false, t };
}

// ---------- Style list (re-read when styles.json is edited) ----------

let stylesCache = { mtime: 0, byCode: new Map() };
function styleByCode(code) {
  const mtime = statSync(STYLES_FILE).mtimeMs;
  if (mtime !== stylesCache.mtime) {
    const data = JSON.parse(readFileSync(STYLES_FILE, 'utf8'));
    stylesCache = { mtime, byCode: new Map(data.styles.map((s) => [s.code, s])) };
  }
  return stylesCache.byCode.get(code);
}

const readStyles = () => JSON.parse(readFileSync(STYLES_FILE, 'utf8'));

// Same layout as the hand-edited file: one style per line, easy to read in a diff.
function formatStyles(d) {
  const { styles, sizes, ...rest } = d;
  const head = Object.entries(rest).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
  const line = (s) => `  { "code": ${JSON.stringify(s.code)}, "group": ${JSON.stringify(s.group)}, `
    + `"unconfirmed": ${s.unconfirmed !== false}, "sizes": ${JSON.stringify(s.sizes)} }`;
  return ['{', ...head, ` "sizes": ${JSON.stringify(sizes)},`, ' "styles": [',
    styles.map(line).join(',\n'), ' ]', '}', ''].join('\n');
}

async function writeStyles(d) {
  const text = formatStyles(d);
  JSON.parse(text); // never write a file that won't load
  const tmp = `${STYLES_FILE}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, STYLES_FILE);
  stylesCache.mtime = 0;
}

// ---------- Settings: add / edit / remove / reorder styles ----------
// Settings changes need a live connection (they change the shape of the board),
// are applied in the order they arrive, and are logged like board changes.

const STYLE_CODE = /^[A-Z0-9]{2,12}$/;
const STYLE_ACTIONS = { add: 'add style', edit: 'edit style', remove: 'remove style', move: 'reorder' };
const cleanGroup = (g) => String(g || '').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);

function rangeText(sizes, all) {
  if (!sizes.length) return 'no sizes';
  const idx = sizes.map((s) => all.indexOf(s));
  const joined = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  return joined ? `UK ${sizes[0]}–${sizes.at(-1)}` : `UK ${sizes.join(', ')}`;
}

function clearMarks(code, sizes) {
  const cleared = [];
  for (const size of sizes) {
    const state = board.status[code]?.[size];
    if (state) cleared.push(`${state === 'out' ? 'X' : '/'} on UK ${size}`);
    if (board.status[code]) delete board.status[code][size];
    if (board.meta[code]) delete board.meta[code][size];
  }
  if (board.status[code] && !Object.keys(board.status[code]).length) delete board.status[code];
  if (board.meta[code] && !Object.keys(board.meta[code]).length) delete board.meta[code];
  return cleared;
}

// Returns { status, error } or { details } after changing `data` and the board.
function applySetting(c, data) {
  const code = String(c.code || '').toUpperCase().replace(/\s+/g, '');
  const pos = data.styles.findIndex((s) => s.code === code);
  const style = data.styles[pos];

  if (c.action === 'add') {
    if (!STYLE_CODE.test(code)) return { status: 400, error: 'Style codes are 2 to 12 letters and numbers.' };
    if (style) return { status: 409, error: `${code} is already on the board.` };
    const group = cleanGroup(c.group);
    if (!group) return { status: 400, error: 'Pick or type a model group.' };
    // New style goes at the end of its model group, or at the end of the board.
    let at = data.styles.length;
    for (let i = data.styles.length - 1; i >= 0; i--) if (data.styles[i].group === group) { at = i + 1; break; }
    data.styles.splice(at, 0, { code, group, unconfirmed: true, sizes: [...data.sizes] });
    clearMarks(code, data.sizes); // a style code added again starts clean
    return { code, details: `added to ${group}, all sizes on, range not confirmed` };
  }

  if (!style) return { status: 404, error: `${code || 'That style'} isn't on the board.` };

  if (c.action === 'edit') {
    const notes = [];
    if (c.group !== undefined) {
      const group = cleanGroup(c.group);
      if (!group) return { status: 400, error: 'The model group can’t be empty.' };
      if (group !== style.group) { notes.push(`group ${style.group} → ${group}`); style.group = group; }
    }
    if (c.sizes !== undefined) {
      if (!Array.isArray(c.sizes) || c.sizes.some((s) => !data.sizes.includes(s))) {
        return { status: 400, error: 'Those sizes aren’t on the board.' };
      }
      const sizes = data.sizes.filter((s) => c.sizes.includes(s));
      if (!sizes.length) return { status: 400, error: 'A style needs at least one size.' };
      if (sizes.join() !== style.sizes.join()) {
        notes.push(`sizes ${rangeText(style.sizes, data.sizes)} → ${rangeText(sizes, data.sizes)}`);
        const cleared = clearMarks(code, style.sizes.filter((s) => !sizes.includes(s)));
        if (cleared.length) notes.push(`removed ${cleared.join(', ')}`);
        style.sizes = sizes;
      }
    }
    if (c.confirmed !== undefined) {
      const confirmed = c.confirmed === true;
      if (confirmed !== (style.unconfirmed === false)) {
        notes.push(confirmed ? 'size range confirmed from shelf label' : 'size range marked not confirmed');
        style.unconfirmed = !confirmed;
      }
    }
    if (!notes.length) return { status: 400, error: 'Nothing changed.' };
    return { code, details: notes.join('; ') };
  }

  if (c.action === 'remove') {
    data.styles.splice(pos, 1);
    const cleared = clearMarks(code, data.sizes);
    return { code, details: `removed from the board${cleared.length ? ` (had ${cleared.join(', ')})` : ''}` };
  }

  if (c.action === 'move') {
    const to = Number(c.index);
    if (!Number.isInteger(to) || to < 0 || to >= data.styles.length) return { status: 400, error: 'Bad position.' };
    if (to === pos) return { status: 400, error: 'Nothing changed.' };
    data.styles.splice(pos, 1);
    data.styles.splice(to, 0, style);
    return { code, details: `moved from row ${pos + 1} to row ${to + 1}` };
  }

  return { status: 400, error: 'Unknown settings change.' };
}

// ---------- The shared board ----------

// MADE-UP demo data, used only when there is no data/board.json yet. Not real stock.
const DEMO_STATUS = {
  '992TB': { '9': 'out', '10': 'last' },
  '990OV4': { '6.5': 'out' },
  'W990GL6': { '5': 'out', '5.5': 'out' },
  '1500PNV': { '11': 'last' },
  '993GL': { '8': 'out' },
};

const board = existsSync(BOARD_FILE)
  ? JSON.parse(readFileSync(BOARD_FILE, 'utf8'))
  : { demo: true, status: structuredClone(DEMO_STATUS), meta: {}, lastChecked: null };
// board.status: { code: { size: 'out' | 'last' } }    (missing = in stock)
// board.meta:   { code: { size: { at, id } } }        (the change that set the cell)

const seenIds = new Set();
if (existsSync(LOG_FILE)) {
  for (const line of readFileSync(LOG_FILE, 'utf8').split('\n')) {
    if (line) seenIds.add(JSON.parse(line).id);
  }
}

// The data folder is re-created if it goes missing while the server runs, so a
// deleted folder can never make changes fail.
const ensureDataDir = () => mkdir(DATA_DIR, { recursive: true });

async function appendLog(lines) {
  await ensureDataDir();
  await appendFile(LOG_FILE, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
}

let saving = Promise.resolve();

// Runs board and settings writes one after another, never interleaved.
let writeQueue = Promise.resolve();
function serial(fn) {
  const run = writeQueue.then(fn);
  writeQueue = run.catch(() => {});
  return run;
}
function saveBoard() {
  // One write at a time; write to a temp file then rename, so a crash can't leave half a file.
  saving = saving.then(async () => {
    await ensureDataDir();
    const tmp = `${BOARD_FILE}.tmp`;
    await writeFile(tmp, JSON.stringify(board));
    await rename(tmp, BOARD_FILE);
  }).catch((err) => console.error('Saving the board failed:', err));
  return saving;
}

const cellState = (code, size) => board.status[code]?.[size] || 'in';

const INITIALS = /^[A-Z]{1,4}$/;
const ID = /^[A-Za-z0-9-]{8,64}$/;
// How a cell change was made: tap, long-press, Delivery mode, or Undo.
const SOURCES = ['tap', 'hold', 'delivery', 'undo'];
const SOURCE_LABELS = { tap: 'tap', hold: 'long-press', delivery: 'delivery', undo: 'undo' };

// Latest change wins: compare the time the change was made on the iPad, then the id as a tie-break.
const isNewer = (at, id, prev) => !prev || at > prev.at || (at === prev.at && id > prev.id);

function applyChange(c, receivedAt, logLines) {
  if (!c || typeof c !== 'object' || !ID.test(c.id || '')) return { ok: false, error: 'bad id' };
  if (seenIds.has(c.id)) return { id: c.id, ok: true, duplicate: true, ...current(c) };
  const by = String(c.by || '').toUpperCase();
  if (!INITIALS.test(by)) return { id: c.id, ok: false, error: 'initials needed (1-4 letters)' };
  const t = Date.parse(c.at);
  if (Number.isNaN(t)) return { id: c.id, ok: false, error: 'bad time' };
  // A clock more than a minute ahead is not trusted: use the server's time instead.
  const at = new Date(t > Date.now() + 60_000 ? Date.now() : t).toISOString();

  if (c.type === 'checked') {
    const applied = !board.lastChecked || at >= board.lastChecked.at;
    if (applied) board.lastChecked = { at, by };
    seenIds.add(c.id);
    logLines.push({ id: c.id, type: 'checked', at, receivedAt, by, applied });
    return { id: c.id, ok: true, applied, lastChecked: board.lastChecked };
  }

  if (c.type !== 'cell') return { id: c.id, ok: false, error: 'unknown change' };
  const style = styleByCode(c.code);
  if (!style || !style.sizes.includes(c.size)) return { id: c.id, ok: false, error: 'not a size on the board' };
  if (!['in', 'out', 'last'].includes(c.to)) return { id: c.id, ok: false, error: 'bad state' };

  const source = SOURCES.includes(c.source) ? c.source : 'tap';
  const from = cellState(c.code, c.size);
  const prev = board.meta[c.code]?.[c.size];
  const applied = isNewer(at, c.id, prev);
  if (applied) {
    if (c.to === 'in') {
      if (board.status[c.code]) {
        delete board.status[c.code][c.size];
        if (!Object.keys(board.status[c.code]).length) delete board.status[c.code];
      }
    } else {
      (board.status[c.code] ||= {})[c.size] = c.to;
    }
    (board.meta[c.code] ||= {})[c.size] = { at, id: c.id };
  }
  seenIds.add(c.id);
  logLines.push({ id: c.id, type: 'cell', source, at, receivedAt, code: c.code, size: c.size, from, to: c.to, by, applied });
  return { id: c.id, ok: true, applied, ...current(c) };
}

function current(c) {
  return c.type === 'checked'
    ? { lastChecked: board.lastChecked }
    : { cell: { code: c.code, size: c.size, state: cellState(c.code, c.size) } };
}

// ---------- Live updates (Server-Sent Events) ----------

const clients = new Set(); // { res, expires }

function sendEvent(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
function broadcast(event, data) {
  for (const c of clients) sendEvent(c.res, event, data);
}
setInterval(() => {
  for (const c of clients) {
    if (c.expires < Date.now()) {
      sendEvent(c.res, 'locked', {});
      c.res.end();
      clients.delete(c);
    } else {
      c.res.write(': ping\n\n');
    }
  }
}, HEARTBEAT_MS).unref();

// Everything a device needs to show the board, including the style list, so a
// device that was offline during a settings change catches up when it reconnects.
const snapshot = () => ({ status: board.status, lastChecked: board.lastChecked, demo: !!board.demo, styles: readStyles() });

// ---------- Log export (CSV) ----------

async function readLog() {
  if (!existsSync(LOG_FILE)) return [];
  return (await readFile(LOG_FILE, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@]/.test(s)) s = `'${s}`; // stop spreadsheets treating a value as a formula
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(entries) {
  const head = ['made at', 'received at', 'what', 'style', 'size', 'from', 'to', 'by', 'result', 'details'];
  const what = (e) => (e.type === 'checked' ? 'marked as checked'
    : e.type === 'style' ? `settings: ${STYLE_ACTIONS[e.action] || e.action}`
      : `cell change (${SOURCE_LABELS[e.source] || 'tap'})`);
  const rows = entries.map((e) => [
    e.at, e.receivedAt, what(e),
    e.code, e.size, e.from, e.to, e.by,
    e.applied ? 'applied' : 'overridden by a newer change',
    e.details,
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

const localDate = (d) => d.toLocaleDateString('en-CA'); // YYYY-MM-DD in the laptop's time zone

async function exportYesterday() {
  const day = localDate(new Date(Date.now() - 86_400_000));
  const file = path.join(EXPORT_DIR, `86board-log-${day}.csv`);
  if (existsSync(file)) return;
  const entries = (await readLog()).filter((e) => localDate(new Date(e.receivedAt)) === day);
  await mkdir(EXPORT_DIR, { recursive: true });
  await writeFile(file, toCsv(entries));
  console.log(`Daily backup written: exports/86board-log-${day}.csv (${entries.length} entries)`);
}
exportYesterday().catch((err) => console.error('Daily backup failed:', err));
setInterval(() => exportYesterday().catch((err) => console.error('Daily backup failed:', err)), 3_600_000).unref();

// ---------- HTTP ----------

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

function json(res, status, data, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...extra });
  res.end(JSON.stringify(data));
}

async function sendFile(res, file, cache = 'no-cache') {
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': cache,
      ...SECURITY_HEADERS,
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
    res.end('Not found');
  }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
      reject(Object.assign(new Error('JSON only'), { status: 415 }));
      return;
    }
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Too big'), { status: 413 })); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(Object.assign(new Error('Bad JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

async function handleApi(req, res, pathname) {
  const ip = clientIp(req);

  if (pathname === '/api/session' && req.method === 'GET') {
    const s = readSession(req);
    return json(res, 200, s ? { unlocked: true, expires: s.expires } : { unlocked: false });
  }

  if (pathname === '/api/unlock' && req.method === 'POST') {
    const limit = triesLeft(ip);
    if (limit.blocked) {
      return json(res, 429, { error: `Too many wrong PINs. Try again in ${Math.ceil(limit.retryAfter / 60)} min.` },
        { 'Retry-After': String(limit.retryAfter) });
    }
    const body = await readJson(req);
    if (!/^\d{6}$/.test(String(body.pin || '')) || !pinMatches(body.pin)) {
      limit.t.count++;
      triesAll.count++;
      return json(res, 401, { error: 'Wrong PIN.' });
    }
    tries.delete(ip);
    const { token, expires } = makeSession();
    return json(res, 200, { unlocked: true, expires },
      { 'Set-Cookie': sessionCookie(req, token, SESSION_HOURS * 3600) });
  }

  if (pathname === '/api/lock' && req.method === 'POST') {
    return json(res, 200, { unlocked: false }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  // Everything below needs an unlocked iPad.
  const session = readSession(req);
  if (!session) return json(res, 401, { error: 'locked' });

  if (pathname === '/api/state' && req.method === 'GET') return json(res, 200, snapshot());

  if (pathname === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      ...SECURITY_HEADERS,
    });
    res.write('retry: 3000\n\n');
    const client = { res, expires: session.expires };
    clients.add(client);
    sendEvent(res, 'snapshot', snapshot());
    req.on('close', () => clients.delete(client));
    return;
  }

  if (pathname === '/api/changes' && req.method === 'POST') {
    const body = await readJson(req);
    const changes = Array.isArray(body.changes) ? body.changes.slice(0, MAX_BATCH) : [];
    // One write at a time. A change only counts once it is in the log: if the
    // log can't be written, everything is put back as it was and the iPad gets
    // an error, so it keeps the change and sends it again (never "duplicate").
    const { results, logLines } = await serial(async () => {
      const before = structuredClone({ status: board.status, meta: board.meta, lastChecked: board.lastChecked });
      const receivedAt = new Date().toISOString();
      const lines = [];
      const out = changes.map((c) => applyChange(c, receivedAt, lines));
      if (lines.length) {
        try {
          await appendLog(lines);
        } catch (err) {
          Object.assign(board, before);
          for (const l of lines) seenIds.delete(l.id);
          throw err;
        }
        await saveBoard();
      }
      return { results: out, logLines: lines };
    });
    if (logLines.length) {
      for (const l of logLines) {
        if (!l.applied) continue;
        if (l.type === 'checked') broadcast('checked', board.lastChecked);
        else broadcast('cell', { code: l.code, size: l.size, state: cellState(l.code, l.size), by: l.by, at: l.at });
      }
    }
    return json(res, 200, { results });
  }

  if (pathname === '/api/settings' && req.method === 'POST') {
    const { change: c } = await readJson(req);
    if (!c || typeof c !== 'object' || !ID.test(c.id || '')) return json(res, 400, { error: 'Bad request.' });
    const by = String(c.by || '').toUpperCase();
    if (!INITIALS.test(by)) return json(res, 400, { error: 'Initials needed (1 to 4 letters).' });
    if (seenIds.has(c.id)) return json(res, 200, { ok: true, duplicate: true, snapshot: snapshot() });

    // One write at a time, so two iPads can't overwrite each other's edit of styles.json.
    // If the log can't be written, styles.json and the board are put back as they were.
    const result = await serial(async () => {
      const original = readStyles();
      const before = structuredClone({ status: board.status, meta: board.meta, lastChecked: board.lastChecked });
      const data = structuredClone(original);
      const r = applySetting(c, data);
      if (r.error) return r;
      await writeStyles(data);
      const now = new Date().toISOString();
      const entry = { id: c.id, type: 'style', action: c.action, at: now, receivedAt: now, code: r.code, details: r.details, by, applied: true };
      try {
        await appendLog([entry]);
      } catch (err) {
        await writeStyles(original);
        Object.assign(board, before);
        throw err;
      }
      seenIds.add(c.id);
      await saveBoard();
      return r;
    }).catch((err) => { console.error('Settings change failed:', err); return { status: 500, error: 'Could not save. Try again.' }; });

    if (result.error) return json(res, result.status || 400, { error: result.error });
    const snap = snapshot();
    broadcast('snapshot', snap); // every device redraws with the new style list
    return json(res, 200, { ok: true, details: result.details, snapshot: snap });
  }

  if (pathname === '/api/log' && req.method === 'GET') {
    // Newest first, for the History screen.
    const limit = Math.min(Number(new URL(req.url, 'http://localhost').searchParams.get('limit')) || 200, 1000);
    const log = await readLog();
    return json(res, 200, { entries: log.slice(-limit).reverse(), total: log.length });
  }

  if (pathname === '/api/log.csv' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="86board-log-${localDate(new Date())}.csv"`,
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
    });
    return res.end(toCsv(await readLog()));
  }

  return json(res, 404, { error: 'Not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');

    // For the host's health check: says only that the server is up.
    if (pathname === '/healthz') return json(res, 200, { ok: true });

    if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);

    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });

    // The style list sits behind the PIN like the rest of the board's data.
    if (pathname === '/styles.json') {
      if (!readSession(req)) return json(res, 401, { error: 'locked' });
      return sendFile(res, STYLES_FILE, 'no-store');
    }

    // The page itself (HTML, CSS, JS) holds no stock information, so it loads
    // without the PIN and shows the lock screen.
    const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
    const file = path.resolve(PUBLIC_DIR, rel);
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return json(res, 404, { error: 'Not found' });
    return sendFile(res, file);
  } catch (err) {
    if (err instanceof URIError) err.status = 400; // malformed %-encoding in the address
    if (!res.headersSent) json(res, err.status || 500, { error: err.status ? err.message : 'Server error' });
    if (!err.status) console.error(err);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`86 Board dev server: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log('Made-up data only. Do not use on the work iPads until approved.');
  if (board.demo) console.log('Board started from made-up demo data. Delete the data/ folder to start again.');
});
