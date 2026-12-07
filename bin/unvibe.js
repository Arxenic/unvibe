#!/usr/bin/env node
// Unvibe: learn the app your AI built.
//   npx unvibe              start and open the browser
//   --port 4317             pick a port
//   --home <dir>            where Unvibe stores data (default ~/.unvibe)
//   --no-open               don't open the browser
import { spawn } from 'node:child_process';
import { start } from '../server/index.js';
import { HOME } from '../server/config.js';

const arg = (n) => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : null; };
const port = Number(arg('--port')) || 4317;

const { url } = await start({ port });
console.log(`\n  Unvibe is running at ${url}\n  Data: ${HOME}\n  Press Ctrl+C to stop.\n`);

if (!process.argv.includes('--no-open')) {
  const p = process.platform;
  const [cmd, args] = p === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : p === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); } catch {}
}
