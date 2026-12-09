// Find code projects on this computer, so the learner doesn't have to type a path.
//
// What it does and does not do:
//   - It only looks inside folders the learner approved: ticked from our suggestions, or chosen in the
//     operating system's own folder dialog. The page can never ask it to look anywhere else.
//   - It reads folder names and file names only (never file contents), a few levels deep, with hard limits
//     on time and number of folders. Nothing leaves this computer.
//   - Approved folders are remembered in <data>/local-roots.json.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HOME, readJSON, writeJSON } from './config.js';
import { SKIP_NAMES, SUGGESTED_FOLDERS, forbiddenRoot, isCodeFile, isInside, labelFor, looksLikeProject, markersIn, pretty } from './localfmt.js';

const FILE = path.join(HOME, 'local-roots.json');
const USER_HOME = os.homedir();
const MAX_DEPTH = 4, MAX_DIRS = 5000, MAX_RESULTS = 200, MAX_MS = 4000, MAX_FILES_COUNTED = 300;

const err = (status, message) => Object.assign(new Error(message), { status });
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const ls = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return null; } };

// Paths the server itself has offered or been given by the folder dialog. Only these can be approved.
const offered = new Set();
const key = (p) => path.resolve(p);
const offer = (p) => { offered.add(key(p)); return p; };

const approvedRoots = () => (readJSON(FILE, { roots: [] }).roots || []).filter((r) => typeof r === 'string' && isDir(r));
const labeled = (p) => ({ path: p, label: pretty(p, USER_HOME) });

export function roots() {
  const approved = approvedRoots();
  const have = new Set(approved.map(key));
  const suggested = SUGGESTED_FOLDERS.map((n) => path.join(USER_HOME, n))
    .filter((p) => isDir(p) && !have.has(key(p)) && !forbiddenRoot(p, USER_HOME, process.platform))
    .map((p) => labeled(offer(p)));
  return { approved: approved.map(labeled), suggested };
}

export function addRoot(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p) || !isDir(p)) throw err(400, 'That folder doesn’t exist.');
  if (!offered.has(key(p))) throw err(403, 'Choose that folder from the list or the folder dialog first.');
  if (forbiddenRoot(p, USER_HOME, process.platform)) throw err(400, 'That folder is too broad or is a system folder. Pick the folder your projects are in.');
  const cur = approvedRoots();
  if (cur.some((r) => isInside(p, r))) return roots(); // already covered by a folder you approved
  writeJSON(FILE, { roots: [...cur.filter((r) => !isInside(r, p)), path.resolve(p)] }); // a broader folder replaces narrower ones
  return roots();
}

export function removeRoot(p) {
  writeJSON(FILE, { roots: approvedRoots().filter((r) => key(r) !== key(String(p))) });
  return roots();
}

// Is this path inside a folder the learner approved, or one the server handed out?
export const allowed = (p) => typeof p === 'string' && path.isAbsolute(p) && (offered.has(key(p)) || approvedRoots().some((r) => isInside(key(p), r)));

// Looks at one folder: what kind of project, and whether there is code in it (bounded walk, names only).
export function inspect(dir) {
  const top = ls(dir);
  if (!top) throw err(400, 'Unvibe can’t open that folder. On a Mac, you may need to allow it in System Settings → Privacy & Security → Files and Folders.');
  const markers = markersIn(top.map((e) => e.name));
  let code = 0, seen = 0;
  const walk = (d, depth) => {
    const ents = d === dir ? top : ls(d); if (!ents) return;
    for (const e of ents) {
      if (++seen > 2000 || code >= MAX_FILES_COUNTED) return;
      if (e.isDirectory()) { if (depth < 3 && !e.name.startsWith('.') && !SKIP_NAMES.has(e.name)) walk(path.join(d, e.name), depth + 1); }
      else if (e.isFile() && isCodeFile(e.name)) code++;
    }
  };
  walk(dir, 0);
  const direct = top.filter((e) => e.isFile() && isCodeFile(e.name)).length;
  let mtime = 0; try { mtime = fs.statSync(dir).mtimeMs; } catch {}
  return {
    path: dir, name: path.basename(dir), shown: pretty(dir, USER_HOME), markers, codeFiles: code, hasCode: code > 0,
    isProject: looksLikeProject(markers, direct), label: labelFor(markers, code), modified: mtime,
  };
}

