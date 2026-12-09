// Renders film.html frame by frame with headless Edge and pipes the frames into ffmpeg.
// Usage: node render.mjs <url> <out.mp4> [fps=30] [seconds=30]
//        node render.mjs <url> --stills <dir> t1,t2,...   (PNG stills for checking)
// puppeteer-core lives in F:\Tools\filmrender (not part of the Unvibe app).
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const require = createRequire('F:/Tools/filmrender/');
const puppeteer = require('puppeteer-core');
const FFMPEG = 'F:/Hermes/tools/ffmpeg-9.0.1-win32-x64/bin/ffmpeg.exe';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const [url, out, a3, a4] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
const page = await browser.newPage();
await page.setViewport({ width: 1080, height: 1350, deviceScaleFactor: 1 });
await page.goto(url, { waitUntil: 'networkidle0' });
await page.evaluate(() => window.ready);
await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));

if (out === '--stills') {
  fs.mkdirSync(a3, { recursive: true });
  for (const t of a4.split(',').map(Number)) {
    await page.evaluate((t) => render(t), t);
    await page.screenshot({ path: `${a3}/t${t.toFixed(2)}.png` });
  }
} else {
  const fps = +(a3 || 30), secs = +(a4 || 30), n = Math.round(fps * secs);
  const ff = spawn(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = Date.now();
  for (let f = 0; f < n; f++) {
    await page.evaluate((t) => render(t), f / fps);
    const buf = await page.screenshot({ type: 'jpeg', quality: 95 });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % 150 === 0) console.log(`frame ${f}/${n} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  console.log('done', out);
}
await browser.close();
