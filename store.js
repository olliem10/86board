// 86 Board: where the board, the change log, the style list and the sign-in key are kept.
//
// Two kinds of store, same behaviour:
// - Files (the default, for the laptop): data/board.json, data/log.ndjson,
//   data/secret and styles.json. Nothing to install.
// - Postgres (when DATABASE_URL is set, e.g. a free Neon database): for hosts
//   whose own disk is wiped on restart, like Render's free plan. Each change is
//   saved in one transaction, so the log, the board and the style list can't
//   disagree. Needs the "pg" package (npm install).
//
// Every store has:
//   load()                        -> { board | null, styles, secret, ids }
//   commit({ log, board, styles, previousStyles })   saves one change
//   readLog() / readLogNewest(n)  -> { entries (oldest first), total }
//   keepBackup(name, value)       keeps a copy (a file in data/, or a row in the database)

import crypto from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { readFile, writeFile, rename, appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

// Same layout as the hand-edited styles.json: one style per line, easy to read in a diff.
export function formatStyles(d) {
  const { styles, sizes, ...rest } = d;
  const head = Object.entries(rest).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
  const line = (s) => `  { "code": ${JSON.stringify(s.code)}, "group": ${JSON.stringify(s.group)}, `
    + `"unconfirmed": ${s.unconfirmed !== false}, "sizes": ${JSON.stringify(s.sizes)} }`;
  return ['{', ...head, ` "sizes": ${JSON.stringify(sizes)},`, ' "styles": [',
    styles.map(line).join(',\n'), ' ]', '}', ''].join('\n');
}

export async function openStore({ root, env }) {
  const repoStyles = () => JSON.parse(readFileSync(path.join(root, 'styles.json'), 'utf8'));
  return env.DATABASE_URL ? openPostgres(env.DATABASE_URL, repoStyles) : openFiles(root, env);
}

// ---------- Files ----------

function openFiles(root, env) {
  const dataDir = path.resolve(root, env.DATA_DIR || 'data');
  const stylesFile = path.resolve(root, env.STYLES_FILE || 'styles.json');
  const boardFile = path.join(dataDir, 'board.json');
  const logFile = path.join(dataDir, 'log.ndjson');
  const secretFile = path.join(dataDir, 'secret');

  mkdirSync(dataDir, { recursive: true });
  // On a host with a disk the style list lives there (STYLES_FILE=/data/styles.json);
  // the first start copies the repo's list.
  if (!existsSync(stylesFile)) {
    mkdirSync(path.dirname(stylesFile), { recursive: true });
    copyFileSync(path.join(root, 'styles.json'), stylesFile);
    console.log(`Style list copied from the repo to ${stylesFile}.`);
  }
  if (!existsSync(secretFile)) writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });

  // The data folder is re-created if it goes missing while the server runs.
  const ensureDir = () => mkdir(dataDir, { recursive: true });
  async function writeAtomic(file, text) {
    const tmp = `${file}.tmp`;
    await writeFile(tmp, text);
    await rename(tmp, file); // a crash can't leave half a file
  }
  const writeStyles = (d) => {
    const text = formatStyles(d);
    JSON.parse(text); // never write a file that won't load
    return writeAtomic(stylesFile, text);
  };

  async function readAll() {
    if (!existsSync(logFile)) return [];
    return (await readFile(logFile, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
  }

  return {
    kind: 'files',
    dataDir,
    async load() {
      const ids = existsSync(logFile)
        ? readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).id)
        : [];
      return {
        board: existsSync(boardFile) ? JSON.parse(readFileSync(boardFile, 'utf8')) : null,
        styles: JSON.parse(readFileSync(stylesFile, 'utf8')),
        secret: readFileSync(secretFile, 'utf8').trim(),
        ids,
      };
    },
    // A change only counts once it is in the log: a new style list is written
    // first and put back if the log can't be written.
    async commit({ log, board, styles, previousStyles }) {
      await ensureDir();
      if (styles) await writeStyles(styles);
      try {
        await appendFile(logFile, log.map((l) => JSON.stringify(l)).join('\n') + '\n');
      } catch (err) {
        if (styles && previousStyles) await writeStyles(previousStyles).catch(() => {});
        throw err;
      }
      await writeAtomic(boardFile, JSON.stringify(board))
        .catch((err) => console.error('Saving the board failed:', err));
    },
    async keepBackup(name, value) {
      await ensureDir();
      await writeFile(path.join(dataDir, `${name}.json`), JSON.stringify(value, null, 1));
    },
    async readLog() {
      const entries = await readAll();
      return { entries, total: entries.length };
    },
    async readLogNewest(limit) {
      const all = await readAll();
      return { entries: all.slice(-limit), total: all.length };
    },
  };
}

