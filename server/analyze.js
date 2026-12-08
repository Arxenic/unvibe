// AI work: (1) map the whole app and plan the lessons, (2) explain one lesson's code when it's opened.
import crypto from 'node:crypto';
import path from 'node:path';
import { DIRS, loadSettings, readJSON, writeJSON } from './config.js';
import { callClaude, callCodex, callOpencode, codexLimitsSnapshot, probeClaude } from './providers.js';
import { repoDigest, readLines } from './scan.js';
import * as usage from './usage.js';
import { newJob, step, fail } from './jobs.js';
import { isExhausted } from './router.js';
import fs from 'node:fs';
import * as freeai from './freeai.js';

const LAYERS = ['setup', 'database', 'data', 'auth', 'server', 'logic', 'ui', 'styles', 'tests', 'deploy'];
const str = { type: 'string' };
const int = { type: 'integer' };
const arr = (items) => ({ type: 'array', items });
const obj = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });

export const ANALYSIS_SCHEMA = obj({
  summary: str,
  stack: obj({ languages: arr(str), frontend: str, backend: str, database: str, auth: str, other: arr(str), run: arr(str) }),
  layers: arr(obj({ layer: { type: 'string', enum: LAYERS }, files: arr(obj({ path: str, role: str })) })),
  flows: arr(obj({ name: str, steps: arr(obj({ path: str, what: str })) })),
  findings: arr(obj({ kind: { type: 'string', enum: ['security', 'performance', 'bug', 'maintainability'] }, title: str, path: str, detail: str })),
  chapters: arr(obj({ title: str, lessons: arr(obj({ title: str, path: str, startLine: int, endLine: int, goal: str, concepts: arr(str) })) })),
});

export const LESSON_SCHEMA = obj({
  overview: str,
  blocks: arr(obj({ startLine: int, endLine: int, title: str, what: str, why: str, ifRemoved: str, spec: str, typeIt: { type: 'boolean' }, related: arr(str) })),
  gapLines: arr(int),
  quiz: arr(obj({ question: str, options: arr(str), answer: int, explain: str })),
});

const LEVEL_TEXT = {
  new: 'The learner has never written code. Define every term the first time it appears. Short sentences.',
  read: 'The learner can read some code but did not write this app; an AI did. Explain the why, not just the what.',
  write: 'The learner writes code but is new to this stack. Be concise and focus on framework conventions and design decisions.',
};

const ANALYSIS_SYSTEM = `You are Unvibe, a patient senior developer who turns a person's own app (often written by an AI for them) into a course where they rebuild it by hand.
You receive a compact description of a repository: file list, manifests, and outlines. Produce a map of the app and an ordered lesson plan.
Rules:
- Use only file paths that appear in the file list. Never invent files, routes, tables or problems.
- layers: put every important file in exactly one layer (setup = manifests/config/env examples, database = schema/migrations/models, data = data-access/queries/ORM client, auth, server = routes/controllers/API handlers, logic = services/utils/business rules, ui = pages/components/templates, styles, tests, deploy). role = 3-8 plain words.
- flows: 3-6 of the most important things a user does in this app, each traced through real files in the order a request travels (UI -> client call -> server route -> logic -> data -> database, then back). what = one sentence.
- findings: only issues you can actually see evidence of in the provided text (for example a committed .env, a route with no auth check visible in its outline, secrets in client code). It's fine to return none.
- chapters/lessons: order by dependency, the way a developer would build it from zero: run it locally -> data model -> data access -> auth -> server routes -> business logic -> UI -> deploy. Skip what the app doesn't have. One lesson = one file, or one part of a big file. Use startLine 0 and endLine 0 for a whole file. Split files over 160 lines into parts of 60-150 lines using real line numbers. Skip generated files, lockfiles, trivial config and duplicates. 8-40 lessons in total, focused on files that teach how the app works.
- concepts: 1-4 short programming concepts the lesson teaches (e.g. "route handler", "foreign key", "useEffect").
- summary: 2-3 plain sentences for the learner on what the app does and how it is built. Don't mention this input, outlines or what was missing from them.
- When splitting a big file, cut just before a top-level declaration using the outline line numbers.
- stack.run: the commands to install and start it locally, from the manifests.`;

