#!/usr/bin/env node
// Unvibe: learn the app your AI built.
//   node bin/unvibe.js        start (or, if already running, just open the browser)
//   --port 4317               pick a port
//   --home <dir>              where Unvibe stores data (default ~/.unvibe)
//   --no-open                 don't open the browser
//   --log                     write output to <home>/unvibe.log (used by the desktop launcher)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fixMacPath } from '../server/platform.js';

// Opened from Finder, the Dock or a unvibe:// link, a Mac gives apps a bare PATH; borrow Terminal's so Claude,
// ChatGPT, git and npm are found. (No-op on Windows and Linux.)
fixMacPath();

const arg = (n) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : null; };
const port = Number(arg('--port')) || 4317;
const wantOpen = !process.argv.includes('--no-open');

function openBrowser(url) {
  if (!wantOpen) return;
  const p = process.platform;
  const [cmd, args] = p === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : p === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); } catch {}
}

// Already running? Then just bring it up in the browser.
try {
  const r = await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(1500) });
  const j = await r.json();
  if (j.app === 'unvibe') { openBrowser(`http://127.0.0.1:${port}/`); process.exit(0); }
} catch {}

const { start } = await import('../server/index.js');
const { HOME } = await import('../server/config.js');

if (process.argv.includes('--log')) {
  const log = fs.createWriteStream(path.join(HOME, 'unvibe.log'), { flags: 'a' });
  const w = (s) => log.write(`[${new Date().toISOString()}] ${s}\n`);
  console.log = (...a) => w(a.join(' '));
  console.error = (...a) => w('ERROR ' + a.join(' '));
  process.on('uncaughtException', (e) => w('CRASH ' + (e.stack || e)));
}

const { url } = await start({ port });
console.log(`\n  Unvibe is running at ${url}\n  Data: ${HOME}\n  Press Ctrl+C to stop.\n`);
openBrowser(url);
