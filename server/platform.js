// Small, testable answers to "how does this work on Windows / macOS / Linux?".
// Rule for this file: the pure helpers take `platform`, `env`, `exists`… as arguments so tests can ask
// "what would happen on a Mac?" from any computer. Only the last few functions touch the real machine.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const fileExists = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const dirExists = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// npm ships inside Node, but in a different place per platform:
//   Windows zip:                 <node dir>\node_modules\npm\bin\npm-cli.js
//   macOS/Linux (tarball, brew): <node dir>/../lib/node_modules/npm/bin/npm-cli.js
export function npmCliCandidates(execPath, platform = process.platform) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const dir = p.dirname(execPath);
  const win = p.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const posix = p.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
  return platform === 'win32' ? [win, posix] : [posix, win];
}
export function npmCli(execPath = process.execPath, platform = process.platform, exists = fileExists) {
  return npmCliCandidates(execPath, platform).find((c) => exists(c)) || null;
}

// Apps opened from Finder, the Dock or a unvibe:// link start with a bare PATH (/usr/bin:/bin:/usr/sbin:/sbin),
// not the one Terminal has. Then `claude`, `codex`, `gh`, Homebrew's git and even `node` (which npm scripts call)
// are "not installed". These are the usual places they live on a Mac.
export function macExtraDirs(execPath, home) {
  return [
    path.posix.dirname(execPath),              // the Node running Unvibe, so npm scripts find `node`
    '/opt/homebrew/bin', '/opt/homebrew/sbin', // Homebrew on Apple Silicon
    '/usr/local/bin',                          // Homebrew on Intel, the official Node installer, many tools
    path.posix.join(home, '.local', 'bin'),    // Claude Code's own installer
    path.posix.join(home, '.claude', 'local'),
    path.posix.join(home, '.npm-global', 'bin'),
    path.posix.join(home, '.volta', 'bin'),
    path.posix.join(home, '.bun', 'bin'),
  ];
}
export const looksBare = (pathStr) => !String(pathStr || '').split(':').some((d) => d === '/usr/local/bin' || d === '/opt/homebrew/bin');

// New PATH = places that exist but are missing (in front, so Homebrew's git beats Apple's stub in /usr/bin),
// then what the login shell knows, then what we already had. Nothing already there is reordered or lost.
export function mergePath({ current = '', shellPath = '', extras = [], exists = dirExists } = {}) {
  const have = new Set(String(current).split(':').filter(Boolean));
  const missing = extras.filter((d) => !have.has(d) && exists(d));
  const out = [];
  for (const d of [...missing, ...String(shellPath).split(':'), ...String(current).split(':')]) if (d && !out.includes(d)) out.push(d);
  return out.join(':');
}

// Apple puts stand-ins for git, python3, make… in /usr/bin. Without the Command Line Tools, running one opens
// an "install developer tools" window instead of failing. Treat those as missing so nothing pops up uninvited.
const SHIMS = new Set(['git', 'python3', 'python', 'pip3', 'make', 'clang', 'gcc', 'cc']);
export function isMacShim(resolved, { platform = process.platform, toolsInstalled } = {}) {
  if (platform !== 'darwin' || !resolved) return false;
  if (path.posix.dirname(resolved) !== '/usr/bin' || !SHIMS.has(path.posix.basename(resolved))) return false;
  return !(typeof toolsInstalled === 'function' ? toolsInstalled() : toolsInstalled);
}

// ---------- the real machine ----------
let clt;
export function macDevToolsInstalled() {
  if (clt !== undefined) return clt;
  try { execFileSync('/usr/bin/xcode-select', ['-p'], { stdio: 'ignore', timeout: 5000 }); clt = true; } catch { clt = false; }
  return clt;
}
function whichFirst(name) {
  for (const d of String(process.env.PATH || '').split(path.delimiter)) {
    if (!d) continue;
    const f = path.join(d, name);
    if (fileExists(f)) return f;
  }
  return null;
}
// Would running `name` open Apple's "install developer tools" window? (Only ever true on a Mac.)
export function blockedByMacShim(name) {
  if (process.platform !== 'darwin') return false;
  return isMacShim(whichFirst(name), { toolsInstalled: macDevToolsInstalled });
}

// What PATH a Terminal window would have. Only asked when ours looks bare; gives up after 4 seconds.
function loginShellPath() {
  const sh = process.env.SHELL && fs.existsSync(process.env.SHELL) ? process.env.SHELL : '/bin/zsh';
  try {
    const out = execFileSync(sh, ['-ilc', 'printf "\\n__UNVIBE_PATH__%s__UNVIBE_PATH__\\n" "$PATH"'], { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] });
    return /__UNVIBE_PATH__(.*?)__UNVIBE_PATH__/.exec(out)?.[1] || '';
  } catch { return ''; }
}

// Called once at start-up (bin/unvibe.js). Does nothing on Windows or Linux.
export function fixMacPath() {
  if (process.platform !== 'darwin') return;
  const current = process.env.PATH || '';
  const shellPath = looksBare(current) ? loginShellPath() : '';
  process.env.PATH = mergePath({ current, shellPath, extras: macExtraDirs(process.execPath, os.homedir()) });
}
