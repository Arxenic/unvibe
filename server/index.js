// Local web server. Binds to 127.0.0.1 only. Every /api call needs the per-launch token
// that only the page served by this process knows, and the Host header must be ours
// (blocks other websites and DNS-rebinding tricks from driving your AI subscription).
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIRS, HOME, loadSettings, saveSettings, readJSON, writeJSON } from './config.js';
import * as providers from './providers.js';
import { scanAsync } from './scan.js';
import * as usage from './usage.js';
import * as A from './analyze.js';
import * as freeai from './freeai.js';
import { getJob, beginUpdate, endUpdate } from './jobs.js';
import * as router from './router.js';
import { detectParts, withStatus } from './parts.js';
import * as runner from './runner.js';
import * as dbview from './dbview.js';
import * as github from './github.js';
import * as local from './local.js';
import * as guide from './guide.js';
import * as remodel from './remodel.js';
import * as blueprint from './blueprint.js';
import { updater, startBackground, restartSelf } from './update.js';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const TOKEN = crypto.randomBytes(18).toString('hex');
const BOOT = crypto.randomBytes(6).toString('hex');   // changes on every start, so the page can tell a restart happened
const VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(WEB, '..', 'package.json'), 'utf8')).version; } catch { return '0'; } })();
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.webp': 'image/webp' };

let statusCache = { t: 0, v: null };
async function providerStatus(force) {
  if (!force && statusCache.v && Date.now() - statusCache.t < 30_000) return statusCache.v;
  const v = await providers.status(loadSettings());
  for (const p of ['claude', 'codex']) v[p].usage = usage.snapshot(p);
  if (!v.codex.usage) { const s = providers.codexLimitsSnapshot(); if (s) { usage.setSnapshot('codex', s); v.codex.usage = s; } }
  v.free = await freeai.status();
  statusCache = { t: Date.now(), v };
  return v;
}

function listProjects() {
  let ids = []; try { ids = fs.readdirSync(DIRS.projects); } catch {}
  return ids.map((id) => {
    const meta = A.loadMeta(id); if (!meta) return null;
    const an = A.loadAnalysis(id);
    const prog = readJSON(path.join(A.projectDir(id), 'progress.json'), {});
    const done = Object.values(prog).filter((p) => p.done).length;
    // For the home cards: language mix, the next lesson, and when the learner last worked on it.
    const inv = A.loadInventory(id);
    const langs = (inv?.languages || []).slice(0, 5).map((l) => ({ lang: l.lang, lines: l.lines }));
    const nx = an?.lessons.find((l) => !prog[l.id]?.done);
    const lastAt = Object.values(prog).map((p) => p.at || '').sort().pop() || null;
    return { id, name: meta.name, source: meta.source, scannedAt: meta.scannedAt, analyzed: !!an, lessons: an?.lessons.length || 0, done,
      langs, next: nx ? { id: nx.id, title: nx.title } : null, lastAt };
  }).filter(Boolean).sort((a, b) => (b.scannedAt || '').localeCompare(a.scannedAt || ''));
}

function projectPayload(id) {
  const meta = A.loadMeta(id); if (!meta) return null;
  const inv = A.loadInventory(id);
  const an = A.loadAnalysis(id);
  const progress = readJSON(path.join(A.projectDir(id), 'progress.json'), {});
  const explained = {};
  if (an) for (const l of an.lessons) explained[l.id] = l.kind === 'commands' || fs.existsSync(A.lessonFile(id, l.id));
  return {
    meta: { id: meta.id, name: meta.name, source: meta.source, kind: meta.kind, scannedAt: meta.scannedAt },
    focus: guide.history(id).focus || [],
    inventory: { totals: inv.totals, languages: inv.languages, committedEnv: inv.committedEnv, files: inv.files.map((f) => ({ path: f.path, lang: f.lang, lines: f.lines })) },
    analysis: an, progress, explained,
    ownWords: Object.fromEntries(Object.entries(A.reflections(id)).map(([k, v]) => [k, Math.max(...v.map((x) => x.score))])),
  };
}

