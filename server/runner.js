// Runs the learner's own project on this computer so they can see it live:
// installs its packages, creates its local database, starts its website and API server,
// finds the addresses they listen on, and keeps their output. Everything Unvibe downloads
// (npm/pip caches, Python venvs, Composer) goes in Unvibe's data folder.
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { npmCli as npmCliPath, blockedByMacShim } from './platform.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DIRS, HOME, readJSON, writeJSON } from './config.js';

const IS_WIN = process.platform === 'win32';
const RUNS = path.join(HOME, 'runs');
const CACHE = path.join(HOME, 'cache');
fs.mkdirSync(RUNS, { recursive: true });

const runs = new Map(); // projectId -> run state

// If Unvibe was force-closed last time, the apps it started may still be running: stop them.
const PIDS = path.join(RUNS, 'pids.json');
const livePids = new Set();
const savePids = () => { try { fs.writeFileSync(PIDS, JSON.stringify([...livePids])); } catch {} };
(function cleanupLeftovers() {
  let old = []; try { old = JSON.parse(fs.readFileSync(PIDS, 'utf8')); } catch {}
  for (const pid of old) {
    try {
      if (IS_WIN) {
        const out = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
        if (/"(node|python|php|cmd|py)\.exe"/i.test(out)) spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      } else { process.kill(-pid, 'SIGTERM'); }
    } catch {}
  }
  savePids();
})();

