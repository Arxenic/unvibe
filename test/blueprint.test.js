// Blueprint: parts -> Mermaid text (web/blueprint.js) and the vendored renderer (web/vendor/pele).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectParts, withStatus } from '../server/parts.js';
import { toMermaid, safeLabel, groupOf, mapStatus, nextLesson, plainSummary, partLabel } from '../web/blueprint.js';
import * as pele from '../web/vendor/pele/core.js';
import flowchart from '../web/vendor/pele/diagrams/flowchart.js';

pele.register(flowchart);
const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const render = (src) => pele.render(src, { links: false, images: false });

function fixtureParts(name) {
  const root = path.join(repo, 'test', 'fixtures', name);
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const r = d ? `${d}/${e.name}` : e.name; if (e.isDirectory()) walk(r); else files.push({ path: r }); } };
  walk('');
  return detectParts({ root }, { files });
}

test('the notes fixture becomes three columns with every link, and renders', () => {
  const parts = fixtureParts('vite-express-notes');
  const { src, ids, nodeOf } = toMermaid(parts);
  const all = [...parts.screens, ...parts.endpoints, ...parts.tables];
  assert.equal(Object.keys(ids).length, all.length);
  assert.match(src, /^flowchart LR\n {2}subgraph c0\["Screens"\]/);
  assert.match(src, /subgraph c1\["API routes"\]/);
  assert.match(src, /subgraph c2\["Database"\]/);
  for (const l of parts.links) assert.ok(src.includes(`${nodeOf[l.from]} --> ${nodeOf[l.to]}`), `${l.from} -> ${l.to}`);
  const r = render(src);
  for (const id of Object.keys(ids)) assert.match(r.svg, new RegExp(`data-id="${id}"`));
  assert.ok(r.width > 300 && r.height > 100);
});