function estimateFor(provider, calls) {
  if (!provider) return { provider: null, none: true, weekly: 0 };
  return freeai.isFree(provider) ? freeai.freeEstimate(provider, calls.length) : usage.estimate(provider, calls);
}
async function orderFor(task, id, scope = 'all') {
  const st = await providerStatus();
  const chars = task === 'analysis' && id ? A.analysisPlan(id, scope).digest.length : 0;
  const set = loadSettings();
  const order = router.order(task, st, set, { chars });
  if (!order.length && set.localOnly) throw httpErr(409, '“Keep my code on this computer” is on, but Ollama or LM Studio isn’t connected. Connect one, or turn that option off.');
  if (!order.length && set.aiMode === 'one') throw httpErr(409, `${set.provider} isn’t connected. Connect it, or switch to “Use them together”.`);
  return order;
}
async function estimatesFor(id) {
  const out = {};
  for (const scope of ['all', 'core']) {
    const order = await orderFor('analysis', id, scope).catch(() => []);
    const plan = A.analysisPlan(id, scope, order[0]);
    out[scope] = estimateFor(order[0], plan.calls);
    Object.assign(out[scope], { chars: plan.digest.length, trimmed: plan.trimmed, order });
  }
  return out;
}

// ---------------- routes ----------------
const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

