// Updates this copy of Unvibe in place, then restarts it, so the learner never has to stop anything or use a terminal.
//
//   installer / zip copy:  download the exact commit GitHub told us about, check it really is Unvibe, copy its files over
//                          this copy (with a backup, restored if anything goes wrong), then restart.
//   git checkout on main:  fetch, then fast-forward to exactly the announced commit, only when there is nothing of the
//                          person's own to lose.
//
// Projects, settings and keys live in the data folder. The data folder is never copied over or deleted, even when it sits
// inside the app folder, and an update is refused if the data folder IS the app folder.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isSha } from './updatefmt.js';

const MAX_BYTES = 80 * 1024 * 1024;
const KEEP = new Set(['.git', 'node_modules', '.unvibe-build.json']);   // never copied over, never deleted
const err = (message) => Object.assign(new Error(message), { status: 409 });

const run = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  execFile(cmd, args, { timeout: 60_000, windowsHide: true, maxBuffer: 4_000_000, ...opts }, (e, stdout, stderr) => (e ? reject(Object.assign(e, { stderr })) : resolve(stdout)));
});

function walk(dir, rel = '', skip = []) {
  const out = [];
  let list = [];
  try { list = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return out; }
  for (const e of list) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (!rel && KEEP.has(e.name)) continue;
    if (skip.some((x) => path.resolve(x) === path.resolve(dir, r))) continue;      // e.g. the data folder, when it lives inside the app folder
    if (e.isDirectory()) out.push(...walk(dir, r, skip));
    else if (e.isFile()) out.push(r);
  }
  return out;
}
// After removing a file, also remove the folders it leaves empty (never the app folder itself).
const pruneEmpty = (root, rel) => {
  for (let d = path.dirname(rel); d && d !== '.'; d = path.dirname(d)) { try { fs.rmdirSync(path.join(root, d)); } catch { return; } }
};
const copyFile = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
const tarBin = () => {
  if (process.platform === 'win32') { const t = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'); if (fs.existsSync(t)) return t; }
  return 'tar';
};

// The unpacked download must be a real Unvibe before a single file is replaced.
function findRoot(dir) {
  const kids = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
  const root = kids.length === 1 ? path.join(dir, kids[0].name) : null;
  if (!root) throw err('The download was not what Unvibe expected, so nothing was changed.');
  let ok = false;
  try { ok = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).name === 'unvibe'; } catch {}
  for (const f of ['bin/unvibe.js', 'server/index.js', 'web/index.html']) ok = ok && fs.existsSync(path.join(root, f));
  if (!ok) throw err('The download was not what Unvibe expected, so nothing was changed.');
  return root;
}

