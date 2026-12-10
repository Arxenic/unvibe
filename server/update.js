// "Is there a newer Unvibe?" Once a day, in the background, ask GitHub whether the installed version is behind main.
//
// What it does and does not do:
//   - One small request to api.github.com (two, when an update exists). It sends no account, no token, no path,
//     no project name and no identifier: only the commit ID of the installed copy, which is public.
//   - It never blocks start-up or the page. Offline, rate-limited or unknown version: it stays silent.
//   - Checking never downloads or changes anything. Installing happens only when the learner presses "Update now" (see selfupdate.js).
//   - Off with the switch in Settings, or with UNVIBE_NO_UPDATE_CHECK=1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME, loadSettings, readJSON, writeJSON } from './config.js';
import { updateFiles, updateGit, restartSelf } from './selfupdate.js';
import { DAY_MS, due, howTo, isSha, parseRepo, summarize, visible } from './updatefmt.js';

const APP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const readText = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/^﻿/, '').trim(); } catch { return null; } };

// Which commit is this copy? Written by the installer; or read straight from a git checkout (git itself is not needed).
export function installedBuild(appDir = APP_DIR) {
  const stamp = (() => { try { return JSON.parse(readText(path.join(appDir, '.unvibe-build.json'))); } catch { return null; } })();
  if (stamp && isSha(stamp.sha)) return { sha: stamp.sha, kind: 'installer' };
  const sha = gitHead(appDir);
  return sha ? { sha, kind: 'git' } : null;
}

function gitHead(appDir) {
  let gitDir = path.join(appDir, '.git');
  try {
    if (fs.statSync(gitDir).isFile()) {                      // worktree or submodule: ".git" is a file pointing at the real folder
      const m = (readText(gitDir) || '').match(/^gitdir:\s*(.+)$/m);
      if (!m) return null;
      gitDir = path.resolve(appDir, m[1].trim());
    }
  } catch { return null; }
  const head = readText(path.join(gitDir, 'HEAD'));
  if (!head) return null;
  if (isSha(head)) return head;                              // detached
  const ref = head.match(/^ref:\s*(\S+)$/)?.[1];
  if (!ref || ref.includes('..')) return null;
  const common = (() => { const c = readText(path.join(gitDir, 'commondir')); return c ? path.resolve(gitDir, c) : gitDir; })();
  for (const dir of [gitDir, common]) {
    const v = readText(path.join(dir, ref));
    if (isSha(v)) return v;
  }
  const packed = readText(path.join(common, 'packed-refs')) || '';
  for (const line of packed.split(/\r?\n/)) {
    const [sha, name] = line.split(' ');
    if (name === ref && isSha(sha)) return sha;
  }
  return null;
}