test('hostile names from a repo cannot add Mermaid syntax or HTML', () => {
  const evil = [
    'x"] --> n0\nclick n0 href "javascript:alert(1)"',
    '<img src=x onerror=alert(1)>',
    'a];style n0 fill:red;%%',
    '`**bold**` #quot; &amp;',
  ];
  const parts = {
    screens: evil.map((name, i) => ({ id: 's' + i, kind: 'screen', name, route: '/' + i, file: 'a.js', status: 'none', lessons: [] })),
    endpoints: [{ id: 'e', kind: 'endpoint', method: 'GET', route: '/api/x"]\nclick', file: 'b.js', status: 'none', lessons: [] }],
    tables: [], links: [{ from: 's0', to: 'e' }],
  };
  const { src } = toMermaid(parts);
  const lines = src.split('\n');
  assert.ok(!lines.some((l) => /^\s*(click|style)\b/.test(l)), src);
  for (const l of lines.filter((x) => x.includes('["'))) assert.equal((l.match(/"/g) || []).length, 2, l);
  assert.ok(!/[<>&`#;|]/.test(src.replace(/-->/g, '')), src);
  const r = render(src);
  // The words may show up as visible text, but never as a tag, a link or an event attribute.
  assert.ok(!/<img|<a[\s>]|<script|\shref=|\son\w+\s*=\s*["']/i.test(r.svg), r.svg);
  assert.equal(safeLabel('  '), '(unnamed)');
  assert.equal(safeLabel('x'.repeat(80)).length, 48);
});

test('big columns are grouped by folder and still render', () => {
  const screens = Array.from({ length: 20 }, (_, i) => ({ id: 's' + i, kind: 'screen', name: 'P' + i, route: `/${['shop', 'admin', 'blog'][i % 3]}/p${i}`, file: `app/x${i}/page.tsx`, status: i < 5 ? 'built' : 'todo', lessons: ['L' + i] }));
  const endpoints = Array.from({ length: 16 }, (_, i) => ({ id: 'e' + i, kind: 'endpoint', method: 'GET', route: `/api/${['shop', 'admin'][i % 2]}/r${i}`, file: 'api.js', status: 'none', lessons: [] }));
  const links = screens.map((s, i) => ({ from: s.id, to: 'e' + (i % 16) }));
  const { src, grouped, nodeOf } = toMermaid({ screens, endpoints, tables: [], links }, { nextLessonId: 'L5' });
  assert.ok(grouped);
  assert.match(src, /subgraph c0g\d+\["shop"\]/);
  assert.match(src, /subgraph c1g\d+\["admin"\]/);
  assert.match(src, /class [\w,]+ done/);
  assert.match(src, new RegExp(`class ${nodeOf.s5} next`));
  const svg = render(src).svg;
  for (const id of Object.values(nodeOf)) assert.ok(svg.includes(`data-id="${id}"`), id);
});

test('helpers: groups, labels, status, next lesson and the free summary', () => {
  assert.equal(groupOf({ kind: 'endpoint', route: '/api/admin/users/:id' }), 'admin');
  assert.equal(groupOf({ kind: 'screen', route: '/' , file: 'src/pages/shop/Home.jsx' }), 'shop');
  assert.equal(groupOf({ kind: 'table', file: 'prisma/schema.prisma' }), 'main');
  assert.equal(partLabel({ kind: 'endpoint', method: 'POST', route: '/api/notes' }), 'POST /api/notes');
  assert.equal(mapStatus({ status: 'built' }, 'L1'), 'done');
  assert.equal(mapStatus({ status: 'todo', lessons: ['L2'] }, 'L2'), 'next');
  assert.equal(mapStatus({ status: 'none', lessons: [] }, 'L2'), 'none');
  assert.equal(nextLesson({ lessons: [{ id: 'L1' }, { id: 'L2' }] }, { L1: { done: true } }), 'L2');
  assert.equal(nextLesson({ lessons: [{ id: 'L1' }] }, { L1: { done: true } }), null);
  assert.equal(plainSummary({ screens: [1, 2], endpoints: [1], tables: [1] }, 'notes'), 'notes: 2 screens talk to 1 API route, which use 1 database table.');
  assert.equal(plainSummary({ screens: [1], endpoints: [], tables: [1, 2] }, 'x'), 'x has 1 screen and 2 database tables.');
});

test('progress from lessons reaches the map classes', () => {
  const parts = fixtureParts('vite-express-notes');
  const t = parts.tables[0];
  const analysis = { lessons: [{ id: 'L1', path: t.file, startLine: 1, endLine: 999 }, { id: 'L2', path: parts.endpoints[0].file, startLine: 1, endLine: 999 }] };
  const st = withStatus(parts, analysis, { L1: { done: true } });
  const { src, nodeOf } = toMermaid(st, { nextLessonId: nextLesson(analysis, { L1: { done: true } }) });
  assert.match(src, new RegExp(`class [\\w,]*\\b${nodeOf[t.id]}\\b[\\w,]* done`));
  assert.match(src, new RegExp(`class [\\w,]*\\b${nodeOf[parts.endpoints[0].id]}\\b[\\w,]* next`));
});

test('the vendored renderer makes no network requests', () => {
  const dir = path.join(repo, 'web', 'vendor', 'pele');
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
  walk(dir);
  assert.ok(files.length >= 10);
  for (const f of files) assert.ok(!/\bfetch\(|XMLHttpRequest|WebSocket\(|sendBeacon|importScripts/.test(fs.readFileSync(f, 'utf8')), f);
});

test('the describe request redacts secrets, skips secret files and stays small', async () => {
  const os = await import('node:os');
  process.env.UNVIBE_HOME ||= fs.mkdtempSync(path.join(os.tmpdir(), 'uv-bp-'));
  const { buildPrompt } = await import('../server/blueprint.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-bp-repo-'));
  fs.writeFileSync(path.join(root, 'api.js'), "const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789';\napp.get('/api/x', h);\n" + 'x();\n'.repeat(3000));
  fs.writeFileSync(path.join(root, '.env'), 'SECRET=hunter2hunter2');
  const ep = (i, file = 'api.js') => ({ id: 'e' + i, kind: 'endpoint', method: 'GET', route: '/api/x' + i, file, line: 1 + i, lessons: [] });
  const parts = { screens: [], endpoints: [ep(0), ep(1, '.env'), ...Array.from({ length: 120 }, (_, i) => ep(i + 2))], tables: [], links: [] };
  const { ids, prompt } = buildPrompt({ name: 'demo', root }, parts, null);
  assert.equal(ids.size, 80, 'at most 80 parts go to the AI');
  assert.ok(!prompt.includes('abcdefghijklmnopqrstuvwxyz0123456789'), 'API keys are redacted');
  assert.ok(!prompt.includes('hunter2'), 'secret files are never read');
  assert.ok(prompt.length < 45000, `prompt stays small (${prompt.length})`);
});

test('columns sit left to right even when nothing links them', () => {
  const mk = (k, n) => Array.from({ length: n }, (_, i) => ({ id: `${k}${i}`, kind: k, name: `${k} ${i}`, route: k === 'screen' ? '/' + i : '/api/' + i, method: 'GET', file: `f${i}.js`, line: 1, status: 'none', lessons: [], columns: [] }));
  const r = pele.render(toMermaid({ screens: mk('screen', 3), endpoints: mk('endpoint', 3), tables: mk('table', 3), links: [] }).src, { links: false, images: false });
  assert.ok(r.width > r.height, `${r.width} x ${r.height}`);
});

test('the describe request never sends part ids, and redacts secrets in routes and file names', async () => {
  const os = await import('node:os');
  process.env.UNVIBE_HOME ||= fs.mkdtempSync(path.join(os.tmpdir(), 'uv-bp-'));
  const { buildPrompt } = await import('../server/blueprint.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-bp-repo-'));
  fs.writeFileSync(path.join(root, 'api.js'), "app.get('/x', h);\n");
  const tok = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789';
  const parts = { screens: [], endpoints: [{ id: `e:GET /hook/${tok}`, kind: 'endpoint', method: 'GET', route: `/hook/${tok}`, file: 'api.js', line: 1, lessons: [] }],
    tables: [{ id: 't:notes', kind: 'table', name: 'notes', file: 'api.js', line: 1, columns: [], lessons: [] }], links: [{ from: `e:GET /hook/${tok}`, to: 't:notes' }] };
  const { ids, prompt } = buildPrompt({ name: 'demo', root }, parts, null);
  assert.ok(!prompt.includes(tok), 'no secret anywhere in the request');
  assert.ok(!prompt.includes('t:notes') && prompt.includes('PART P1') && prompt.includes('connects to: P2'));
  assert.equal(ids.get('P1'), `e:GET /hook/${tok}`, 'answers map back to the real part');
});

test('reading code never follows a link out of the project', async (t) => {
  const os = await import('node:os');
  const { readLines } = await import('../server/scan.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uv-link-repo-'));
  const outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'uv-link-out-')), 'secret.js');
  fs.writeFileSync(outside, 'TOP SECRET');
  fs.writeFileSync(path.join(root, 'ok.js'), 'fine');
  try { fs.symlinkSync(outside, path.join(root, 'api.js')); } catch { t.skip('this computer does not allow links'); return; }
  assert.deepEqual(readLines({ root }, 'ok.js'), ['fine']);
  assert.throws(() => readLines({ root }, 'api.js'), /outside/);
});

test('a malformed AI answer is treated as unusable, so the next AI gets a turn', async () => {
  const { usableAnswer } = await import('../server/blueprint.js');
  assert.equal(usableAnswer({ summary: 'ok', parts: [{ id: 'P1', what: 'Shows notes.' }] }), true);
  for (const bad of [null, {}, { summary: 'x' }, { summary: 'x', parts: [null] }, { summary: 'x', parts: [{ id: 1, what: 'y' }] }, { summary: 'x', parts: [{ id: 'P1' }] }]) assert.equal(usableAnswer(bad), false, JSON.stringify(bad));
});