export async function updateFiles({ appDir, sha, repo, workDir, protect = [], fetchFn = (...a) => fetch(...a), tarballUrl = `https://codeload.github.com/${repo}/tar.gz/${sha}`, extract = (file, dest) => run(tarBin(), ['-xzf', file, '-C', dest]) }) {
  if (!isSha(sha)) throw err('No update to install.');
  if (protect.some((x) => path.resolve(x) === path.resolve(appDir))) throw err('Unvibe keeps your projects and settings in the same folder as the app, so it can\'t safely replace its files by itself. Update it by hand instead.');
  if (fs.existsSync(path.join(workDir, 'old'))) {                                          // a backup left by an update that could not be undone: never delete it
    try { fs.renameSync(workDir, `${workDir}-saved-${Date.now()}`); }
    catch { throw err(`A previous update left a backup of the old version in ${path.join(workDir, 'old')} and it could not be moved aside, so nothing was changed. Please move or copy that folder somewhere safe and try again.`); }
  }
  fs.rmSync(workDir, { recursive: true, force: true });
  const unpack = path.join(workDir, 'new'), backup = path.join(workDir, 'old'), tgz = path.join(workDir, 'update.tar.gz');
  fs.mkdirSync(unpack, { recursive: true });
  let touched = false, keepWork = false;
  const skip = [workDir, ...protect];
  const oldFiles = walk(appDir, '', skip);
  try {
    const r = await fetchFn(tarballUrl, { headers: { 'User-Agent': 'unvibe' }, signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw err('Could not download the update right now. Try again in a moment.');
    if (Number(r.headers?.get?.('content-length')) > MAX_BYTES) throw err('The download was not what Unvibe expected, so nothing was changed.');
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > MAX_BYTES) throw err('The download was not what Unvibe expected, so nothing was changed.');
    fs.writeFileSync(tgz, buf);
    try { await extract(tgz, unpack); } catch { throw err('Could not unpack the update, so nothing was changed.'); }
    const root = findRoot(unpack);
    const newFiles = walk(root);
    try { for (const f of oldFiles) copyFile(path.join(appDir, f), path.join(backup, f)); }   // keep the old version until we know it worked
    catch { throw err('Could not make a safety copy of the current version (is the disk full?), so nothing was changed.'); }
    touched = true;
    for (const f of newFiles) copyFile(path.join(root, f), path.join(appDir, f));
    const keep = new Set(newFiles);
    for (const f of oldFiles) if (!keep.has(f)) { fs.rmSync(path.join(appDir, f), { force: true }); pruneEmpty(appDir, f); }   // files the new version no longer has
    fs.writeFileSync(path.join(appDir, '.unvibe-build.json'), JSON.stringify({ sha, channel: 'installer' }));
    return { files: newFiles.length };
  } catch (e) {
    if (touched) {                                                                         // put the old version back, as much as possible
      let failed = 0;
      const attempt = (fn) => { try { fn(); } catch { failed++; } };                       // one stubborn file must not stop the rest
      for (const f of walk(appDir, '', skip)) if (!oldFiles.includes(f)) attempt(() => fs.rmSync(path.join(appDir, f), { force: true }));
      for (const f of oldFiles) attempt(() => copyFile(path.join(backup, f), path.join(appDir, f)));
      if (failed) { keepWork = true; throw err(`The update could not be finished, and ${failed} file${failed === 1 ? '' : 's'} could not be put back. A full copy of the previous version is saved in ${backup}. Please copy it over the app folder, or install Unvibe again.`); }
      throw err('The update could not be finished, so Unvibe was put back as it was. Please try again.');
    }
    throw e;
  } finally { if (!keepWork) fs.rmSync(workDir, { recursive: true, force: true }); }
}

export async function updateGit({ appDir, sha }) {
  if (!isSha(sha)) throw err('No update to install.');
  const git = (args) => run('git', ['-C', appDir, ...args]);
  try { await git(['--version']); } catch { throw err('Git is not available here.'); }
  const dirty = (await git(['status', '--porcelain', '--untracked-files=no'])).trim();
  if (dirty) throw err('This folder has changes of your own that an update could overwrite. Commit or stash them first.');
  const branch = (await git(['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
  if (branch !== 'main' && branch !== 'HEAD') throw err(`This folder is on the branch "${branch}", not main, so Unvibe won't move it. Switch to main to update.`);
  const head = async () => (await git(['rev-parse', 'HEAD'])).trim();
  const before = await head();
  try { await git(['fetch', '--quiet']); }
  catch (e) { throw err('Git could not reach the server: ' + String(e.stderr || e.message).trim().split(/\r?\n/)[0].slice(0, 160)); }
  // Update to exactly the version we told the learner about, not to whatever this folder happens to follow.
  try { await git(['cat-file', '-e', `${sha}^{commit}`]); }
  catch { throw err('This folder follows a different copy of Unvibe than the official one, so it can\'t be updated from here.'); }
  try { await git(['merge', '--ff-only', sha]); }
  catch (e) { throw err('Git could not update this folder by itself: ' + String(e.stderr || e.message).trim().split(/\r?\n/)[0].slice(0, 160)); }
  if ((await head()) === before) throw err('Nothing new came in. This folder is already at, or ahead of, that version.');
  return {};
}

// Start a fresh Unvibe a moment after this one stops (so the port is free), on the same port, with the same options.
export function restartArgs(argv, port) {
  const args = argv.slice(1).filter((a, i, all) => a !== '--port' && all[i - 1] !== '--port' && a !== '--no-open');
  return [...args, '--port', String(port), '--no-open'];
}
export function restartSelf({ port, argv = process.argv, execPath = process.execPath, pid = process.pid } = {}) {
  // wait until this process is really gone (its port is free), then start the new copy
  const code = "const [a,pid]=JSON.parse(process.argv[1]);const t=Date.now();const go=()=>require('node:child_process').spawn(process.execPath,a,{detached:true,stdio:'ignore',windowsHide:true}).unref();"
    + "const w=()=>{let alive=true;try{process.kill(pid,0)}catch{alive=false}if(!alive||Date.now()-t>15000)setTimeout(go,300);else setTimeout(w,200)};w()";
  spawn(execPath, ['-e', code, JSON.stringify([restartArgs(argv, port), pid])], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