const LESSON_SYSTEM = `You are Unvibe, a patient senior developer teaching someone to rebuild their own app line by line. They will type this code by hand.
You receive one file (or part of one) with line numbers, plus context about the app.
Rules:
- blocks: split the code into consecutive meaningful blocks covering every non-blank line, in order, using the given line numbers. Usually 1-8 lines per block; imports can be grouped.
  title: short name of what the block does. what: what it does (1-2 sentences). why: why it's here in THIS app (refer to other files when useful). ifRemoved: what concretely breaks if deleted. spec: an instruction a learner could write the block from without seeing it (plain English, mention exact names they must use). related: file paths from the app that this block connects to (may be empty).
  typeIt: false only for blocks with nothing to learn from typing: long data literals, long comments or license headers, generated content, big static markup or copy. Those are filled in for the learner automatically. Everything with logic is true.
- gapLines: the 15-30% most important lines to hide in "fill the gaps" mode (logic, conditions, data calls), never blank lines or closing brackets.
- quiz: exactly 2 multiple-choice questions about why this code works the way it does in this app (not trivia). 3 options each, answer = index of the correct option, explain = one sentence.
- Never invent code that isn't shown. Be accurate about the language and framework.`;

// ---------------- jobs ----------------
export { getJob } from './jobs.js';

export const projectDir = (id) => path.join(DIRS.projects, id);
export const loadMeta = (id) => readJSON(path.join(projectDir(id), 'meta.json'));
export const loadInventory = (id) => readJSON(path.join(projectDir(id), 'inventory.json'));
export const loadAnalysis = (id) => readJSON(path.join(projectDir(id), 'analysis.json'));

export const WHO = new Proxy({ claude: 'Claude', codex: 'ChatGPT', opencode: 'the free model' }, { get: (t, k) => t[k] || freeai.byId(k)?.name });
const isFreeProvider = (p) => p === 'opencode' || freeai.isFree(p);

async function readLimits(provider, settings) {
  if (provider === 'codex') return codexLimitsSnapshot();
  if (isFreeProvider(provider)) return null; // free models: no plan limit to read
  return probeClaude(settings);
}

async function callAI(provider, settings, opts) {
  if (provider === 'codex') return callCodex(settings, opts);
  if (provider === 'opencode') return callOpencode(settings, opts);
  if (freeai.isFree(provider)) return freeai.call(provider, opts);
  return callClaude(settings, opts);
}

// --------------- estimate helpers ---------------
export function analysisPlan(id, scope, provider) {
  const meta = loadMeta(id), inv = loadInventory(id);
  const budget = freeai.byId(provider)?.budget;
  const digest = repoDigest(meta, inv, { scope, ...(budget ? { maxChars: budget } : {}) });
  const files = inv.totals.codeFiles;
  return { digest, trimmed: /more files omitted/.test(digest) || (!!budget && digest.length >= budget * 0.9), calls: [{ inChars: digest.length + ANALYSIS_SYSTEM.length + 4000, outTokens: Math.min(14000, 3000 + files * 90), model: loadSettings().claudeModels.analysis }] };
}

export function lessonCalls(chars) {
  const s = loadSettings();
  return [{ inChars: chars + LESSON_SYSTEM.length + 3000, outTokens: Math.min(9000, 1200 + chars / 5), model: s.claudeModels.lesson }];
}

function guardCap(provider, est, settings) {
  if (est.free) return null;
  const now = usage.snapshot(provider);
  if (now?.weekly != null && now.weekly + est.weekly > settings.weeklyCap) {
    return `This would take your weekly limit from ${now.weekly}% to about ${Math.round(now.weekly + est.weekly)}%, past your ${settings.weeklyCap}% cap. Raise the cap in Settings or pick a smaller scope.`;
  }
  return null;
}

