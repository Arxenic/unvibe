// Read-only look into the learner's database while their app runs.
//   SQLite files   -> node:sqlite (built into Node 22.5+), opened read-only
//   Supabase       -> its REST API with the project's own URL + key
//   Postgres/MySQL/MongoDB -> the driver the project already has installed (pg, postgres, mysql2, mongodb/mongoose),
//                             run in a separate Node process inside the project folder
// Only SELECTs with a LIMIT. Nothing is ever written.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DIRS } from './config.js';
import { envValues } from './runner.js';

const SQLITE_EXT = /\.(db|sqlite|sqlite3|db3)$/i;

function findSqliteFiles(root) {
  const out = [];
  const walk = (dir, depth) => {
    let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 5 && !/^(node_modules|\.git|\.next|dist|build|vendor|venv|\.venv|__pycache__|\.svelte-kit|coverage)$/.test(e.name)) walk(p, depth + 1); }
      else if (SQLITE_EXT.test(e.name) && !/-journal|-wal|-shm/.test(e.name)) {
        try { const fd = fs.openSync(p, 'r'); const b = Buffer.alloc(16); fs.readSync(fd, b, 0, 16, 0); fs.closeSync(fd); if (b.toString('latin1').startsWith('SQLite format 3') || fs.statSync(p).size === 0) out.push(p); } catch {}
      }
    }
  };
  walk(root, 0);
  return out;
}

export function sources(meta) {
  const env = envValues(meta);
  const list = [];
  for (const f of findSqliteFiles(meta.root)) list.push({ id: 'sqlite:' + path.relative(meta.root, f).split(path.sep).join('/'), kind: 'sqlite', name: path.relative(meta.root, f).split(path.sep).join('/'), file: f });
  const supaUrl = Object.entries(env).find(([k, v]) => /SUPABASE_URL$/.test(k) && /^https?:\/\//.test(v) && !/your-project/.test(v));
  if (supaUrl) {
    const svc = Object.entries(env).find(([k, v]) => /SERVICE_ROLE/.test(k) && v);
    const anon = Object.entries(env).find(([k, v]) => /SUPABASE_(ANON|PUBLISHABLE)_KEY$|SUPABASE_KEY$/.test(k) && v);
    const key = svc || anon;
    list.push({ id: 'supabase', kind: 'supabase', name: 'Supabase', url: supaUrl[1].replace(/\/$/, ''), key: key?.[1], keyName: key?.[0], limited: !svc });
  }
  for (const [k, v] of Object.entries(env)) {
    if (/^postgres(ql)?:\/\//.test(v)) list.push({ id: 'pg:' + k, kind: 'postgres', name: `Postgres (${k})`, url: v });
    else if (/^mysql:\/\//.test(v)) list.push({ id: 'mysql:' + k, kind: 'mysql', name: `MySQL (${k})`, url: v });
    else if (/^mongodb(\+srv)?:\/\//.test(v)) list.push({ id: 'mongo:' + k, kind: 'mongo', name: `MongoDB (${k})`, url: v });
  }
  return list;
}

// ---------- SQLite ----------
let sqliteMod;
async function sqlite() {
  if (sqliteMod === undefined) {
    const emit = process.emitWarning; process.emitWarning = () => {}; // hide "experimental" notice
    try { sqliteMod = await import('node:sqlite'); } catch { sqliteMod = null; } finally { process.emitWarning = emit; }
  }
  if (!sqliteMod) throw new Error('Reading SQLite needs Node.js 22.5 or newer. Update Node.js (or reinstall Unvibe) and try again.');
  return sqliteMod;
}
const jsonSafe = (v) => typeof v === 'bigint' ? (v <= Number.MAX_SAFE_INTEGER && v >= -Number.MAX_SAFE_INTEGER ? Number(v) : v.toString()) : v instanceof Uint8Array ? `<${v.length} bytes>` : v;
async function sqliteTables(src) {
  if (fs.statSync(src.file).size === 0) return [];
  const { DatabaseSync } = await sqlite();
  const db = new DatabaseSync(src.file, { readOnly: true });
  try {
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_prisma_migrations' ORDER BY name").all().map((r) => r.name);
    return names.map((n) => ({ name: n, count: Number(db.prepare(`SELECT COUNT(*) AS c FROM "${n.replace(/"/g, '""')}"`).get().c), columns: db.prepare(`PRAGMA table_info("${n.replace(/"/g, '""')}")`).all().map((c) => c.name) }));
  } finally { db.close(); }
}
async function sqliteRows(src, table, limit, offset) {
  const { DatabaseSync } = await sqlite();
  const db = new DatabaseSync(src.file, { readOnly: true });
  try {
    const ok = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table); if (!ok) throw new Error('No such table');
    const q = `"${table.replace(/"/g, '""')}"`;
    const columns = db.prepare(`PRAGMA table_info(${q})`).all().map((c) => c.name);
    const rows = db.prepare(`SELECT * FROM ${q} ORDER BY rowid DESC LIMIT ? OFFSET ?`).all(limit, offset).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, jsonSafe(v)])));
    const count = Number(db.prepare(`SELECT COUNT(*) AS c FROM ${q}`).get().c);
    return { columns, rows, count, order: 'newest first' };
  } catch (e) {
    if (/ORDER BY rowid|no such column: rowid/i.test(e.message)) { const q = `"${table.replace(/"/g, '""')}"`; const rows = db.prepare(`SELECT * FROM ${q} LIMIT ? OFFSET ?`).all(limit, offset); return { columns: rows[0] ? Object.keys(rows[0]) : [], rows, count: rows.length }; }
    throw e;
  } finally { db.close(); }
}