route('GET', '/api/state', async (req, q) => {
  const providers = await providerStatus(q.get('refresh') === '1');
  const settings = loadSettings();
  return { settings, providers, team: router.describe(providers, settings), projects: listProjects(), home: HOME };
});
route('POST', '/api/settings', async (req, q, body) => {
  const allowed = ['provider', 'claudePath', 'codexPath', 'claudeModels', 'codexModel', 'weeklyCap', 'level', 'aiMode', 'teamOff', 'pin', 'localOnly', 'budgetMode', 'updateCheck'];
  const patch = Object.fromEntries(Object.entries(body || {}).filter(([k]) => allowed.includes(k)));
  if (patch.provider && !['claude', 'codex'].includes(patch.provider) && !freeai.isFree(patch.provider)) throw httpErr(400, 'Unknown provider');
  statusCache.t = 0;
  return saveSettings(patch);
});
route('GET', '/api/update', async () => updater.status());
route('POST', '/api/update/check', async () => { await updater.check({ force: true }); return updater.status(); });
route('POST', '/api/update/apply', async (req) => {
  if (!beginUpdate()) throw httpErr(409, 'Unvibe is still working on something (or already updating). Update when it has finished.');
  try { await updater.apply(); } catch (e) { endUpdate(); throw e; }      // on success it stays locked until the restart
  try { restartSelf({ port: req.socket.localPort }); } catch (e) { console.error('restart failed: ' + (e.message || e)); }   // still stop: never keep running old code over new files
  console.log('\n  Updated. Unvibe keeps running in the background and opens again in a few seconds.\n  To stop it, use Settings → Stop Unvibe in the page.\n');
  setTimeout(() => process.exit(0), 400);                    // the page waits for the new copy to answer, then reloads itself
  return { ok: true, boot: BOOT };
});
route('POST', '/api/update/dismiss', async (req, q, body) => updater.dismiss(String(body?.sha || '')));
route('POST', '/api/providers/:p/login', async (req, q, body, { p }) => {
  if (!['claude', 'codex'].includes(p)) throw httpErr(400, 'Unknown provider');
  statusCache.t = 0;
  return providers.openLogin(p, loadSettings());
});
route('POST', '/api/providers/:p/usage', async (req, q, body, { p }) => {
  const s = loadSettings();
  const limits = p === 'codex' ? providers.codexLimitsSnapshot() : await providers.probeClaude(s);
  usage.setSnapshot(p, limits);
  statusCache.t = 0;
  return { usage: limits };
});
route('POST', '/api/scan', async (req, q, body) => {
  if (!body?.source) throw httpErr(400, 'Enter a folder or a GitHub URL.');
  const { meta } = await scanAsync(String(body.source));
  return { ...projectPayload(meta.id), estimates: await estimatesFor(meta.id) };
});
route('GET', '/api/projects/:id', async (req, q, body, { id }) => {
  const p = projectPayload(id); if (!p) throw httpErr(404, 'No such project');
  return { ...p, estimates: p.analysis ? null : await estimatesFor(id) };
});
route('GET', '/api/projects/:id/estimates', async (req, q, body, { id }) => estimatesFor(id));
route('DELETE', '/api/projects/:id', async (req, q, body, { id }) => {
  const meta = A.loadMeta(id); if (!meta) throw httpErr(404, 'No such project');
  fs.rmSync(A.projectDir(id), { recursive: true, force: true });
  removeCloneIfUnused(meta);
  return { ok: true };
});
// A repo Unvibe downloaded (a private one especially) shouldn't stay on disk after its project is deleted.
// Only inside the repos folder, and only if no other project still uses the same copy.
function removeCloneIfUnused(meta) {
  if (!meta || meta.kind !== 'git' || !meta.root) return;
  const root = path.resolve(meta.root), base = path.resolve(DIRS.repos) + path.sep;
  if (!root.startsWith(base)) return;
  // Another project that scans this clone, or a folder inside it, still needs the files.
  const stillUsed = listProjects().some((p) => {
    const r = path.resolve(A.loadMeta(p.id)?.root || '');
    return r === root || r.startsWith(root + path.sep);
  });
  if (stillUsed) return;
  // Running a downloaded Laravel app writes its .env and SQLite database into the clone. That is the learner's data now.
  if (['.env', path.join('database', 'database.sqlite')].some((f) => fs.existsSync(path.join(root, f)))) return;
  fs.rmSync(root, { recursive: true, force: true });
}
route('POST', '/api/projects/:id/analyze', async (req, q, body, { id }) => {
  if (!A.loadMeta(id)) throw httpErr(404, 'No such project');
  const order = body?.provider ? [body.provider] : await orderFor('analysis', id, body?.scope || 'all');
  const r = A.startAnalysis(id, { order, scope: body?.scope, force: !!body?.force });
  if (r.error) throw httpErr(409, r.error);
  return { job: r.job, estimate: r.estimate, order: r.order, skipped: r.skipped };
});
route('GET', '/api/projects/:id/lessons/:lid', async (req, q, body, { id, lid }) => {
  const src = A.lessonSource(id, lid); if (!src) throw httpErr(404, 'No such lesson');
  const detail = A.isCommandLesson(lid) ? await A.enrichCommandDetail(id, A.commandDetail(id, lid)) : readJSON(A.lessonFile(id, lid));
  const chars = src.lines.join('\n').length + src.lines.length * 7;
  const cx = A.complexity(src.lesson, src.lines);
  const order = router.byTier(await orderFor('lesson').catch(() => []), cx.tier, chars, loadSettings());
  const facts = await A.lessonFacts(id, src).catch(() => null);
  const budget = { ...cx, explain: A.budgetFor(order[0], cx.tier, A.lessonCalls(chars, cx.tier, order[0])), reflect: A.budgetFor(order[0], cx.tier, A.reflectCalls(chars, cx.tier, order[0])) };
  return { ...src, detail, facts, reflections: A.reflections(id, lid), quiz: A.quizBank(id, lid), order, budget, estimate: detail ? null : estimateFor(order[0], A.lessonCalls(chars, cx.tier, order[0])) };
});
route('POST', '/api/projects/:id/lessons/:lid/quiz/more', async (req, q, body, { id, lid }) => {
  const src = A.lessonSource(id, lid); if (!src) throw httpErr(404, 'No such lesson');
  const r = A.startQuizMore(id, lid, { order: router.byTier(await orderFor('lesson').catch(() => []), A.complexity(src.lesson, src.lines).tier, src.lines.join('\n').length, loadSettings()) });
  if (r.error) throw httpErr(409, r.error);
  return { job: r.job };
});
route('POST', '/api/projects/:id/lessons/:lid/quiz/explain', async (req, q, body, { id, lid }) => {
  const src = A.lessonSource(id, lid); if (!src) throw httpErr(404, 'No such lesson');
  const r = A.startQuizExplain(id, lid, String(body?.qid || ''), { order: router.byTier(await orderFor('lesson').catch(() => []), A.complexity(src.lesson, src.lines).tier, src.lines.join('\n').length, loadSettings()) });
  if (r.error) throw httpErr(409, r.error);
  return r.cached ? { cached: r.cached } : { job: r.job };
});
route('POST', '/api/projects/:id/lessons/:lid/reflect', async (req, q, body, { id, lid }) => {
  const src = A.lessonSource(id, lid); if (!src) throw httpErr(404, 'No such lesson');
  const order = router.byTier(await orderFor('lesson'), A.complexity(src.lesson, src.lines).tier, src.lines.join('\n').length, loadSettings());
  const r = A.startReflect(id, lid, body?.text, { order });
  if (r.error) throw httpErr(409, r.error);
  return { job: r.job };
});
route('POST', '/api/projects/:id/lessons/:lid/explain', async (req, q, body, { id, lid }) => {
  const src = A.lessonSource(id, lid); if (!src) throw httpErr(404, 'No such lesson');
  const order = body?.provider ? [body.provider] : router.byTier(await orderFor('lesson'), A.complexity(src.lesson, src.lines).tier, src.lines.join('\n').length, loadSettings());
  const r = A.startLesson(id, lid, { order });
  if (r.error) throw httpErr(409, r.error);
  return { job: r.job, estimate: r.estimate };
});
route('POST', '/api/projects/:id/prepare', async (req, q, body, { id }) => {
  const an = A.loadAnalysis(id); if (!an) throw httpErr(404, 'Analyze the repo first');
  const progress = readJSON(path.join(A.projectDir(id), 'progress.json'), {});
  let ids = Array.isArray(body?.lessonIds) ? body.lessonIds : an.lessons.filter((l) => !progress[l.id]?.done).map((l) => l.id);
  ids = ids.filter((lid) => !A.isCommandLesson(lid) && !fs.existsSync(A.lessonFile(id, lid)));
  if (body?.count) ids = ids.slice(0, Math.max(1, Math.min(200, +body.count)));
  const order = await orderFor('lesson');
  const r = A.startBatch(id, ids, { order });
  if (r.error) throw httpErr(409, r.error);
  return { job: r.job };
});
route('POST', '/api/projects/:id/progress', async (req, q, body, { id }) => {
  if (!A.loadMeta(id)) throw httpErr(404, 'No such project');
  const f = path.join(A.projectDir(id), 'progress.json');
  const prog = readJSON(f, {});
  const { lessonId, ...rest } = body || {};
  if (!lessonId) throw httpErr(400, 'lessonId required');
  prog[lessonId] = { ...(prog[lessonId] || {}), ...rest, at: new Date().toISOString() };
  writeJSON(f, prog);
  return prog[lessonId];
});
route('GET', '/api/jobs/:jid', async (req, q, body, { jid }) => {
  const j = getJob(jid); if (!j) throw httpErr(404, 'No such job');
  return j;
});