// ---------------- tools ----------------
function which(cmd) {
  try {
    const out = execFileSync(IS_WIN ? 'where' : 'which', [cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] || null;
  } catch { return null; }
}
const npmCli = () => {
  const c = npmCliPath(); // the npm that ships with the Node running Unvibe (its place differs on Windows and macOS)
  return c ? { cmd: process.execPath, pre: [c] } : { cmd: IS_WIN ? 'npm.cmd' : 'npm', pre: [], shell: IS_WIN };
};
let pyCache;
function findPython() {
  if (pyCache !== undefined) return pyCache;
  const tries = IS_WIN ? [['py', ['-3']], ['python', []], ['python3', []]] : [['python3', []], ['python', []]];
  for (const [cmd, pre] of tries) {
    if (blockedByMacShim(cmd)) continue; // Apple's stand-in would open an "install developer tools" window
    try {
      const r = spawnSync(cmd, [...pre, '-c', 'import sys,venv;print(sys.version_info[0]*100+sys.version_info[1])'], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
      if (r.status === 0 && +r.stdout.trim() >= 308) return (pyCache = { cmd, pre, version: (+r.stdout.trim() / 100).toFixed(2) });
    } catch {}
  }
  return (pyCache = null);
}
const findPhp = () => which('php');
// Fresh Windows PHP downloads have no php.ini, so openssl/pdo_sqlite/mbstring… are off and Laravel can't install.
// In that case give PHP (via PHPRC) a php.ini in Unvibe's tools folder that turns on the extensions it ships with.
function phpEnv(php) {
  try {
    const ini = execFileSync(php, ['-r', 'echo php_ini_loaded_file() ?: "";'], { encoding: 'utf8', windowsHide: true, timeout: 15000 }).trim();
    if (ini) return {};
    const realPhp = fs.realpathSync(php);
    const extDir = [path.join(path.dirname(realPhp), 'ext'), ...(() => { try { const t = fs.readFileSync(php, 'utf8'); const m = t.match(/[A-Z]:\\[^"\r\n]*php\.exe/i); return m ? [path.join(path.dirname(m[0]), 'ext')] : []; } catch { return []; } })()].find((d) => fs.existsSync(d));
    if (!extDir) return {};
    const want = ['openssl', 'curl', 'mbstring', 'fileinfo', 'pdo_sqlite', 'sqlite3', 'pdo_mysql', 'pdo_pgsql', 'zip', 'intl', 'gd', 'exif', 'bcmath', 'sodium'];
    const have = want.filter((e) => fs.existsSync(path.join(extDir, `php_${e}.dll`)) || fs.existsSync(path.join(extDir, `${e}.so`)));
    const dir = path.join(HOME, 'tools', 'php'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'php.ini'), `; written by Unvibe because this PHP has no php.ini\nextension_dir="${extDir.replace(/\\/g, '/')}"\n${have.map((e) => `extension=${e}`).join('\n')}\nmemory_limit=1G\nupload_max_filesize=64M\npost_max_size=64M\n`);
    return { PHPRC: dir };
  } catch { return {}; }
}
const composerPhar = () => path.join(HOME, 'tools', 'composer.phar');

// ---------------- detection ----------------
const UI_FW = [['next', 'Next.js', 'fullstack'], ['nuxt', 'Nuxt', 'fullstack'], ['@sveltejs/kit', 'SvelteKit', 'fullstack'], ['@remix-run/dev', 'Remix', 'fullstack'],
  ['@react-router/dev', 'React Router', 'fullstack'], ['astro', 'Astro', 'frontend'], ['gatsby', 'Gatsby', 'frontend'], ['@angular/core', 'Angular', 'frontend'],
  ['react-scripts', 'Create React App', 'frontend'], ['vite', 'Vite', 'frontend'], ['expo', 'Expo', 'mobile'], ['react-native', 'React Native', 'mobile']];
const API_FW = [['@nestjs/core', 'NestJS'], ['express', 'Express'], ['fastify', 'Fastify'], ['hono', 'Hono'], ['koa', 'Koa'], ['@hapi/hapi', 'hapi']];
const ROLE_NAME = { frontend: 'Website', backend: 'API server', fullstack: 'Website + API', mobile: 'Mobile app', assets: 'CSS/JS builder' };

function readPkg(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { return null; } }
function subdirs(dir) { try { return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^(node_modules|\.|dist|build|vendor|venv|\.venv|__pycache__)/.test(d.name)).map((d) => d.name); } catch { return []; } }

function nodeService(root, rel) {
  const dir = path.join(root, rel), pkg = readPkg(dir); if (!pkg) return null;
  const scripts = pkg.scripts || {}, deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const script = ['dev', 'start', 'serve', 'develop'].find((s) => scripts[s] && !/^(echo|exit)/.test(scripts[s]));
  const ui = UI_FW.find(([d]) => deps[d]);
  const api = API_FW.find(([d]) => deps[d]);
  if (!script && !ui && !api) return null;
  let role = ui ? ui[2] : api ? 'backend' : (/\b(node|nodemon|tsx|ts-node|bun)\b/.test(scripts[script] || '') ? 'backend' : 'frontend');
  if (ui && api && ui[2] === 'frontend' && /\b(node|nodemon|tsx|ts-node)\b/.test(scripts[script] || '') && !/vite/.test(scripts[script] || '')) role = 'backend';
  const framework = ui && role !== 'backend' ? ui[1] : api ? api[1] : ui ? ui[1] : 'Node.js';
  return { kind: 'node', dir: rel, name: rel || pkg.name || 'app', role, framework, script, scriptCmd: scripts[script] || null, deps, pkg };
}

export function plan(meta) {
  const root = meta.root;
  const services = [], problems = [], steps = [];
  const rootPkg = readPkg(root);
  const isLaravel = fs.existsSync(path.join(root, 'artisan')) && fs.existsSync(path.join(root, 'composer.json'));

  if (isLaravel) {
    const php = findPhp();
    services.push({ kind: 'php', dir: '', name: 'Laravel', role: 'fullstack', framework: 'Laravel', run: 'php artisan serve' });
    if (!php) problems.push({ need: 'PHP', text: 'This is a Laravel (PHP) app. Install PHP 8.2 or newer, then press Check again.', link: 'https://www.php.net/downloads' });
    if (rootPkg?.scripts?.dev) { const s = nodeService(root, ''); if (s) { s.name = 'Assets'; s.role = 'assets'; s.framework = 'Vite'; s.script = 'dev'; services.push(s); } }
  } else {
    // Node: root, and folders one or two levels down (client/, server/, apps/web …)
    const rootSvc = rootPkg && nodeService(root, '');
    const nested = [];
    for (const d of subdirs(root)) {
      const s = nodeService(root, d); if (s) nested.push(s);
      if (['apps', 'packages', 'services'].includes(d)) for (const d2 of subdirs(path.join(root, d))) { const s2 = nodeService(root, `${d}/${d2}`); if (s2 && s2.script) nested.push(s2); }
    }
    const rootRunsAll = rootSvc && /concurrently|npm-run-all|run-p|turbo|nx |lerna|--prefix|--workspace|-w |cd \w+/.test(rootSvc.scriptCmd || '');
    if (rootSvc && (rootRunsAll || !nested.length || UI_FW.some(([d]) => rootSvc.deps[d]) || API_FW.some(([d]) => rootSvc.deps[d]))) {
      if (rootRunsAll) { rootSvc.role = nested.some((s) => s.role === 'backend') && nested.some((s) => s.role !== 'backend') ? 'fullstack' : nested[0]?.role || 'fullstack'; rootSvc.framework = nested.map((s) => s.framework).join(' + ') || rootSvc.framework; rootSvc.installDirs = ['', ...nested.map((s) => s.dir)]; }
      services.push(rootSvc);
      if (!rootRunsAll) for (const s of nested) if (s.script && !services.some((x) => x.dir === s.dir)) services.push(s);
    } else services.push(...nested.filter((s) => s.script));
    // Python
    for (const rel of ['', ...subdirs(root).filter((d) => /^(backend|server|api|app|src|services?)$/i.test(d))]) {
      const dir = path.join(root, rel);
      const req = ['requirements.txt', 'pyproject.toml', 'Pipfile'].find((f) => fs.existsSync(path.join(dir, f)));
      if (!req) continue;
      const reqText = fs.readFileSync(path.join(dir, req), 'utf8').toLowerCase();
      let framework = null, entry = null;
      if (fs.existsSync(path.join(dir, 'manage.py'))) framework = 'Django';
      else {
        const files = fs.readdirSync(dir).filter((f) => f.endsWith('.py'));
        for (const f of ['app.py', 'main.py', 'run.py', 'server.py', 'wsgi.py', 'api.py', ...files]) {
          if (!files.includes(f)) continue;
          const t = fs.readFileSync(path.join(dir, f), 'utf8');
          if (/FastAPI\(/.test(t)) { framework = 'FastAPI'; entry = f; break; }
          if (/Flask\(/.test(t)) { framework = 'Flask'; entry = f; break; }
        }
        framework ||= /fastapi/.test(reqText) ? 'FastAPI' : /flask/.test(reqText) ? 'Flask' : /streamlit/.test(reqText) ? 'Streamlit' : null;
      }
      if (!framework) continue;
      services.push({ kind: 'python', dir: rel, name: rel || 'Python app', role: 'fullstack', framework, entry, req });
      if (!findPython()) problems.push({ need: 'Python', text: `This project uses Python. Install Python 3.10 or newer${IS_WIN ? ' (tick “Add to PATH”)' : ''}, then press Check again.`, link: 'https://www.python.org/downloads/' });
      break;
    }
    // plain HTML
    if (!services.length && fs.existsSync(path.join(root, 'index.html'))) services.push({ kind: 'static', dir: '', name: 'Website', role: 'frontend', framework: 'HTML' });
  }
  for (const s of services) {
    s.key = s.dir || s.kind + ':' + s.name;
    s.roleName = ROLE_NAME[s.role] || 'App';
    if (s.role === 'mobile') problems.push({ need: 'mobile', text: `${s.framework} apps run on a phone or emulator, not in a browser tab. Unvibe can still show their screens, API and data.`, soft: true });
  }
  if (!services.length) problems.push({ need: 'runnable', text: 'Unvibe couldn’t find how to start this project (no dev/start script, Python app or index.html).' });

  // setup steps (shown to the learner before anything runs)
  for (const s of services) {
    if (s.kind === 'node') {
      for (const d of s.installDirs || [s.dir]) if (readPkg(path.join(root, d))) steps.push({ svc: s.key, label: `Install packages${d ? ` in ${d}/` : ''}`, detail: 'npm install', done: nodeInstalled(path.join(root, d)) });
      const prisma = findPrisma(root, s.dir);
      if (prisma?.provider === 'sqlite') steps.push({ svc: s.key, label: 'Create the local database', detail: prisma.hasMigrations ? 'prisma migrate deploy' : 'prisma db push', done: false, prisma });
      steps.push({ svc: s.key, label: `Start ${s.roleName.toLowerCase()} (${s.framework})`, detail: `npm run ${s.script}${s.dir ? ` in ${s.dir}/` : ''}` });
    } else if (s.kind === 'python') {
      steps.push({ svc: s.key, label: 'Install Python packages', detail: `pip install (${s.req}) into a private environment` });
      if (s.framework === 'Django') steps.push({ svc: s.key, label: 'Create the local database', detail: 'python manage.py migrate' });
      steps.push({ svc: s.key, label: `Start ${s.framework}`, detail: pythonRunText(s) });
    } else if (s.kind === 'php') {
      steps.push({ svc: s.key, label: 'Install PHP packages', detail: 'composer install (Unvibe downloads Composer if needed)' });
      steps.push({ svc: s.key, label: 'Prepare Laravel', detail: '.env from .env.example, app key, local SQLite database, migrations' });
      steps.push({ svc: s.key, label: 'Start Laravel', detail: 'php artisan serve' });
    } else steps.push({ svc: s.key, label: 'Serve the HTML files', detail: 'Unvibe serves them itself' });
  }
  return { services: services.map(({ pkg, deps, ...s }) => s), steps, problems, env: envNeeds(meta, services) };
}
function nodeInstalled(dir) { return fs.existsSync(path.join(dir, 'node_modules')) && fs.readdirSync(path.join(dir, 'node_modules')).length > 2; }
function findPrisma(root, rel) {
  for (const p of [path.join(root, rel, 'prisma', 'schema.prisma'), path.join(root, rel, 'schema.prisma')]) {
    if (!fs.existsSync(p)) continue;
    const t = fs.readFileSync(p, 'utf8');
    const ds = t.match(/datasource\s+\w+\s*\{([\s\S]*?)\}/)?.[1] || '';
    return { file: p, dir: path.dirname(p), provider: ds.match(/provider\s*=\s*"(\w+)"/)?.[1], urlEnv: ds.match(/url\s*=\s*env\("(\w+)"\)/)?.[1], url: ds.match(/url\s*=\s*"([^"]+)"/)?.[1], hasMigrations: fs.existsSync(path.join(path.dirname(p), 'migrations')) };
  }
  return null;
}
function pythonRunText(s) {
  if (s.framework === 'Django') return 'python manage.py runserver';
  if (s.framework === 'FastAPI') return `uvicorn ${(s.entry || 'main.py').replace(/\.py$/, '')}:app --reload`;
  if (s.framework === 'Streamlit') return `streamlit run ${s.entry || 'app.py'}`;
  return s.entry ? `python ${s.entry}` : 'flask run';
}

// ---------------- environment variables ("keys") ----------------
const IGNORE_ENV = /^(NODE_ENV|PORT|HOST|HOSTNAME|CI|DEV|PROD|MODE|SSR|BASE_URL|PATH|HOME|TZ|DEBUG|PWD|SHELL|USER|LANG|npm_\w+|VERCEL\w*|NETLIFY\w*|RENDER\w*|RAILWAY\w*|NEXT_RUNTIME|NEXT_PHASE|APP_ENV|PYTHON\w*|FLASK_\w*|DJANGO_SETTINGS_MODULE|WERKZEUG\w*|TEST|JEST\w*|VITEST\w*)$/;
const PLACEHOLDER = /your[-_ ]|xxx|<[^>]+>|changeme|replace|example\.com|\.\.\.|^\s*$|sk-\.\.\./i;
export function envNeeds(meta, services) {
  const root = meta.root;
  const out = new Map();
  const add = (name, info) => {
    if (!/^[A-Z][A-Z0-9_]{1,80}$/.test(name) || IGNORE_ENV.test(name)) return;
    const cur = out.get(name) || { name, from: [], example: null, required: false };
    if (info.from && !cur.from.includes(info.from)) cur.from.push(info.from);
    if (info.example != null && cur.example == null) cur.example = info.example;
    if (info.required) cur.required = true;
    out.set(name, cur);
  };
  const dirs = new Set(['', ...services.map((s) => s.dir)]);
  const present = {}; // values already in the project's own .env files
  for (const d of dirs) {
    for (const f of ['.env.example', '.env.sample', '.env.template', '.env.local.example', '.env.development.example', 'example.env', '.env.dist']) {
      const p = path.join(root, d, f); if (!fs.existsSync(p)) continue;
      for (const [k, v] of parseEnv(fs.readFileSync(p, 'utf8'))) add(k, { from: path.posix.join(d, f), example: v, required: true });
    }
    for (const f of ['.env', '.env.local', '.env.development', '.env.development.local']) {
      const p = path.join(root, d, f); if (!fs.existsSync(p)) continue;
      for (const [k, v] of parseEnv(fs.readFileSync(p, 'utf8'))) { present[k] = v; add(k, { from: path.posix.join(d, f) }); }
    }
  }
  // names used in code
  const walk = (dir, depth = 0) => {
    let n = 0;
    for (const e of (() => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } })()) {
      if (n++ > 4000) break;
      if (e.isDirectory()) { if (depth < 6 && !/^(node_modules|\.git|dist|build|\.next|vendor|venv|\.venv|__pycache__|coverage|public)$/.test(e.name)) walk(path.join(dir, e.name), depth + 1); continue; }
      if (!/\.(m?[jt]sx?|cjs|vue|svelte|astro|py|php)$/.test(e.name)) continue;
      const p = path.join(dir, e.name);
      let t; try { if (fs.statSync(p).size > 300_000) continue; t = fs.readFileSync(p, 'utf8'); } catch { continue; }
      const rel = path.relative(root, p).split(path.sep).join('/');
      for (const m of t.matchAll(/(?:process\.env|import\.meta\.env|Deno\.env\.get\(|os\.environ(?:\.get)?\(?\[?|os\.getenv\(|\benv\()\s*\.?\s*['"]?([A-Z][A-Z0-9_]+)/g)) add(m[1], { from: rel });
    }
  };
  walk(root);
  const saved = readJSON(path.join(DIRS.projects, meta.id, 'run-env.json'), {});
  for (const k of Object.keys(saved)) if (!out.has(k)) out.set(k, { name: k, from: ['added in Unvibe'], example: null, required: false });
  return [...out.values()].map((v) => {
    const usable = v.example != null && !PLACEHOLDER.test(v.example) && /^(file:|sqlite|postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1)|mysql:\/\/[^@]*@(localhost|127\.0\.0\.1)|mongodb:\/\/(localhost|127\.0\.0\.1)|https?:\/\/(localhost|127\.0\.0\.1)|true$|false$|\d+$|[a-z_]+$|\.\/|\w+\.(db|sqlite3?)$)/i.test(v.example);
    const secret = /KEY|SECRET|TOKEN|PASSWORD|PASS$|PRIVATE|CREDENTIAL|AUTH/.test(v.name);
    const value = saved[v.name] ?? null;
    const inFile = present[v.name] != null && present[v.name] !== '';
    return {
      name: v.name, from: v.from.slice(0, 4), required: v.required, secret,
      public: /^(VITE_|NEXT_PUBLIC_|REACT_APP_|PUBLIC_|NUXT_PUBLIC_|EXPO_PUBLIC_|GATSBY_)/.test(v.name),
      example: v.example && !secret ? v.example.slice(0, 120) : null,
      default: usable ? v.example : null,
      set: value != null && value !== '' ? 'unvibe' : inFile ? 'file' : usable ? 'default' : null,
      valueMasked: value ? (secret ? value.slice(0, 4) + '…' + value.slice(-3) : value.slice(0, 120)) : null,
    };
  }).sort((a, b) => (b.required - a.required) || (!!a.set - !!b.set) || a.name.localeCompare(b.name));
}
export function parseEnv(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/); if (!m) continue;
    let v = m[2].trim();
    if (/^["']/.test(v)) v = v.slice(1, v.lastIndexOf(v[0]) > 0 ? v.lastIndexOf(v[0]) : undefined); else v = v.replace(/(^|\s+)#.*$/, '').trim();
    out.push([m[1], v]);
  }
  return out;
}
export function saveEnv(meta, values) {
  const f = path.join(DIRS.projects, meta.id, 'run-env.json');
  const cur = readJSON(f, {});
  for (const [k, v] of Object.entries(values || {})) { if (!/^[A-Z][A-Z0-9_]*$/.test(k)) continue; if (v == null || v === '') delete cur[k]; else cur[k] = String(v); }
  writeJSON(f, cur);
}
// Everything the project's code will see: its own .env files are read by the app itself;
// we add example defaults that point at local things, plus what the learner typed into Unvibe.
export function envValues(meta, svcDir = '') {
  const vals = {};
  for (const e of envNeeds(meta, [{ dir: svcDir }])) if (e.default != null) vals[e.name] = e.default;
  for (const d of ['', svcDir]) for (const f of ['.env', '.env.local', '.env.development', '.env.development.local']) {
    const p = path.join(meta.root, d, f); if (fs.existsSync(p)) for (const [k, v] of parseEnv(fs.readFileSync(p, 'utf8'))) vals[k] = v;
  }
  Object.assign(vals, readJSON(path.join(DIRS.projects, meta.id, 'run-env.json'), {}));
  return vals;
}

// What Unvibe adds to the app's environment. Node and PHP apps read their own .env files, so those
// aren't passed again (a second copy only causes conflicts); Python apps often don't, so they get them.
function processEnv(meta, s) {
  const own = new Set();
  for (const d of ['', s.dir]) for (const f of ['.env', '.env.local', '.env.development', '.env.development.local']) {
    const p = path.join(meta.root, d, f); if (fs.existsSync(p)) for (const [k] of parseEnv(fs.readFileSync(p, 'utf8'))) own.add(k);
  }
  const out = {};
  for (const e of envNeeds(meta, [{ dir: s.dir }])) if (e.default != null && !own.has(e.name)) out[e.name] = e.default;
  if (s.kind === 'python') for (const d of ['', s.dir]) { const p = path.join(meta.root, d, '.env'); if (fs.existsSync(p)) for (const [k, v] of parseEnv(fs.readFileSync(p, 'utf8'))) out[k] = v; }
  Object.assign(out, readJSON(path.join(DIRS.projects, meta.id, 'run-env.json'), {}));
  return out;
}

// ---------------- running ----------------
function stateOf(id) {
  if (!runs.has(id)) runs.set(id, { status: 'stopped', services: [], log: [], seq: 0, steps: [], startedAt: null, error: null });
  return runs.get(id);
}
function log(run, svc, line, kind = 'out') {
  // eslint-disable-next-line no-control-regex
  line = String(line).replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '');
  if (!line.trim()) return;
  run.log.push({ n: ++run.seq, t: Date.now(), svc, kind, line: line.slice(0, 2000) });
  if (run.log.length > 3000) run.log.splice(0, run.log.length - 3000);
}
function baseEnv(meta) {
  return {
    ...process.env, BROWSER: 'none', FORCE_COLOR: '0', NO_COLOR: '1', NEXT_TELEMETRY_DISABLED: '1', ASTRO_TELEMETRY_DISABLED: '1', NUXT_TELEMETRY_DISABLED: '1',
    npm_config_cache: path.join(CACHE, 'npm'), npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false',
    PIP_CACHE_DIR: path.join(CACHE, 'pip'), PIP_DISABLE_PIP_VERSION_CHECK: '1', PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8',
    COMPOSER_HOME: path.join(CACHE, 'composer'), COMPOSER_NO_INTERACTION: '1',
  };
}
function proc(run, svc, cmd, args, { cwd, env, shell } = {}) {
  log(run, svc, `$ ${[path.basename(cmd), ...args].join(' ')}`, 'cmd');
  const child = spawn(cmd, args, { cwd, env, windowsHide: true, shell: !!shell, detached: !IS_WIN });
  const onData = (kind) => { let buf = ''; return (d) => { buf += d.toString('utf8'); const parts = buf.split('\n'); buf = parts.pop(); for (const l of parts) log(run, svc, l, kind); if (buf.length > 4000) { log(run, svc, buf, kind); buf = ''; } }; };
  child.stdout.on('data', onData('out')); child.stderr.on('data', onData('err'));
  return child;
}
function runStep(run, svc, cmd, args, opts) {
  return new Promise((resolve) => {
    const child = proc(run, svc, cmd, args, opts);
    run.current = child;
    child.on('error', (e) => { log(run, svc, e.message, 'err'); resolve(1); });
    child.on('close', (code) => { run.current = null; resolve(code ?? 1); });
  });
}
function killTree(child) {
  if (!child || child.exitCode != null) return;
  try {
    if (IS_WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGTERM');
  } catch {}
}

export function getRun(id) {
  const r = stateOf(id);
  return { status: r.status, error: r.error, startedAt: r.startedAt, steps: r.steps, seq: r.seq,
    services: r.services.map(({ child, ...s }) => s) };
}
export function logs(id, since = 0) { const r = stateOf(id); return { seq: r.seq, lines: r.log.filter((l) => l.n > since).slice(-1500) }; }

export async function start(meta) {
  const id = meta.id, run = stateOf(id);
  if (['starting', 'running'].includes(run.status)) return getRun(id);
  const p = plan(meta);
  const hard = p.problems.filter((x) => !x.soft && x.need !== 'Composer');
  if (hard.length) { run.status = 'error'; run.error = hard.map((x) => x.text).join(' '); return getRun(id); }
  Object.assign(run, { status: 'starting', error: null, startedAt: Date.now(), services: p.services.map((s) => ({ ...s, status: 'waiting', url: null })), steps: p.steps.map((s) => ({ ...s, state: 'todo' })) });
  log(run, 'unvibe', `Starting ${meta.name}…`, 'cmd');
  (async () => {
    try {
      for (const s of run.services) {
        if (run.status === 'stopping') return;
        await startService(meta, run, s);
      }
      if (run.status === 'stopping') return;
      run.status = run.services.some((s) => s.status === 'running') ? 'running' : 'error';
      if (run.status === 'running') watch(run);
      if (run.status === 'error' && !run.error) run.error = 'Nothing started. See the Output tab for what went wrong.';
    } catch (e) { run.status = 'error'; run.error = e.message; log(run, 'unvibe', e.message, 'err'); }
  })();
  return getRun(id);
}
const stepFor = (run, s, re) => run.steps.find((x) => x.svc === s.key && re.test(x.label) && x.state === 'todo');
const markStep = (st, state, note) => { if (st) { st.state = state; if (note) st.note = note; } };

async function startService(meta, run, s) {
  const dir = path.join(meta.root, s.dir);
  const env = { ...baseEnv(meta), ...processEnv(meta, s) };
  const npm = npmCli();
  const tag = s.name;
  s.status = 'setting up';
  const fail = (msg) => { s.status = 'error'; s.error = msg; log(run, tag, msg, 'err'); };

  if (s.kind === 'node') {
    for (const d of s.installDirs || [s.dir]) {
      const st = stepFor(run, s, /^Install packages/);
      const idir = path.join(meta.root, d);
      if (!readPkg(idir)) continue;
      if (nodeInstalled(idir) && !pkgChanged(meta, idir)) { markStep(st, 'done', 'already installed'); continue; }
      markStep(st, 'doing');
      const lock = fs.existsSync(path.join(idir, 'package-lock.json'));
      const code = await runStep(run, tag, npm.cmd, [...npm.pre, 'install', '--no-audit', '--no-fund', '--loglevel=error', ...(lock ? [] : ['--legacy-peer-deps'])], { cwd: idir, env, shell: npm.shell });
      if (run.status === 'stopping') return;
      if (code !== 0) { markStep(st, 'error'); return fail(`npm install failed in ${d || 'the project folder'} (exit ${code}). The Output tab shows why.`); }
      markPkg(meta, idir); markStep(st, 'done');
    }
    const st = stepFor(run, s, /database/);
    if (st?.prisma) {
      const pr = st.prisma;
      const url = env[pr.urlEnv] || pr.url;
      const dbFile = url && url.startsWith('file:') ? path.resolve(pr.dir, url.slice(5).replace(/^\/\//, '')) : null;
      if (dbFile && fs.existsSync(dbFile)) markStep(st, 'done', 'already exists');
      else {
        markStep(st, 'doing');
        const code = await runStep(run, tag, npm.cmd, [...npm.pre, 'exec', '--', 'prisma', ...(pr.hasMigrations ? ['migrate', 'deploy'] : ['db', 'push', '--skip-generate'])], { cwd: dir, env, shell: npm.shell });
        markStep(st, code === 0 ? 'done' : 'error');
        if (code !== 0) log(run, tag, 'Could not create the database. The app may still start, but pages that read data will fail.', 'err');
      }
    }
    const st2 = stepFor(run, s, /^Start/); markStep(st2, 'doing');
    s.child = proc(run, tag, npm.cmd, [...npm.pre, 'run', s.script], { cwd: dir, env, shell: npm.shell });
  } else if (s.kind === 'python') {
    const py = findPython(); if (!py) return fail('Python is not installed.');
    const venv = path.join(RUNS, meta.id, 'venv' + (s.dir ? '-' + s.dir.replace(/\W/g, '_') : ''));
    const vpy = IS_WIN ? path.join(venv, 'Scripts', 'python.exe') : path.join(venv, 'bin', 'python');
    const st = stepFor(run, s, /^Install Python/);
    const reqFile = path.join(dir, s.req);
    const hash = crypto.createHash('sha1').update(fs.readFileSync(reqFile)).digest('hex');
    const marker = path.join(venv, '.unvibe-req');
    if (fs.existsSync(vpy) && fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === hash) markStep(st, 'done', 'already installed');
    else {
      markStep(st, 'doing');
      if (!fs.existsSync(vpy)) { const c = await runStep(run, tag, py.cmd, [...py.pre, '-m', 'venv', venv], { cwd: dir, env }); if (c !== 0) { markStep(st, 'error'); return fail('Could not create a Python environment.'); } }
      const args = s.req === 'requirements.txt' ? ['-r', 'requirements.txt'] : ['.'];
      const extra = s.framework === 'FastAPI' && !/uvicorn/i.test(fs.readFileSync(reqFile, 'utf8')) ? ['uvicorn'] : [];
      const c = await runStep(run, tag, vpy, ['-m', 'pip', 'install', ...args, ...extra], { cwd: dir, env });
      if (run.status === 'stopping') return;
      if (c !== 0) { markStep(st, 'error'); return fail('pip install failed. The Output tab shows why.'); }
      fs.writeFileSync(marker, hash); markStep(st, 'done');
    }
    if (s.framework === 'Django') {
      const st3 = stepFor(run, s, /database/); markStep(st3, 'doing');
      const c = await runStep(run, tag, vpy, ['manage.py', 'migrate', '--noinput'], { cwd: dir, env });
      markStep(st3, c === 0 ? 'done' : 'error');
    }
    const st2 = stepFor(run, s, /^Start/); markStep(st2, 'doing');
    const args = s.framework === 'Django' ? ['manage.py', 'runserver', '127.0.0.1:8000']
      : s.framework === 'FastAPI' ? ['-m', 'uvicorn', `${(s.entry || 'main.py').replace(/\.py$/, '')}:app`, '--reload', '--port', '8000']
      : s.framework === 'Streamlit' ? ['-m', 'streamlit', 'run', s.entry || 'app.py', '--server.headless', 'true']
      : s.entry && /__main__/.test(fs.readFileSync(path.join(dir, s.entry), 'utf8')) ? [s.entry] : ['-m', 'flask', '--app', s.entry || 'app', 'run'];
    s.child = proc(run, tag, vpy, args, { cwd: dir, env });
  } else if (s.kind === 'php') {
    const php = findPhp(); if (!php) return fail('PHP is not installed.');
    Object.assign(env, phpEnv(php));
    if (env.PHPRC) log(run, tag, 'This PHP has no php.ini, so Unvibe turns on the extensions Laravel needs (openssl, pdo_sqlite, mbstring…) for this run.', 'cmd');
    const st = stepFor(run, s, /^Install PHP/);
    if (fs.existsSync(path.join(dir, 'vendor', 'autoload.php'))) markStep(st, 'done', 'already installed');
    else {
      markStep(st, 'doing');
      let composer = which('composer');
      if (!composer && !fs.existsSync(composerPhar())) {
        log(run, tag, 'Downloading Composer (PHP package manager) into Unvibe’s tools folder…', 'cmd');
        fs.mkdirSync(path.dirname(composerPhar()), { recursive: true });
        const r = await fetch('https://getcomposer.org/download/latest-stable/composer.phar');
        if (!r.ok) { markStep(st, 'error'); return fail('Could not download Composer.'); }
        fs.writeFileSync(composerPhar(), Buffer.from(await r.arrayBuffer()));
      }
      const [cmd, pre] = composer ? [composer, []] : [php, [composerPhar()]];
      const c = await runStep(run, tag, cmd, [...pre, 'install', '--no-interaction', '--prefer-dist', '--no-progress'], { cwd: dir, env, shell: IS_WIN && !!composer });
      if (run.status === 'stopping') return;
      if (c !== 0) { markStep(st, 'error'); return fail('composer install failed. Often a PHP extension is missing (the Output tab names it).'); }
      markStep(st, 'done');
    }
    const st3 = stepFor(run, s, /^Prepare/); markStep(st3, 'doing');
    const envFile = path.join(dir, '.env');
    if (!fs.existsSync(envFile) && fs.existsSync(path.join(dir, '.env.example'))) {
      let t = fs.readFileSync(path.join(dir, '.env.example'), 'utf8');
      // a local SQLite database, so the app runs without a MySQL server
      t = t.replace(/^DB_CONNECTION=.*$/m, 'DB_CONNECTION=sqlite').replace(/^(DB_(HOST|PORT|DATABASE|USERNAME|PASSWORD)=.*)$/gm, '# $1');
      fs.writeFileSync(envFile, t);
      log(run, tag, 'Created .env from .env.example (database: local SQLite file).', 'cmd');
    }
    // re-read: the app's own .env (just written) must win over example values from .env.example
    for (const k of Object.keys(processEnv(meta, s))) if (!(k in readJSON(path.join(DIRS.projects, meta.id, 'run-env.json'), {}))) delete env[k]; // .env now exists; let Laravel read it
    if (/^DB_CONNECTION=sqlite/m.test(fs.readFileSync(envFile, 'utf8'))) { const db = path.join(dir, 'database', 'database.sqlite'); if (!fs.existsSync(db)) { fs.mkdirSync(path.dirname(db), { recursive: true }); fs.writeFileSync(db, ''); } }
    if (!/^APP_KEY=\S+/m.test(fs.readFileSync(envFile, 'utf8'))) await runStep(run, tag, php, ['artisan', 'key:generate', '--force'], { cwd: dir, env });
    const mc = await runStep(run, tag, php, ['artisan', 'migrate', '--force'], { cwd: dir, env });
    markStep(st3, mc === 0 ? 'done' : 'error', mc === 0 ? null : 'migrations failed (see Output)');
    const st2 = stepFor(run, s, /^Start/); markStep(st2, 'doing');
    // Same as `php artisan serve`, but started directly: artisan serve drops PHPRC when it starts the PHP web server.
    const router = [path.join(dir, 'vendor', 'laravel', 'framework', 'src', 'Illuminate', 'Foundation', 'resources', 'server.php'), path.join(dir, 'server.php')].find((f) => fs.existsSync(f));
    s.child = router && fs.existsSync(path.join(dir, 'public'))
      ? proc(run, tag, php, ['-S', '127.0.0.1:8000', router], { cwd: path.join(dir, 'public'), env })
      : proc(run, tag, php, ['artisan', 'serve', '--host=127.0.0.1', '--port=8000'], { cwd: dir, env });
  } else if (s.kind === 'static') {
    const st2 = stepFor(run, s, /^Serve/); markStep(st2, 'doing');
    const srv = await staticServer(dir);
    s.server = true; s.url = `http://127.0.0.1:${srv.address().port}/`; s.status = 'running'; markStep(st2, 'done');
    staticServers.set(meta.id, srv);
    log(run, tag, `Serving ${dir} at ${s.url}`, 'cmd');
    return;
  }
  const child = s.child;
  s.pid = child.pid; livePids.add(child.pid); savePids();
  child.on('close', (code) => {
    livePids.delete(child.pid); savePids();
    if (s.status !== 'stopped') { s.status = run.status === 'stopping' ? 'stopped' : 'error'; if (s.status === 'error') s.error = `Stopped by itself (exit ${code}). The Output tab shows why.`; }
    log(run, tag, `process ended (exit ${code})`, 'cmd');
    // only a crash changes the run's status; Stop already set it
    if (['running', 'starting'].includes(run.status) && run.services.every((x) => ['stopped', 'error'].includes(x.status))) { run.status = 'error'; run.error ||= `${s.roleName} stopped by itself. The Output tab shows why.`; }
  });
  s.status = 'starting';
  // find its address: printed URLs first, then ports its processes listen on
  const t0 = Date.now(), seen = run.seq;
  while (Date.now() - t0 < 240_000 && child.exitCode == null && run.status !== 'stopping') {
    await new Promise((r) => setTimeout(r, 1500));
    const text = run.log.filter((l) => l.n > seen && l.svc === tag).map((l) => l.line).join('\n');
    const urls = [...text.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})[^\s'"]*/g)].map((m) => `http://127.0.0.1:${m[1]}/`);
    const ports = [...text.matchAll(/(?:port|PORT|listening on|running on)\D{0,12}?(\d{4,5})\b/g)].map((m) => `http://127.0.0.1:${m[1]}/`);
    let cand = [...new Set([...urls, ...ports])];
    if (!cand.length && Date.now() - t0 > 6000) cand = (await listeningPorts(child.pid)).map((p) => `http://127.0.0.1:${p}/`);
    for (const u of cand) {
      const ok = await responds(u);
      if (ok) { s.url = ok; s.status = 'running'; markStep(stepFor(run, s, /^Start/) || run.steps.find((x) => x.svc === s.key && /^Start/.test(x.label)), 'done'); log(run, tag, `Ready at ${ok}`, 'cmd'); return; }
    }
  }
  if (child.exitCode == null && run.status !== 'stopping') { s.status = 'running'; s.error = 'Started, but Unvibe couldn’t find its address.'; }
}
// Returns the address that answers (127.0.0.1, or "localhost" when the server only listens on IPv6), or null.
async function responds(url) {
  const tryOne = async (u) => { try { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 4000); const r = await fetch(u, { signal: ac.signal, redirect: 'manual' }); clearTimeout(t); await r.arrayBuffer().catch(() => {}); return true; } catch { return false; } };
  if (await tryOne(url)) return url;
  if (url.includes('127.0.0.1') && await tryOne(url.replace('127.0.0.1', '[::1]'))) return url.replace('127.0.0.1', 'localhost');
  return null;
}
async function listeningPorts(rootPid) {
  try {
    if (IS_WIN) {
      const ps = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress; "|||"; Get-NetTCPConnection -State Listen | Select-Object LocalPort,OwningProcess | ConvertTo-Json -Compress';
      const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
      const [a, b] = out.split('|||');
      const procs = JSON.parse(a), conns = [].concat(JSON.parse(b) || []);
      const tree = new Set([rootPid]); let grew = true;
      while (grew) { grew = false; for (const p of procs) if (tree.has(p.ParentProcessId) && !tree.has(p.ProcessId)) { tree.add(p.ProcessId); grew = true; } }
      return [...new Set(conns.filter((c) => tree.has(c.OwningProcess)).map((c) => c.LocalPort))].sort((x, y) => x - y);
    }
    const procs = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
    const tree = new Set([rootPid]); let grew = true;
    while (grew) { grew = false; for (const [p, pp] of procs) if (tree.has(pp) && !tree.has(p)) { tree.add(p); grew = true; } }
    const ls = execFileSync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpn'], { encoding: 'utf8' });
    const out = []; let pid = 0;
    for (const l of ls.split('\n')) { if (l[0] === 'p') pid = +l.slice(1); else if (l[0] === 'n' && tree.has(pid)) out.push(+l.split(':').pop()); }
    return [...new Set(out)];
  } catch { return []; }
}
function pkgChanged(meta, dir) {
  const m = readJSON(path.join(RUNS, meta.id, 'installed.json'), {});
  const st = ['package.json', 'package-lock.json'].map((f) => { try { return fs.statSync(path.join(dir, f)).mtimeMs; } catch { return 0; } }).join(':');
  return m[dir] && m[dir] !== st;
}
function markPkg(meta, dir) {
  const f = path.join(RUNS, meta.id, 'installed.json'); fs.mkdirSync(path.dirname(f), { recursive: true });
  const m = readJSON(f, {}); m[dir] = ['package.json', 'package-lock.json'].map((x) => { try { return fs.statSync(path.join(dir, x)).mtimeMs; } catch { return 0; } }).join(':'); writeJSON(f, m);
}

const staticServers = new Map();
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp4': 'video/mp4' };
function staticServer(root) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = path.join(root, path.normalize(rel));
      if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      if (!fs.existsSync(file) && !path.extname(file)) file += '.html';
      if (!fs.existsSync(file)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

// Every 10 s: does each part still answer? (A watcher like `node --watch` can outlive a crashed server.)
function watch(run) {
  clearInterval(run.health);
  const miss = new Map();
  run.health = setInterval(async () => {
    if (run.status !== 'running') return clearInterval(run.health);
    for (const s of run.services) {
      if (!s.url || !['running', 'not answering'].includes(s.status)) continue;
      const ok = await responds(s.url);
      if (ok) { if (s.status === 'not answering') { s.status = 'running'; s.error = null; log(run, s.name, 'Answering again.', 'cmd'); } miss.set(s.key, 0); continue; }
      miss.set(s.key, (miss.get(s.key) || 0) + 1);
      if (miss.get(s.key) >= 2 && s.status === 'running') { s.status = 'not answering'; s.error = 'Not answering. It probably crashed: the Output tab shows why. Fix the code (it may restart by itself) or press Restart.'; log(run, s.name, 'Stopped answering.', 'err'); }
    }
  }, 10_000);
}

export function stop(id) {
  const run = stateOf(id);
  clearInterval(run.health);
  if (run.status === 'stopped') return getRun(id);
  run.status = 'stopping';
  killTree(run.current);
  for (const s of run.services) { if (s.child) killTree(s.child); s.status = 'stopped'; }
  const srv = staticServers.get(id); if (srv) { srv.close(); staticServers.delete(id); }
  log(run, 'unvibe', 'Stopped.', 'cmd');
  run.status = 'stopped';
  return getRun(id);
}
export function stopAll() { for (const id of runs.keys()) try { stop(id); } catch {} }

// ---------------- API requests (the "Try it" panel) ----------------
export async function request(meta, { method = 'GET', path: p = '/', body, headers = {}, service } = {}) {
  const run = stateOf(meta.id);
  const live = run.services.filter((s) => s.status === 'running' && s.url);
  if (!live.length) throw new Error('Start the app first (Run).');
  const svc = live.find((s) => s.key === service) || live.find((s) => ['backend', 'fullstack'].includes(s.role)) || live[0];
  const url = new URL(p.startsWith('/') ? p : '/' + p, svc.url);
  if (url.origin !== new URL(svc.url).origin) throw new Error('Only requests to your own app are allowed.');
  const h = Object.fromEntries(Object.entries(headers || {}).filter(([k, v]) => k && v != null && /^[\w-]+$/.test(k)));
  if (body != null && body !== '' && !Object.keys(h).some((k) => k.toLowerCase() === 'content-type')) h['Content-Type'] = 'application/json';
  const t0 = Date.now();
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 30000);
  let r;
  try { r = await fetch(url, { method, headers: h, body: ['GET', 'HEAD'].includes(method) ? undefined : (typeof body === 'string' ? body : JSON.stringify(body ?? '')), signal: ac.signal, redirect: 'manual' }); }
  catch (e) { throw new Error(e.name === 'AbortError' ? 'No answer within 30 seconds.' : `Couldn’t reach your app: ${e.cause?.code || e.message}`); }
  finally { clearTimeout(timer); }
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  log(run, 'try it', `${method} ${url.pathname}${url.search} → ${r.status} (${Date.now() - t0} ms)`, 'cmd');
  return { status: r.status, statusText: r.statusText, ms: Date.now() - t0, url: url.href, service: svc.name,
    headers: Object.fromEntries([...r.headers].filter(([k]) => /content-type|location|set-cookie|cache-control|x-/.test(k))), body: text.slice(0, 200_000), json, truncated: text.length > 200_000 };
}