// ---------- Supabase (PostgREST) ----------
const supaHeaders = (src) => ({ apikey: src.key, Authorization: `Bearer ${src.key}`, Accept: 'application/json' });
async function supaTables(src) {
  if (!src.key) throw new Error('Add your Supabase key (anon or service role) under Keys to see your data.');
  const r = await fetch(src.url + '/rest/v1/', { headers: { ...supaHeaders(src), Accept: 'application/openapi+json' } });
  if (r.status === 401 || r.status === 403) throw new Error('Supabase rejected the key. Check it under Keys.');
  if (!r.ok) throw new Error(`Supabase answered ${r.status}.`);
  const spec = await r.json();
  const defs = spec.definitions || {};
  const names = Object.keys(defs).length ? Object.keys(defs) : Object.keys(spec.paths || {}).map((p) => p.replace(/^\//, '')).filter((p) => p && !p.startsWith('rpc/'));
  const out = [];
  for (const n of names.slice(0, 80)) {
    let count = null;
    try { const c = await fetch(`${src.url}/rest/v1/${encodeURIComponent(n)}?select=*&limit=1`, { headers: { ...supaHeaders(src), Prefer: 'count=exact', Range: '0-0' } }); count = +(c.headers.get('content-range') || '').split('/')[1]; if (Number.isNaN(count)) count = null; } catch {}
    out.push({ name: n, count, columns: Object.keys(defs[n]?.properties || {}) });
  }
  return out;
}
async function supaRows(src, table, limit, offset) {
  const r = await fetch(`${src.url}/rest/v1/${encodeURIComponent(table)}?select=*&limit=${limit}&offset=${offset}`, { headers: { ...supaHeaders(src), Prefer: 'count=exact' } });
  if (!r.ok) throw new Error(`Supabase answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const rows = await r.json();
  const count = +(r.headers.get('content-range') || '').split('/')[1];
  return { columns: rows[0] ? Object.keys(rows[0]) : [], rows, count: Number.isNaN(count) ? rows.length : count, note: src.limited && !rows.length ? 'Empty can mean Row Level Security hides rows from the public key. Add the service role key under Keys to see everything (it stays on this computer).' : null };
}

// ---------- Postgres / MySQL / MongoDB through the project's own driver ----------
const BRIDGE = `
const [kind, url, action, table, limit, offset] = process.argv.slice(2);
const need = (m) => require(require.resolve(m, { paths: [process.cwd()] }));
const out = (x) => { process.stdout.write(JSON.stringify(x, (k, v) => typeof v === 'bigint' ? v.toString() : v)); process.exit(0); };
const fail = (e) => { process.stdout.write(JSON.stringify({ error: String(e && e.message || e) })); process.exit(0); };
(async () => {
  if (kind === 'postgres') {
    let q, end;
    try { const { Client } = need('pg'); const c = new Client({ connectionString: url, ssl: /sslmode=require|supabase|neon|render|amazonaws/.test(url) ? { rejectUnauthorized: false } : undefined }); await c.connect(); q = async (s, p) => (await c.query(s, p)).rows; end = () => c.end(); }
    catch (e) { if (!/Cannot find module/.test(e.message)) throw e; const sql = need('postgres')(url, { max: 1 }); q = (s, p) => sql.unsafe(s, p); end = () => sql.end(); }
    if (action === 'tables') {
      const ts = await q("select table_name as name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1");
      const res = [];
      for (const t of ts) { const c = await q('select count(*)::int as c from "' + t.name.replace(/"/g, '""') + '"'); const cols = await q("select column_name as n from information_schema.columns where table_schema='public' and table_name=$1 order by ordinal_position", [t.name]); res.push({ name: t.name, count: c[0].c, columns: cols.map((x) => x.n) }); }
      await end(); out(res);
    } else { const ok = await q("select 1 from information_schema.tables where table_schema='public' and table_name=$1", [table]); if (!ok.length) fail('No such table'); const rows = await q('select * from "' + table.replace(/"/g, '""') + '" limit $1 offset $2', [+limit, +offset]); const c = await q('select count(*)::int as c from "' + table.replace(/"/g, '""') + '"'); await end(); out({ columns: rows[0] ? Object.keys(rows[0]) : [], rows, count: c[0].c }); }
  } else if (kind === 'mysql') {
    const m = need('mysql2/promise'); const c = await m.createConnection(url);
    if (action === 'tables') { const [ts] = await c.query('show tables'); const res = []; for (const r of ts) { const n = Object.values(r)[0]; const [[cnt]] = await c.query('select count(*) as c from ??', [n]); const [cols] = await c.query('show columns from ??', [n]); res.push({ name: n, count: Number(cnt.c), columns: cols.map((x) => x.Field) }); } await c.end(); out(res); }
    else { const [rows] = await c.query('select * from ?? limit ? offset ?', [table, +limit, +offset]); const [[cnt]] = await c.query('select count(*) as c from ??', [table]); await c.end(); out({ columns: rows[0] ? Object.keys(rows[0]) : [], rows, count: Number(cnt.c) }); }
  } else if (kind === 'mongo') {
    let mongodb; try { mongodb = need('mongodb'); } catch { mongodb = require(require.resolve('mongodb', { paths: [require.resolve('mongoose', { paths: [process.cwd()] })] })); }
    const c = new mongodb.MongoClient(url, { serverSelectionTimeoutMS: 8000 }); await c.connect(); const db = c.db();
    if (action === 'tables') { const cs = await db.listCollections().toArray(); const res = []; for (const x of cs) res.push({ name: x.name, count: await db.collection(x.name).estimatedDocumentCount(), columns: [] }); await c.close(); out(res); }
    else { const rows = await db.collection(table).find({}).sort({ _id: -1 }).skip(+offset).limit(+limit).toArray(); const count = await db.collection(table).estimatedDocumentCount(); await c.close(); const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))]; out({ columns: cols, rows: rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v && typeof v === 'object' && !Array.isArray(v) && v._bsontype ? String(v) : v]))), count, order: 'newest first' }); }
  }
})().catch(fail);
`;
function bridge(meta, src, args) {
  const f = path.join(DIRS.tmp, 'unvibe-dbbridge.cjs');
  fs.writeFileSync(f, BRIDGE);
  // run inside the folder whose node_modules has the driver
  const dirs = [meta.root, ...fs.readdirSync(meta.root, { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(meta.root, d.name, 'node_modules'))).map((d) => path.join(meta.root, d.name))];
  const mods = { postgres: ['pg', 'postgres'], mysql: ['mysql2'], mongo: ['mongodb', 'mongoose'] }[src.kind];
  const cwd = dirs.find((d) => mods.some((m) => fs.existsSync(path.join(d, 'node_modules', m))));
  if (!cwd) return Promise.reject(new Error(`To look inside ${src.kind === 'mongo' ? 'MongoDB' : src.kind === 'mysql' ? 'MySQL' : 'Postgres'}, Unvibe uses your project’s own database driver (${mods.join(' or ')}). Press Run once so your packages get installed.`));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [f, src.kind, src.url, ...args], { cwd, windowsHide: true, env: { ...process.env, ...envValues(meta) } });
    let out = '', err = '';
    const t = setTimeout(() => { child.kill(); reject(new Error('The database didn’t answer within 20 seconds. Is it running?')); }, 20000);
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
    child.on('close', () => {
      clearTimeout(t);
      try { const j = JSON.parse(out); if (j.error) reject(new Error(friendlyDbError(j.error))); else resolve(j); }
      catch { reject(new Error(friendlyDbError(err || out || 'No answer from the database.'))); }
    });
  });
}
function friendlyDbError(m) {
  m = String(m);
  if (/ECONNREFUSED/.test(m)) return 'Can’t reach the database server. Your app expects it to be running on this computer (for example Postgres or MySQL). Start it, or point the connection string under Keys at a hosted database.';
  if (/password authentication|Access denied|auth/i.test(m)) return 'The database rejected the username or password in your connection string.';
  if (/ENOTFOUND|getaddrinfo/.test(m)) return 'The database address in your connection string can’t be found.';
  return m.slice(0, 300);
}

export async function tables(meta, sourceId) {
  const list = sources(meta);
  const src = list.find((s) => s.id === sourceId) || list[0];
  if (!src) return { sources: [], source: null, tables: [] };
  const clean = (s) => ({ id: s.id, kind: s.kind, name: s.name, limited: s.limited || false, keyName: s.keyName || null });
  try {
    const t = src.kind === 'sqlite' ? await sqliteTables(src) : src.kind === 'supabase' ? await supaTables(src) : await bridge(meta, src, ['tables']);
    return { sources: list.map(clean), source: clean(src), tables: t };
  } catch (e) { return { sources: list.map(clean), source: clean(src), tables: [], error: e.message }; }
}
export async function rows(meta, sourceId, table, { limit = 50, offset = 0 } = {}) {
  const src = sources(meta).find((s) => s.id === sourceId);
  if (!src) throw new Error('That database is no longer there.');
  limit = Math.max(1, Math.min(200, +limit || 50)); offset = Math.max(0, +offset || 0);
  if (src.kind === 'sqlite') return sqliteRows(src, table, limit, offset);
  if (src.kind === 'supabase') return supaRows(src, table, limit, offset);
  return bridge(meta, src, ['rows', table, String(limit), String(offset)]);
}