// --------------- analysis job (tries the learner's AIs in order) ---------------
const short = (e) => String(e || '').replace(/\s+/g, ' ').slice(0, 140);
const cap1 = (w) => w[0].toUpperCase() + w.slice(1);
function estimateOne(provider, calls) { return isFreeProvider(provider) ? freeai.freeEstimate(provider, 1) : usage.estimate(provider, calls); }
function modelFor(provider, settings, task) {
  if (provider === 'codex') return settings.codexModel || undefined;
  if (isFreeProvider(provider)) return undefined;
  return settings.claudeModels[task] || 'sonnet';
}

export function startAnalysis(id, { order = [], scope = 'all', force = false }) {
  const settings = loadSettings();
  if (!order.length) return { error: 'No AI is connected yet. Sign in to Claude or ChatGPT, or connect a free AI.' };
  const plans = Object.fromEntries(order.map((p) => [p, analysisPlan(id, scope, p)]));
  const capped = order.map((p) => [p, force ? null : guardCap(p, estimateOne(p, plans[p].calls), settings)]);
  const usable = capped.filter(([, b]) => !b).map(([p]) => p);
  if (!usable.length) return { error: capped[0][1] };
  const est = estimateOne(usable[0], plans[usable[0]].calls);
  const job = newJob('analysis', id, ['Reading the repo', `${cap1(WHO[usable[0]])} is mapping your app and planning lessons`, 'Checking the plan against your files', 'Saving']);
  (async () => {
    try {
      step(job, 0, 'done', `${Math.round(plans[usable[0]].digest.length / 1000)}k characters`);
      step(job, 1);
      const tried = [];
      for (let i = 0; i < usable.length; i++) {
        const provider = usable[i], plan = plans[provider], next = usable[i + 1];
        job.steps[1].label = `${cap1(WHO[provider])} is mapping your app and planning lessons`;
        const before = await readLimits(provider, settings);
        if (before) usage.setSnapshot(provider, before);
        const model = modelFor(provider, settings, 'analysis');
        const r = await callAI(provider, settings, {
          system: ANALYSIS_SYSTEM + '\n' + (LEVEL_TEXT[settings.level] || '') + (freeai.byId(provider)?.small ? '\nThis model has a small context: plan at most 16 lessons, at most 4 flows, and keep every text field short.' : ''),
          prompt: plan.digest, schema: ANALYSIS_SCHEMA, model, effort: 'medium',
          onModel: (m) => { job.steps[1].note = `using ${m}`; },
        });
        usage.record({ provider, model, task: 'analysis', projectId: id, usage: r.usage });
        if (!r.ok || !r.data) {
          tried.push(`${WHO[provider]}: ${short(r.error || 'unusable answer')}`);
          if (next) { job.steps[1].note = `${WHO[provider]} couldn’t (${short(r.error)}). Switching to ${WHO[next]}…`; continue; }
          throw new Error('None of your AIs could do it. ' + tried.join(' · '));
        }
        step(job, 1, 'done', `${WHO[provider]}${tried.length ? ` (after ${tried.map((t) => t.split(':')[0]).join(', ')} couldn’t)` : ''}`);
        step(job, 2);
        const analysis = cleanAnalysis(id, r.data);
        Object.assign(analysis, { provider, model: r.usage?.model || model || 'default', scope, createdAt: new Date().toISOString(), tried });
        step(job, 2, 'done', `${analysis.lessons.length} lessons, ${analysis.flows.length} flows`);
        step(job, 3);
        if (isFreeProvider(provider)) {
          analysis.used = { free: true, trimmed: plan.trimmed };
          step(job, 3, 'done', 'free');
        } else {
          let after = r.usage?.limits;
          if (provider === 'claude') after = await readLimits(provider, settings) || after;
          usage.setSnapshot(provider, after);
          const delta = usage.calibrate(provider, before, after, r.usage?.units);
          analysis.used = { estimateWeekly: est.weekly, actualWeekly: delta?.weekly ?? null, before: before?.weekly ?? null, after: after?.weekly ?? null };
          step(job, 3, 'done', delta?.weekly != null ? `${delta.weekly}% of weekly ${WHO[provider]} (${before.weekly}% → ${after.weekly}%)` : '');
        }
        writeJSON(path.join(projectDir(id), 'analysis.json'), analysis);
        job.status = 'done';
        return;
      }
    } catch (e) { fail(job, e); }
  })();
  return { job, estimate: est, order: usable, skipped: capped.filter(([, b]) => b).map(([p]) => p) };
}