// ----- free AI connections -----
route('GET', '/api/free/catalog', async () => freeai.CATALOG.map(({ extra, modelFilter, ...p }) => p));
route('POST', '/api/free/:fid/connect', async (req, q, body, { fid }) => {
  try {
    const r = await freeai.connect(fid, body || {});
    statusCache.t = 0;
    if (body?.use !== false) saveSettings({ provider: fid });
    return r;
  } catch (e) { throw httpErr(400, e.message); }
});
route('POST', '/api/free/:fid/model', async (req, q, body, { fid }) => { freeai.setModel(fid, String(body?.model || '')); statusCache.t = 0; return { ok: true }; });
route('POST', '/api/free/:fid/disconnect', async (req, q, body, { fid }) => {
  freeai.disconnect(fid); statusCache.t = 0;
  if (loadSettings().provider === fid) saveSettings({ provider: 'claude' });
  return { ok: true };
});
route('POST', '/api/free/ollama/pull', async (req, q, body) => {
  const model = String(body?.model || '');
  if (!/^[\w.:/-]+$/.test(model)) throw httpErr(400, 'Bad model name');
  return { job: freeai.pullOllama(model) };
});
// ----- your app: parts, live run, API, database -----
const partsCache = new Map();
function partsFor(id) {
  const meta = A.loadMeta(id); if (!meta) throw httpErr(404, 'No such project');
  const c = partsCache.get(id);
  if (c && c.scannedAt === meta.scannedAt) return { meta, parts: c.parts };
  const parts = detectParts(meta, A.loadInventory(id));
  partsCache.set(id, { scannedAt: meta.scannedAt, parts });
  return { meta, parts };
}
const metaOr404 = (id) => { const m = A.loadMeta(id); if (!m) throw httpErr(404, 'No such project'); if (!fs.existsSync(m.root)) throw httpErr(410, 'The project folder is gone. Scan it again.'); return m; };
route('GET', '/api/projects/:id/parts', async (req, q, body, { id }) => {
  const { parts } = partsFor(id);
  return withStatus(parts, A.loadAnalysis(id), readJSON(path.join(A.projectDir(id), 'progress.json'), {}));
});
// Blueprint descriptions: one cached AI call per project (the map itself needs none)
route('GET', '/api/projects/:id/blueprint', async (req, q, body, { id }) => { metaOr404(id); return { descriptions: blueprint.load(id) }; });
async function blueprintOrder() { return router.byTier(await orderFor('lesson').catch(() => []), 'medium', 20000, loadSettings()); }
route('POST', '/api/projects/:id/blueprint/estimate', async (req, q, body, { id }) => {
  try { return blueprint.estimate(id, partsFor(id).parts, await blueprintOrder()); } catch (e) { throw httpErr(e.status || 500, e.message); }
});
route('POST', '/api/projects/:id/blueprint', async (req, q, body, { id }) => {
  try { return blueprint.start(id, partsFor(id).parts, await blueprintOrder()); } catch (e) { throw httpErr(e.status || 500, e.message); }
});
route('GET', '/api/projects/:id/run', async (req, q, body, { id }) => {
  const meta = metaOr404(id);
  return { plan: runner.plan(meta), run: runner.getRun(id), folder: meta.root, ownFolder: meta.kind !== 'git' && meta.kind !== 'zip' };
});
route('POST', '/api/projects/:id/run/start', async (req, q, body, { id }) => runner.start(metaOr404(id)));
route('POST', '/api/projects/:id/run/stop', async (req, q, body, { id }) => runner.stop(id));
route('GET', '/api/projects/:id/run/logs', async (req, q, body, { id }) => runner.logs(id, +q.get('since') || 0));
route('POST', '/api/projects/:id/run/env', async (req, q, body, { id }) => { const meta = metaOr404(id); runner.saveEnv(meta, body?.values); return { env: runner.envNeeds(meta, runner.plan(meta).services) }; });
route('POST', '/api/projects/:id/run/request', async (req, q, body, { id }) => {
  try { return await runner.request(metaOr404(id), body || {}); } catch (e) { throw httpErr(e.status || 400, e.message); }
});
route('GET', '/api/projects/:id/db', async (req, q, body, { id }) => dbview.tables(metaOr404(id), q.get('source')));
route('GET', '/api/projects/:id/db/rows', async (req, q, body, { id }) => {
  try { return await dbview.rows(metaOr404(id), q.get('source'), q.get('table'), { limit: q.get('limit'), offset: q.get('offset') }); }
  catch (e) { throw httpErr(400, e.message); }
});