// Walks the approved folders (or the ones given) looking for projects. Does not walk into a project it found.
export function find(rootList) {
  const start = Date.now(), out = [], visited = { n: 0 }, blocked = [];
  let truncated = false;
  const mine = key(HOME);
  const visit = (dir, depth) => {
    if (out.length >= MAX_RESULTS || visited.n >= MAX_DIRS || Date.now() - start > MAX_MS) { truncated = true; return; }
    visited.n++;
    const ents = ls(dir); if (!ents) { if (depth === 0) blocked.push(pretty(dir, USER_HOME)); return; }
    const markers = markersIn(ents.map((e) => e.name));
    const direct = ents.filter((e) => e.isFile() && isCodeFile(e.name)).length;
    if (looksLikeProject(markers, depth > 0 ? direct : 0)) { out.push(inspect(dir)); return; } // a chosen folder that is itself a project is one result
    if (depth >= MAX_DEPTH) return;
    for (const e of ents) {
      if (!e.isDirectory() || e.name.startsWith('.') || SKIP_NAMES.has(e.name)) continue;
      const sub = path.join(dir, e.name);
      if (key(sub) === mine) continue; // Unvibe's own data folder
      visit(sub, depth + 1);
      if (truncated) return;
    }
  };
  for (const r of rootList) { const p = path.resolve(r); if (isDir(p)) { offer(p); visit(p, 0); } if (truncated) break; }
  for (const p of out) offer(p.path);
  out.sort((a, b) => b.modified - a.modified);
  return { projects: out, truncated, blocked, ms: Date.now() - start };
}

export function findApproved() {
  const r = approvedRoots();
  if (!r.length) throw err(400, 'Choose a folder to look in first.');
  return find(r);
}

// Tells the page what's in a folder the learner just chose: a project, or a folder with projects inside.
export function describe(dir) {
  const info = inspect(dir);
  if (info.isProject) return { ...info, inside: [], truncated: false, tooBroad: false };
  if (forbiddenRoot(dir, USER_HOME, process.platform)) return { ...info, inside: [], truncated: false, tooBroad: true };
  const f = find([dir]);
  return { ...info, inside: f.projects, truncated: f.truncated, tooBroad: false };
}

// ---- the operating system's own folder dialog ----
let dialogOpen = false;
function runDialog() {
  const prompt = 'Choose your project folder';
  let cmd, args;
  if (process.platform === 'darwin') { cmd = 'osascript'; args = ['-e', `POSIX path of (choose folder with prompt "${prompt}")`]; }
  else if (process.platform === 'win32') {
    cmd = 'powershell';
    args = ['-NoProfile', '-STA', '-Command', `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = '${prompt}'; if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }`];
  } else { cmd = 'zenity'; args = ['--file-selection', '--directory', `--title=${prompt}`]; }
  return new Promise((resolve) => {
    // Cancelling is not an error: osascript says "User canceled", zenity/kdialog exit quietly. Anything else on stderr is a real failure.
    const done = (e, stdout, stderr) => {
      if (e) {
        if (e.code === 'ENOENT') return resolve('unavailable');
        return resolve(String(stderr || '').trim() && !/cancel/i.test(String(stderr)) ? 'failed' : null);
      }
      resolve(String(stdout).trim());
    };
    execFile(cmd, args, { timeout: 5 * 60_000, windowsHide: false, maxBuffer: 1 << 16 }, (e, stdout, stderr) => {
      if (e && e.code === 'ENOENT' && cmd === 'zenity') return execFile('kdialog', ['--getexistingdirectory', USER_HOME, '--title', prompt], { timeout: 5 * 60_000 }, done);
      done(e, stdout, stderr);
    });
  });
}

export async function browse() {
  // Tests and demos set this to skip the real dialog. Environment only; the page cannot set it.
  const fake = process.env.UNVIBE_FAKE_BROWSE;
  if (dialogOpen) throw err(409, 'A folder window is already open. Look for it behind this one.');
  dialogOpen = true;
  let chosen;
  try { chosen = fake !== undefined ? fake : await runDialog(); } finally { dialogOpen = false; }
  if (chosen === 'unavailable') throw err(501, 'Unvibe couldn’t open a folder window on this computer. Paste the folder path instead.');
  if (chosen === 'failed') throw err(500, 'The folder window didn’t open properly. Paste the folder path instead.');
  if (!chosen) return { cancelled: true };
  const p = path.resolve(chosen.replace(/[\\/]+$/, '') || chosen);
  if (!path.isAbsolute(p) || !isDir(p)) throw err(400, 'That folder doesn’t exist.');
  offer(p);
  return { cancelled: false, folder: describe(p) };
}
