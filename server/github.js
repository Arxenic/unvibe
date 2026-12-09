// Connect GitHub so the learner can pick their own repos (public or private) instead of pasting a URL.
//
// Two ways in, tried in this order:
//   1. a token the learner pasted (saved in <data>/github.json, owner-only file, never sent to the page,
//      never logged, never put in a command line or a repo's .git/config)
//   2. the GitHub CLI login the learner already has (`gh`); Unvibe never sees that token
//
// Cloning private repos already worked through `gh`; with a pasted token, scan.js hands it to git through
// environment variables (see githubfmt.gitTokenEnv).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { HOME, readJSON } from './config.js';
import { filterRepos, looksLikeToken, shapeRepos } from './githubfmt.js';

const FILE = path.join(HOME, 'github.json');
// Environment-only on purpose (tests point it at a fake server). The settings endpoint cannot change it.
const API = (process.env.UNVIBE_GITHUB_API || 'https://api.github.com').replace(/\/+$/, '');
const PAGES = 3, PER_PAGE = 100; // up to 300 repos, newest activity first

// The token is never in a file other users can read, not even briefly: the temporary file is created owner-only
// ('wx' fails instead of reusing an old file that may have wider permissions), then renamed into place.
function writePrivate(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  try { fs.unlinkSync(tmp); } catch {} // an old temp file may have wider permissions; never reuse it
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600, flag: 'wx' });
  try { fs.chmodSync(tmp, 0o600); } catch {} // Windows has no such mode; harmless there
  fs.renameSync(tmp, file);
}

const saved = () => readJSON(FILE, null);
export function tokenForGit() { const s = saved(); return s?.token && looksLikeToken(s.token) ? s.token : null; }

const err = (status, message) => Object.assign(new Error(message), { status });

async function api(pathAndQuery, token) {
  let r;
  try {
    r = await fetch(API + pathAndQuery, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'unvibe' },
      signal: AbortSignal.timeout(20_000), redirect: 'error',
    });
  } catch { throw err(502, 'Couldn’t reach GitHub. Check your internet connection.'); }
  if (r.status === 401) throw err(400, 'GitHub rejected that token. Check that you copied all of it, and that it hasn’t expired.');
  if (r.status === 403 || r.status === 429) throw err(429, 'GitHub is limiting requests right now, or this token needs approval from your organization. Try again in a minute.');
  if (!r.ok) throw err(502, `GitHub answered ${r.status}.`);
  return r.json();
}

// ---- GitHub CLI (`gh`) ----
// Not cached for the whole run: someone who signs in to `gh` after Unvibe started should be picked up.
function gh(args, timeout = 20_000) {
  return new Promise((resolve) => {
    execFile('gh', args, { timeout, windowsHide: true, maxBuffer: 16 << 20, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } },
      (e, stdout) => resolve(e ? null : String(stdout)));
  });
}
let ghCache = { t: 0, v: null };
async function ghLogin() {
  if (Date.now() - ghCache.t < 30_000) return ghCache.v;
  const out = await gh(['api', 'user', '--jq', '.login']);
  const v = out && /^[A-Za-z0-9-]{1,39}$/.test(out.trim()) ? out.trim() : null;
  ghCache = { t: Date.now(), v };
  return v;
}

// ---- public functions ----
export async function status() {
  const s = saved();
  if (s?.token) return { connected: true, source: 'token', login: s.login || null };
  const login = await ghLogin();
  return login ? { connected: true, source: 'gh', login } : { connected: false, source: null, login: null };
}

export async function connect(token) {
  token = String(token || '').trim();
  if (!looksLikeToken(token)) throw err(400, 'That doesn’t look like a GitHub token. Paste the whole thing, with no spaces.');
  const me = await api('/user', token);
  if (!me?.login) throw err(502, 'GitHub didn’t say who this token belongs to.');
  writePrivate(FILE, { token, login: String(me.login).slice(0, 39), savedAt: new Date().toISOString() });
  repoCache = { t: 0, key: '', rows: [] };
  return { connected: true, source: 'token', login: me.login };
}

export function disconnect() {
  try { fs.rmSync(FILE, { force: true }); } catch {}
  repoCache = { t: 0, key: '', rows: [] };
  ghCache = { t: 0, v: null };
  return { ok: true };
}

let repoCache = { t: 0, key: '', rows: [] };
async function fetchPage(n, source, token) {
  const q = `/user/repos?per_page=${PER_PAGE}&page=${n}&sort=pushed&affiliation=owner,collaborator,organization_member`;
  if (source === 'token') return api(q, token);
  const out = await gh(['api', q.slice(1)], 30_000);
  if (out == null) throw err(502, 'The GitHub CLI couldn’t list your repos. Run "gh auth status" to check it.');
  try { return JSON.parse(out); } catch { throw err(502, 'The GitHub CLI gave an answer Unvibe couldn’t read.'); }
}

export async function listRepos({ q = '', refresh = false } = {}) {
  const st = await status();
  if (!st.connected) throw err(401, 'Connect GitHub first.');
  const key = `${st.source}:${st.login}`;
  if (!refresh && repoCache.key === key && Date.now() - repoCache.t < 60_000) return { login: st.login, source: st.source, repos: filterRepos(repoCache.rows, q) };
  const token = st.source === 'token' ? saved().token : null;
  const rows = [];
  for (let n = 1; n <= PAGES; n++) {
    const page = await fetchPage(n, st.source, token);
    rows.push(...shapeRepos(page));
    if (!Array.isArray(page) || page.length < PER_PAGE) break;
  }
  repoCache = { t: Date.now(), key, rows };
  return { login: st.login, source: st.source, repos: filterRepos(rows, q) };
}