// ---------- Postgres ----------

async function openPostgres(url, repoStyles) {
  let pg;
  try {
    pg = (await import('pg')).default;
  } catch {
    console.error('DATABASE_URL is set but the "pg" package is missing. Run npm install. Not starting.');
    process.exit(1);
  }
  // Always check the database's certificate fully (Neon's address says sslmode=require,
  // which the next version of pg will treat as a weaker check).
  const connectionString = url.replace(/([?&]sslmode=)(prefer|require|verify-ca)\b/, '$1verify-full');
  const pool = new pg.Pool({ connectionString, max: 4, idleTimeoutMillis: 30_000 });
  // A free database can drop idle connections; the pool reconnects on the next query.
  pool.on('error', (err) => console.error('Database connection dropped:', err.message));

  await pool.query(`
    create table if not exists nb86_kv (
      key text primary key,
      value jsonb not null,
      updated_at timestamptz not null default now()
    );
    create table if not exists nb86_log (
      seq bigserial primary key,
      id text not null unique,
      received_at timestamptz not null,
      entry jsonb not null
    );`);

  const put = (db, key, value) => db.query(
    `insert into nb86_kv (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
  // Only sets the value if there isn't one yet, so two servers starting at once agree.
  async function getOrSet(key, make) {
    await pool.query('insert into nb86_kv (key, value) values ($1, $2) on conflict (key) do nothing',
      [key, JSON.stringify(make())]);
    return (await pool.query('select value from nb86_kv where key = $1', [key])).rows[0].value;
  }

  return {
    kind: 'postgres',
    async load() {
      const styles = await getOrSet('styles', repoStyles);
      const secret = await getOrSet('secret', () => crypto.randomBytes(32).toString('hex'));
      const board = (await pool.query("select value from nb86_kv where key = 'board'")).rows[0]?.value || null;
      const ids = (await pool.query('select id from nb86_log')).rows.map((r) => r.id);
      return { board, styles, secret, ids };
    },
    // One transaction: the log lines, the board and the style list are saved together or not at all.
    async commit({ log, board, styles }) {
      const db = await pool.connect();
      try {
        await db.query('begin');
        for (const l of log) {
          await db.query('insert into nb86_log (id, received_at, entry) values ($1, $2, $3)',
            [l.id, l.receivedAt, JSON.stringify(l)]);
        }
        await put(db, 'board', board);
        if (styles) await put(db, 'styles', styles);
        await db.query('commit');
      } catch (err) {
        await db.query('rollback').catch(() => {});
        throw err;
      } finally {
        db.release();
      }
    },
    async keepBackup(name, value) {
      await put(pool, `backup:${name}`, value);
    },
    async readLog() {
      const { rows } = await pool.query('select entry from nb86_log order by seq');
      return { entries: rows.map((r) => r.entry), total: rows.length };
    },
    async readLogNewest(limit) {
      const [{ rows }, count] = await Promise.all([
        pool.query('select entry from nb86_log order by seq desc limit $1', [limit]),
        pool.query('select count(*)::int as n from nb86_log'),
      ]);
      return { entries: rows.map((r) => r.entry).reverse(), total: count.rows[0].n };
    },
  };
}