function splitRange(meta, p, s, e) {
  const len = e - s + 1;
  if (len <= 170) return [[s, e]];
  let lines = [];
  try { lines = readLines(meta, p); } catch {}
  const n = Math.ceil(len / 140), size = Math.ceil(len / n);
  const parts = [];
  let start = s;
  for (let k = 1; k < n; k++) {
    let cut = s + k * size - 1;
    // nearest blank line within 25 lines, so a part doesn't end mid-function
    for (let d = 0; d <= 25; d++) {
      if (lines[cut + d] !== undefined && lines[cut + d].trim() === '' && cut + d < e) { cut = cut + d; break; }
      if (lines[cut - d] !== undefined && lines[cut - d].trim() === '' && cut - d > start) { cut = cut - d; break; }
    }
    parts.push([start, cut]); start = cut + 1;
  }
  parts.push([start, e]);
  return parts;
}

function cleanAnalysis(id, a) {
  const meta = loadMeta(id);
  const inv = loadInventory(id);
  const byPath = new Map(inv.files.map((f) => [f.path, f]));
  const fix = (p) => {
    if (!p) return null;
    p = String(p).replace(/\\/g, '/').replace(/^\.\//, '');
    if (byPath.has(p)) return p;
    const hit = inv.files.find((f) => f.path.endsWith('/' + p));
    return hit ? hit.path : null;
  };
  const layers = {};
  for (const L of a.layers || []) {
    for (const f of L.files || []) {
      const p = fix(f.path);
      if (p && !Object.values(layers).flat().some((x) => x.path === p)) (layers[L.layer] ||= []).push({ path: p, role: f.role });
    }
  }
  const flows = (a.flows || []).map((fl) => ({ name: fl.name, steps: (fl.steps || []).map((s) => ({ ...s, path: fix(s.path) })).filter((s) => s.path) })).filter((f) => f.steps.length >= 2);
  const findings = (a.findings || []).map((f) => ({ ...f, path: fix(f.path) || f.path }));
  for (const env of inv.committedEnv) {
    if (!findings.some((f) => f.path === env)) findings.unshift({ kind: 'security', title: 'An .env file is committed', path: env, detail: 'Env files usually hold passwords and API keys. Anyone with access to the repo can read them, including in old commits. Unvibe did not read its contents.' });
  }
  const lessons = [];
  const chapters = [];
  let n = 0;
  for (const ch of a.chapters || []) {
    const ids = [];
    for (const l of ch.lessons || []) {
      const p = fix(l.path); if (!p) continue;
      const total = byPath.get(p).lines;
      let s = Math.max(1, l.startLine || 1), e = l.endLine && l.endLine >= s ? Math.min(l.endLine, total) : total;
      // keep each lesson typeable: split anything still over 170 lines into even parts, cut at blank lines
      const parts = splitRange(meta, p, s, e);
      parts.forEach(([ps, pe], k) => {
        const lid = 'L' + (++n);
        lessons.push({ id: lid, chapter: chapters.length, title: parts.length > 1 ? `${l.title} (part ${k + 1})` : l.title, path: p, startLine: ps, endLine: pe, goal: l.goal, concepts: l.concepts || [] });
        ids.push(lid);
      });
    }
    if (ids.length) chapters.push({ title: ch.title, lessons: ids });
  }
  return { summary: a.summary, stack: a.stack, layers, flows, findings, chapters, lessons };
}

// --------------- lesson job ---------------
export function lessonSource(id, lessonId) {
  const meta = loadMeta(id), an = loadAnalysis(id);
  const lesson = an?.lessons.find((l) => l.id === lessonId);
  if (!lesson) return null;
  const all = readLines(meta, lesson.path);
  const lines = all.slice(lesson.startLine - 1, lesson.endLine).map((l) => l.replace(/\t/g, '    ').replace(/\s+$/, ''));
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return { lesson, lines, totalLines: all.length };
}

export const lessonFile = (id, lid) => path.join(projectDir(id), 'lessons', lid + '.json');

function lessonPrompt(id, src) {
  const an = loadAnalysis(id);
  const flows = an.flows.filter((f) => f.steps.some((s) => s.path === src.lesson.path)).map((f) => `${f.name}: ` + f.steps.map((s) => s.path).join(' -> ')).join('\n');
  const numbered = src.lines.map((l, i) => `${String(src.lesson.startLine + i).padStart(4)} | ${l}`).join('\n');
  return `App: ${an.summary}\nStack: ${JSON.stringify(an.stack)}\nFlows through this file:\n${flows || '(none)'}\n` +
    `Other files in the app: ${Object.values(an.layers).flat().map((f) => f.path).slice(0, 80).join(', ')}\n\n` +
    `Lesson: ${src.lesson.title}. Goal: ${src.lesson.goal}\nFile: ${src.lesson.path} (lines ${src.lesson.startLine}-${src.lesson.startLine + src.lines.length - 1} of ${src.totalLines})\n\n${numbered}`;
}

// Explains one lesson, trying `order` in turn. Returns { provider, blocks } or throws with what was tried.
async function explainLesson(id, lessonId, order, settings, { onNote, skip } = {}) {
  const src = lessonSource(id, lessonId);
  if (!src) throw new Error('Lesson not found');
  const prompt = lessonPrompt(id, src);
  const tried = [];
  for (const provider of order) {
    if (skip?.has(provider)) continue;
    if (!isFreeProvider(provider) && guardCap(provider, usage.estimate(provider, lessonCalls(prompt.length)), settings)) { tried.push(`${WHO[provider]}: over your cap`); continue; }
    onNote?.(`${WHO[provider]}…`);
    const model = modelFor(provider, settings, 'lesson');
    const r = await callAI(provider, settings, { system: LESSON_SYSTEM + '\n' + (LEVEL_TEXT[settings.level] || ''), prompt, schema: LESSON_SCHEMA, model, effort: 'low', onModel: (m) => onNote?.(`${WHO[provider]} · ${m}`) });
    usage.record({ provider, model, task: 'lesson', projectId: id, usage: r.usage });
    if (r.usage?.limits && !isFreeProvider(provider)) usage.setSnapshot(provider, r.usage.limits);
    if (!r.ok || !r.data) {
      tried.push(`${WHO[provider]}: ${short(r.error || 'unusable answer')}`);
      if (skip && isExhausted(r.error)) skip.add(provider); // tell the other workers right away
      continue;
    }
    const first = src.lesson.startLine, last = first + src.lines.length - 1;
    const d = r.data;
    const blocks = (d.blocks || []).map((b) => ({ ...b, startLine: Math.max(first, b.startLine), endLine: Math.min(last, Math.max(b.startLine, b.endLine)) }))
      .filter((b) => b.startLine <= last && b.endLine >= first).sort((x, y) => x.startLine - y.startLine);
    if (!blocks.length) { tried.push(`${WHO[provider]}: explained nothing`); continue; }
    const gapLines = [...new Set((d.gapLines || []).filter((n) => n >= first && n <= last && src.lines[n - first].trim().length > 2))];
    const quiz = (d.quiz || []).filter((q) => q.options?.length >= 2 && q.answer >= 0 && q.answer < q.options.length).slice(0, 3);
    writeJSON(lessonFile(id, lessonId), { overview: d.overview, blocks, gapLines, quiz, provider, model: r.usage?.model || model || 'default', createdAt: new Date().toISOString(), tried });
    return { provider, blocks: blocks.length, tried };
  }
  const e = new Error(tried.length ? tried.join(' · ') : 'No AI available.');
  e.tried = tried;
  throw e;
}

export function startLesson(id, lessonId, { order = [] } = {}) {
  const settings = loadSettings();
  if (!order.length) return { error: 'No AI is connected yet.' };
  const src = lessonSource(id, lessonId);
  if (!src) return { error: 'Lesson not found' };
  const est = estimateOne(order[0], lessonCalls(lessonPrompt(id, src).length));
  const job = newJob('lesson', id, [`Explaining ${src.lesson.path.split('/').pop()}`, 'Checking the explanation against the code']);
  (async () => {
    try {
      step(job, 0);
      const r = await explainLesson(id, lessonId, order, settings, { onNote: (n) => { job.steps[0].note = n; } });
      step(job, 0, 'done', `by ${WHO[r.provider]}${r.tried.length ? ` (after ${r.tried.map((t) => t.split(':')[0]).join(', ')} couldn’t)` : ''}`);
      step(job, 1, 'done', `${r.blocks} explained blocks`);
      job.status = 'done';
    } catch (e) { fail(job, new Error('None of your AIs could explain this part. ' + e.message)); }
  })();
  return { job, estimate: est };
}

// Gets several lessons ready at once: one worker per AI, so free limits add up.
export function startBatch(id, lessonIds, { order = [], maxParallel = 4 } = {}) {
  const settings = loadSettings();
  const todo = lessonIds.filter((lid) => !fs.existsSync(lessonFile(id, lid)));
  if (!order.length) return { error: 'No AI is connected yet.' };
  if (!todo.length) return { error: 'Those lessons are already explained.' };
  const an = loadAnalysis(id);
  const title = (lid) => { const l = an.lessons.find((x) => x.id === lid); return `${lid.slice(1)}. ${l?.title || lid}`; };
  const job = newJob('batch', id, todo.map(title));
  job.workers = order.slice(0, Math.min(maxParallel, order.length, todo.length));
  const queue = todo.map((lid, i) => ({ lid, i }));
  const out = new Set(); // AIs that ran out during this batch
  const counts = {};
  const worker = async (home) => {
    for (;;) {
      const item = queue.shift(); if (!item) return;
      const mine = [home, ...order.filter((p) => p !== home)];
      if (mine.every((p) => out.has(p))) { step(job, item.i, 'error', 'all your AIs are out for now'); continue; }
      step(job, item.i, 'doing', `${WHO[home]}…`);
      try {
        const r = await explainLesson(id, item.lid, mine, settings, { skip: out, onNote: (n) => { job.steps[item.i].note = n; } });
        counts[r.provider] = (counts[r.provider] || 0) + 1;
        for (const t of r.tried) { const who = order.find((p) => t.startsWith(WHO[p] + ':')); if (who && isExhausted(t)) out.add(who); }
        step(job, item.i, 'done', `by ${WHO[r.provider]}`);
      } catch (e) {
        for (const t of e.tried || []) { const who = order.find((p) => t.startsWith(WHO[p] + ':')); if (who && isExhausted(t)) out.add(who); }
        step(job, item.i, 'error', short(e.message));
      }
    }
  };
  (async () => {
    await Promise.all(job.workers.map((w) => worker(w)));
    const failed = job.steps.filter((s) => s.state === 'error').length;
    job.summary = { byAI: Object.entries(counts).map(([p, n]) => ({ id: p, name: WHO[p], n })), failed, ranOut: [...out].map((p) => WHO[p]) };
    job.status = failed === job.steps.length ? 'error' : 'done';
    if (job.status === 'error') job.error = 'None of the lessons could be explained. ' + (job.summary.ranOut.length ? `Out for now: ${job.summary.ranOut.join(', ')}.` : '');
  })();
  return { job };
}