// ----- GitHub: connect, then pick one of your own repos (public or private) -----
route('GET', '/api/github/status', async () => github.status());
route('POST', '/api/github/connect', async (req, q, body) => github.connect(body?.token));
route('POST', '/api/github/disconnect', async () => github.disconnect());
route('GET', '/api/github/repos', async (req, q) => github.listRepos({ q: q.get('q') || '', refresh: q.get('refresh') === '1' }));
// Find code projects on this computer. Only inside folders the learner approved; see server/local.js.
route('GET', '/api/local/roots', async () => local.roots());
route('POST', '/api/local/roots', async (req, q, body) => (body?.remove ? local.removeRoot(body.remove) : local.addRoot(body?.add)));
route('POST', '/api/local/find', async () => local.findApproved());
route('POST', '/api/local/browse', async () => local.browse());
route('POST', '/api/local/inspect', async (req, q, body) => {
  const dir = local.authorize(body?.path); // the real location, so what is checked is what is opened
  if (!dir) throw httpErr(403, 'Choose that folder from the list or the folder dialog first.');
  return local.describe(dir);
});

// ----- the guide: questions about this one project -----
async function guideOrder(id, question, kind) {
  const tier = guide.tierFor(question || '', kind);
  return router.byTier(await orderFor('lesson').catch(() => []), tier, 20000, loadSettings());
}
route('GET', '/api/projects/:id/guide', async (req, q, body, { id }) => { if (!A.loadMeta(id)) throw httpErr(404, 'No such project'); return guide.history(id); });
route('POST', '/api/projects/:id/guide/estimate', async (req, q, body, { id }) => {
  if (!A.loadMeta(id)) throw httpErr(404, 'No such project');
  const question = String(body?.question || '').slice(0, guide.MAX_Q);
  return guide.estimate(id, question, { kind: body?.kind, lessonId: body?.lessonId, order: await guideOrder(id, question, body?.kind) });
});
route('POST', '/api/projects/:id/guide/ask', async (req, q, body, { id }) => {
  const question = String(body?.question || '');
  try { return guide.ask(id, { question, kind: body?.kind === 'changes' ? 'changes' : 'ask', lessonId: typeof body?.lessonId === 'string' ? body.lessonId : null, simpler: !!body?.simpler, order: await guideOrder(id, question, body?.kind) }); }
  catch (e) { throw httpErr(e.status || 500, e.message); }
});
// ----- "Learn only…": a path through just one part of this project -----
const remodelBody = (b) => ({ preset: remodel.PRESETS[b?.preset] ? b.preset : null, topic: String(b?.topic || '').slice(0, 400), style: String(b?.style || 'normal') });
async function remodelOrder(b) { return router.byTier(await orderFor('lesson').catch(() => []), b.preset === 'changes' || b.style === 'deep' ? 'complex' : 'medium', 20000, loadSettings()); }
route('POST', '/api/projects/:id/remodel/estimate', async (req, q, body, { id }) => {
  const b = remodelBody(body);
  try { return remodel.estimate(id, b, await remodelOrder(b)); } catch (e) { throw httpErr(e.status || 500, e.message); }
});
route('POST', '/api/projects/:id/remodel', async (req, q, body, { id }) => {
  const b = remodelBody(body);
  try { return remodel.start(id, b, await remodelOrder(b)); } catch (e) { throw httpErr(e.status || 500, e.message); }
});
route('POST', '/api/projects/:id/guide/clear', async (req, q, body, { id }) => guide.clearHistory(id));
route('POST', '/api/projects/:id/guide/focus/remove', async (req, q, body, { id }) => guide.removeFocus(id, String(body?.fid || '')));