const repoOf = () => {
  if (process.env.UNVIBE_UPDATE_REPO && /^[\w.-]+\/[\w.-]+$/.test(process.env.UNVIBE_UPDATE_REPO)) return process.env.UNVIBE_UPDATE_REPO;
  try { return parseRepo(JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')).repository?.url); } catch { return null; }
};
const tarballBaseEnv = () => (/^https?:\/\//.test(process.env.UNVIBE_UPDATE_TARBALL || '') ? process.env.UNVIBE_UPDATE_TARBALL.replace(/\/$/, '') : null);   // tests and demos only
const apiBase = () => (/^https?:\/\//.test(process.env.UNVIBE_UPDATE_API || '') ? process.env.UNVIBE_UPDATE_API.replace(/\/$/, '') : 'https://api.github.com');

export function createUpdater({
  appDir = APP_DIR, file = path.join(HOME, 'update-check.json'), fetchFn = (...a) => fetch(...a),
  now = () => Date.now(), enabled = () => loadSettings().updateCheck !== false && process.env.UNVIBE_NO_UPDATE_CHECK !== '1',
  repo = repoOf(), base = apiBase(), platform = process.platform, log = () => {},
  work = path.join(HOME, 'update-tmp'), tarballBase = tarballBaseEnv(), doFiles = updateFiles, doGit = updateGit,
} = {}) {
  const read = () => readJSON(file, {}) || {};
  const save = (patch) => { const next = { ...read(), ...patch }; try { writeJSON(file, next); } catch {} return next; };
  let inflight = null;

  async function get(url) {
    const r = await fetchFn(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'unvibe', 'X-GitHub-Api-Version': '2022-11-28' }, signal: AbortSignal.timeout(3000) });
    return r;
  }

  async function run() {
    const t = now(), build = installedBuild(appDir);
    if (!build || !repo) return;                                       // unknown version: say nothing
    try {
      const c = await get(`${base}/repos/${repo}/compare/${build.sha}...main?per_page=1`);
      if (c.status === 403 || c.status === 429) return void save({ backoffUntil: t + DAY_MS });   // rate limited: try tomorrow
      if (c.status === 404 || c.status === 422) return void save({ checkedAt: t, installedSha: build.sha, result: null, unknown: true });   // not a commit of this project (a fork, a local commit)
      if (!c.ok) return;                                               // GitHub having a bad moment: keep what we knew, retry later
      const cmp = await c.json();
      let result = null;
      if (['ahead', 'diverged'].includes(cmp.status) && cmp.ahead_by > 0) {
        const r = await get(`${base}/repos/${repo}/commits?sha=main&per_page=${Math.min(30, Math.max(5, cmp.ahead_by))}`);
        if (r.status === 403 || r.status === 429) return void save({ backoffUntil: t + DAY_MS });   // keep what we knew, wait a day
        if (!r.ok) return;
        result = summarize(cmp, await r.json());
      }
      save({ checkedAt: t, backoffUntil: 0, installedSha: build.sha, result, unknown: false });
    } catch (e) { log('update check failed: ' + (e.message || e)); }   // offline, timeout, bad JSON
  }

  // Do a check now (if one is due, or force). Never throws, never runs two at once.
  function check({ force = false } = {}) {
    if (!enabled()) return Promise.resolve();
    const s = read();
    if (s.backoffUntil && now() < s.backoffUntil) return Promise.resolve();      // rate limited: nobody asks again until tomorrow
    if (!force && !due(s, now()) && s.installedSha === installedBuild(appDir)?.sha) return Promise.resolve();
    return (inflight ||= run().finally(() => { inflight = null; }));
  }

  // What the page needs. Reads only what is already on disk, so it is instant and works offline.
  function status() {
    const on = enabled(), build = installedBuild(appDir), s = read();
    const out = { enabled: on, known: !!build, comparable: !(s.unknown && s.installedSha === build?.sha), kind: build?.kind || null, checkedAt: s.checkedAt || null, available: false };
    if (!on || !build || s.installedSha !== build.sha || !s.result) return out;
    const r = s.result;
    return {
      ...out, available: visible(r, s.dismissedSha), pending: true, behind: r.behind, titles: r.titles, more: r.more, date: r.date, diverged: r.diverged,
      latest: r.latest, how: howTo(build.kind, platform), canApply: true,
      url: repo && isSha(build.sha) ? `https://github.com/${repo}/compare/${build.sha}...main` : null,
    };
  }

  // Install the update we already know about and say it is done (the caller restarts Unvibe). Never two at once.
  let applying = false;
  async function apply() {
    const build = installedBuild(appDir), s = read();
    if (!enabled() || !build || s.installedSha !== build.sha || !s.result) throw Object.assign(new Error('No update to install.'), { status: 409 });
    if (applying) throw Object.assign(new Error('An update is already being installed.'), { status: 409 });
    applying = true;
    try {
      if (build.kind === 'git') await doGit({ appDir, sha: s.result.latest });
      else await doFiles({ appDir, sha: s.result.latest, repo, workDir: work, protect: [HOME], ...(tarballBase ? { tarballUrl: `${tarballBase}/${s.result.latest}` } : {}) });
      save({ result: null, installedSha: null, dismissedSha: null });   // forget: the restarted Unvibe will look again
      return { ok: true };
    } finally { applying = false; }
  }

  function dismiss(sha) { if (isSha(sha)) save({ dismissedSha: sha }); return status(); }

  return { check, status, dismiss, apply, installedBuild: () => installedBuild(appDir) };
}

export const updater = createUpdater();
export { restartSelf };

// Called once when Unvibe starts: say what we already know, then look again in the background (and every few hours
// while Unvibe stays open; check() itself only goes to the network once a day).
export function startBackground(u = updater, print = console.log) {
  let said = null;
  const say = () => {
    const s = u.status();
    if (s.available && s.latest !== said) { said = s.latest; print(`Update available: ${s.behind} new change${s.behind === 1 ? '' : 's'}. Open Unvibe and click "Update now" at the top.`); }
  };
  say();
  const first = setTimeout(() => u.check().then(say), 3000); first.unref();
  const again = setInterval(() => u.check().then(say), 6 * 3600 * 1000); again.unref();
}
