// Bundles guide3d.src.js + the parts of three.js it uses into web/vendor/guide3d.js (minified, one file),
// and copies the model. Build tools live in F:\Tools\unvibe-build (three + esbuild), not in the app.
// Run: node art/bot/build-web.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const TOOLS = 'F:/Tools/unvibe-build/';
const require = createRequire(TOOLS);
const esbuild = require('esbuild');
const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.join(here, '..', '..', 'web');
fs.mkdirSync(path.join(web, 'vendor'), { recursive: true });
await esbuild.build({
  entryPoints: [path.join(here, 'guide3d.src.js')], bundle: true, minify: true, format: 'esm', target: 'es2020',
  outfile: path.join(web, 'vendor', 'guide3d.js'), nodePaths: [path.join(TOOLS, 'node_modules')], legalComments: 'eof',
  banner: { js: '/* Unvibe guide bot. Includes three.js (MIT License, Copyright 2010-2026 three.js authors). */' },
});
fs.copyFileSync(path.join(here, 'out', 'guide.glb'), path.join(web, 'guide.glb'));
fs.copyFileSync(path.join(here, 'out', 'guide-avatar.png'), path.join(web, 'guide-avatar.png'));
console.log('built', (fs.statSync(path.join(web, 'vendor', 'guide3d.js')).size / 1024).toFixed(0) + ' KB');