route('POST', '/api/quit', async () => { runner.stopAll(); setTimeout(() => process.exit(0), 300); return { ok: true }; });

function httpErr(status, message) { const e = new Error(message); e.status = status; return e; }

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 2_000_000) { reject(httpErr(413, 'Too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (!chunks.length) return resolve(null); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(httpErr(400, 'Bad JSON')); } });
  });
}

function send(res, status, data, type = 'application/json; charset=utf-8') {
  const body = type.startsWith('application/json') ? JSON.stringify(data) : data;
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(body);
}

// stop the learner's running apps when Unvibe stops
process.on('exit', () => runner.stopAll());
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(0));

export function start({ port = 4317, host = '127.0.0.1' } = {}) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://x');
      const okHost = new RegExp(`^(127\\.0\\.0\\.1|localhost):${server.address().port}$`).test(req.headers.host || '');
      if (!okHost) return send(res, 403, { error: 'Bad host' });
      try {
        if (url.pathname === '/api/ping') return send(res, 200, { app: 'unvibe', version: VERSION, boot: BOOT });
        if (url.pathname.startsWith('/api/')) {
          if (req.headers['x-unvibe-token'] !== TOKEN) return send(res, 403, { error: 'Missing token' });
          for (const r of routes) {
            if (r.method !== req.method) continue;
            const m = url.pathname.match(r.re); if (!m) continue;
            const body = ['POST', 'PUT', 'DELETE'].includes(req.method) ? await readBody(req) : null;
            const params = Object.fromEntries(Object.entries(m.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]));
            return send(res, 200, await r.fn(req, url.searchParams, body, params));
          }
          return send(res, 404, { error: 'Not found' });
        }
        // static
        let rel = url.pathname === '/' ? '/index.html' : url.pathname;
        const file = path.join(WEB, path.normalize(rel).replace(/^([/\\])+/, ''));
        if (!file.startsWith(WEB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
          if (!path.extname(rel)) rel = '/index.html'; else return send(res, 404, 'Not found', 'text/plain');
        }
        const target = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(WEB, 'index.html');
        let data = fs.readFileSync(target);
        if (target.endsWith('index.html')) data = data.toString('utf8').replace('__UNVIBE_TOKEN__', TOKEN);
        send(res, 200, data, TYPES[path.extname(target)] || 'application/octet-stream');
      } catch (e) {
        send(res, e.status || 500, { error: e.message || String(e) });
      }
    });
    let tries = 0;
    server.on('error', (e) => { if (e.code === 'EADDRINUSE' && tries++ < 20) server.listen(++port, host); else reject(e); });
    server.listen(port, host, () => { startBackground(); resolve({ server, url: `http://127.0.0.1:${server.address().port}/` }); });
  });
}
