// AI work: (1) map the whole app and plan the lessons, (2) explain one lesson's code when it's opened.
import { cleanFunctions } from '../web/lessonview.js';
import crypto from 'node:crypto';
import path from 'node:path';
import { DIRS, loadSettings, readJSON, writeJSON } from './config.js';
import { callClaude, callCodex, codexLimitsSnapshot, probeClaude } from './providers.js';
import { repoDigest, readLines } from './scan.js';
import * as usage from './usage.js';
import { newJob, step, fail } from './jobs.js';
import { isExhausted } from './router.js';
import fs from 'node:fs';
import * as freeai from './freeai.js';
import { projectCommands, generators, lineFacts, describe, dependencyFacts } from './setup.js';
import { TOOLS, fileWhat, breakdown, toolOf, createsOf, packagesOf, plainPackage } from './glossary.js';
import { complexity, plan as tierPlan, TIERS, EFFORT_OUT } from './budget.js';
export { complexity };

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
  quiz: arr(obj({ question: str, options: arr(str), answer: int, explain: str, whyWrong: arr(str), lines: arr(int) })),
  // Optional in practice: lessons saved before this field existed, and AIs that skip it, simply have none.
  functions: arr(obj({ name: str, startLine: int, endLine: int, purpose: str, inputs: arr(str), returns: str, sideEffects: str, calledBy: arr(str) })),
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
  typeIt: true for everything a person wrote, including config files and package lists (the learner learns by typing them). false only for machine-generated content (lock files, build output, base64, long generated data dumps). Those are filled in automatically.
- Package lists (package.json, composer.json, requirements.txt): one block per package line (two or three only if they are clearly one thing, like react + react-dom). Use the "Package facts" given: say whether it is front end, back end or a developer tool, what the package is in one plain sentence, and where this app uses it (file names). In why, name the command that added it (for example "Added with npm install x" or "Added by npx shadcn add checkbox"), so the learner knows nobody types these lines by hand in real life. Explain other keys (scripts, name, type, autoload…) in plain words.
- gapLines: the 15-30% most important lines to hide in "fill the gaps" mode (logic, conditions, data calls), never blank lines or closing brackets.
- functions: one entry for each function, method, route handler or component DEFINED in the shown lines (skip anonymous one-line callbacks; return [] if there are none). name = its name. startLine/endLine = its first and last line using the given numbers. purpose = what it is FOR in this app, in one plain sentence (the job it does, not a line-by-line description). inputs = each parameter as "name: what it is". returns = what it gives back, or "nothing". sideEffects = anything it changes outside itself (database write, network call, file, global state, redirect) or "none". calledBy = where it is used in this app, only if visible in the given context, else []. Keep every functions field to one short sentence.
- quiz: exactly 3 multiple-choice questions about why this code works the way it does in this app (not trivia). 3 options each, answer = index of the correct option. explain = 2-3 plain sentences that teach: why the answer is right in THIS app, naming the lines and what would go wrong otherwise. whyWrong = one short sentence per option saying why that option is wrong (empty string for the correct one). lines = the line numbers the question is about.
- Never invent code that isn't shown. Be accurate about the language and framework.`;

// ---------------- jobs ----------------
export { getJob } from './jobs.js';

export const projectDir = (id) => path.join(DIRS.projects, id);
export const loadMeta = (id) => readJSON(path.join(projectDir(id), 'meta.json'));
export const loadInventory = (id) => readJSON(path.join(projectDir(id), 'inventory.json'));
const rawAnalysis = (id) => readJSON(path.join(projectDir(id), 'analysis.json'));
// The saved plan, plus "command lessons" (C1, C2…) worked out from the repo: how it was created,
// which packages were added, which files were generated, how to run it. They come first.
const cmdCache = new Map();
function commandInfo(id) {
  const meta = loadMeta(id); if (!meta) return { lessons: [], gens: [] };
  const an = rawAnalysis(id);
  const key = meta.scannedAt + '|' + (an?.createdAt || '');
  const c = cmdCache.get(id);
  if (c && c.key === key) return c;
  let lessons = [], gens = [];
  try {
    const inv = loadInventory(id);
    gens = generators(meta, inv);
    const lessonFiles = new Set((an?.lessons || []).map((l) => l.path));
    const attached = new Set(gens.flatMap((g) => g.writes).filter((w) => lessonFiles.has(w)));
    lessons = projectCommands(meta, inv, attached);
  } catch {}
  const out = { key, lessons, gens };
  cmdCache.set(id, out);
  return out;
}
export const commandLessons = (id) => commandInfo(id).lessons;
// "Start with this command": the generator that created a lesson's file (only on its first part)
function generatorOf(id, lesson) { return lesson.startLine <= 1 ? commandInfo(id).gens.find((g) => g.writes.includes(lesson.path)) || null : null; }
export function loadAnalysis(id) {
  const an = rawAnalysis(id); if (!an) return an;
  const cl = commandLessons(id); if (!cl.length) return an;
  const lessons = cl.map((l, i) => ({ id: 'C' + (i + 1), chapter: 0, kind: 'commands', title: l.title, path: 'Terminal', startLine: 1, endLine: l.commands.length, goal: 'Type the commands a developer ran to set this project up, and see what each one does.', concepts: l.concepts || ['terminal'] }));
  return { ...an,
    chapters: [{ title: 'Commands: how this project was set up', lessons: lessons.map((l) => l.id) }, ...an.chapters],
    lessons: [...lessons, ...an.lessons.map((l) => { const g = generatorOf(id, l); return { ...l, chapter: l.chapter + 1, ...(g ? { command: { cmd: g.cmd, title: g.title, what: g.what, why: g.why } } : {}) }; })] };
}
export const isCommandLesson = (lid) => /^C\d+$/.test(lid);
// Command lessons are explained from the repo itself plus a plain-language glossary (no AI needed):
// word by word, what the tool is, what each created file is for, and what each package does.
export function commandDetail(id, lid) {
  const l = commandLessons(id)[+lid.slice(1) - 1]; if (!l) return null;
  const inv = loadInventory(id);
  const have = new Set(inv.files.map((f) => f.path));
  const dirs = new Set(inv.files.flatMap((f) => f.path.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/') + '/')));
  const exists = (p) => (p.endsWith('/') ? dirs.has(p) : have.has(p));
  const shownTools = new Set();
  const ctx = have.has('artisan') ? 'laravel' : [...have].some((p) => /^next\.config/.test(p)) ? 'next' : null;
  const blocks = l.commands.map((c, i) => {
    const k = toolOf(c.cmd);
    const created = createsOf(c.cmd);
    const isStarter = created.length > 0;
    const files = [...new Set([...created.filter(exists), ...(c.writes || []).filter((w) => !created.length && exists(w))])]
      .map((p) => ({ path: p, what: fileWhat(p, ctx) })).filter((f) => f.what);
    const pk = packagesOf(c.cmd);
    // explain each tool once per lesson (the first command that uses it), so the panel doesn't repeat itself
    const tool = k && TOOLS[k] && !shownTools.has(k) && k !== 'terminal' ? TOOLS[k] : null;
    if (tool) shownTools.add(k);
    return { startLine: i + 1, endLine: i + 1, title: c.title, what: c.what,
      why: isStarter && k && TOOLS[k] ? `Writing these setup files by hand is slow and easy to get wrong, so every ${TOOLS[k].name} project starts from this starter. You then add your own pages and code on top.` : c.why,
      ifRemoved: isStarter ? 'Nothing after it works: there is no project folder yet, so every later command fails.' : c.writes?.length ? `It writes or changes ${c.writes.join(', ')}. Skip it and those won’t exist (or won’t have these packages), so later steps fail.` : 'Later commands depend on it, so they would fail or run in the wrong place.',
      spec: `${c.title}. ${c.what}`, typeIt: true, related: (c.writes || []).filter((w) => !w.endsWith('/') && exists(w)),
      parts: breakdown(c.cmd), tool, files, creates: isStarter || /^(mkdir|npx shadcn\S* add|php artisan make:|npx supabase (functions|migration) new)/.test(c.cmd), packages: pk ? pk.names.map((name) => ({ name, manager: pk.manager })) : [] };
  });
  return { overview: 'The commands a developer types to set up this project. Each one writes files for you, so nobody types those setup files by hand.',
    blocks, gapLines: blocks.filter((_, i) => i % 3 === 1).map((b) => b.startLine), quiz: commandQuiz(blocks, lid), kind: 'commands', provider: 'unvibe', model: 'from your repo' };
}
// Adds what each package is (from npm / Packagist / PyPI), whether it's front end or back end, and where it's used.
export async function enrichCommandDetail(id, detail) {
  if (!detail?.blocks.some((b) => b.packages?.length)) return detail;
  const facts = Object.values(dependencyFacts(loadMeta(id), loadInventory(id)));
  const want = {};
  for (const b of detail.blocks) for (const p of b.packages) {
    const f = facts.find((x) => x.name === p.name && (p.manager === 'npm' ? /package\.json$/ : p.manager === 'composer' ? /composer\.json$/ : /requirements|pyproject/).test(x.manifest));
    if (f) want[f.manifest + ':' + f.name] = f;
  }
  await describe(want).catch(() => {});
  for (const b of detail.blocks) b.packages = b.packages.map((p) => {
    const f = Object.values(want).find((x) => x.name === p.name);
    return f ? { ...p, side: f.side, dev: f.dev, what: f.description, usedIn: f.usedIn.slice(0, 3), note: f.note } : p;
  });
  return detail;
}
// Checkpoint questions for command lessons, built from the glossary and the repo (no AI needed).
// Returns the whole bank in a fixed shuffled order; the learner sees 3 at a time and can ask for more.
// Every question says why the right answer is right and why each other option is wrong.
const qid = (q) => 'q' + [...q].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(36);
function commandQuiz(blocks, seedKey) {
  let seed = [...seedKey].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const shuffle = (a) => a.map((x) => [rnd(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  const fileOf = (p) => ({ text: fileWhat(p), about: p });
  const otherFiles = ['package.json', 'composer.json', '.env', 'node_modules/', 'public/', 'src/pages/', 'routes/', 'database/migrations/', 'vendor/', 'tsconfig.json', 'index.html', 'artisan', 'requirements.txt'].map(fileOf);
  const toolOpts = Object.values(TOOLS).map((t) => ({ text: t.what, about: t.name }));
  const qs = [], seen = new Set();
  // right: { text, about, explain }, pool: [{ text, about }]
  const ask = (question, right, pool, lines = []) => {
    if (!right.text || seen.has(question)) return;
    const wrong = shuffle(pool.filter((w) => w.text && w.text !== right.text && w.about !== right.about)).slice(0, 2);
    if (wrong.length < 2) return;
    seen.add(question);
    const opts = shuffle([right, ...wrong]);
    qs.push({ id: qid(question), question, options: opts.map((o) => o.text), answer: opts.indexOf(right), explain: right.explain || right.text,
      whyWrong: opts.map((o) => (o === right ? '' : `That describes ${o.about}, not this.`)), lines, source: 'unvibe' });
  };
  const lineOf = (pred) => blocks.filter(pred).map((b) => b.startLine);
  // tools used in this lesson
  for (const b of blocks) if (b.tool) {
    const use = blocks.filter((x) => x.tool?.name === b.tool.name || x.parts?.[0]?.text?.includes(b.tool.name.toLowerCase()));
    ask(`What is ${b.tool.name}?`, { text: b.tool.what, about: b.tool.name, explain: `${b.tool.what} In this project you use it on line ${b.startLine}: ${b.title.toLowerCase()}.` }, toolOpts, use.map((x) => x.startLine));
  }
  // files the commands create or change
  for (const b of blocks) for (const f of b.files || []) {
    const cmd = b.parts?.map((x) => x.text).join(' ') || '';
    ask(`What is ${f.path} for?`, { text: f.what, about: f.path, explain: `${f.what} ${b.creates ? 'It is created by' : 'It is changed by'} the command on line ${b.startLine}${cmd ? ` (${cmd})` : ''}, so you never write it from scratch.` }, otherFiles, [b.startLine]);
  }
  // packages
  const pkgs = blocks.flatMap((b) => (b.packages || []).map((p) => ({ ...p, line: b.startLine })));
  const pkgOpts = pkgs.map((p) => ({ text: plainPackage(p.name), about: p.name })).filter((o) => o.text);
  for (const p of pkgs) {
    const t = plainPackage(p.name); if (!t) continue;
    const side = p.dev ? 'a developer tool (used while building, not shipped to users)' : p.manager === 'composer' || p.manager === 'pip' ? 'a back-end package (it runs on the server)' : 'a JavaScript package';
    ask(`What does ${p.name} do?`, { text: t, about: p.name, explain: `${t} It is ${side}, added on line ${p.line}. The package manager downloads it and writes it into the project’s package list for you.` }, pkgOpts, [p.line]);
  }
  // the commands themselves
  const cmdOpts = blocks.map((b) => ({ text: b.what, about: `the “${b.title}” step` }));
  for (const b of blocks) {
    const cmd = b.parts?.map((x) => x.text).join(' ');
    if (!cmd || cmd.length > 70) continue;
    ask(`What does \`${cmd}\` do?`, { text: b.what, about: `the “${b.title}” step`, explain: `${b.what} ${b.why}` }, cmdOpts, [b.startLine]);
  }
  if (blocks.some((b) => b.parts?.[0]?.text === 'cd'))
    ask('Why do you type cd before the next commands?', { text: 'Commands run in the folder your terminal is in, so you move into the project folder first.', about: 'cd', explain: 'A terminal always works inside one folder. Commands like npm install or php artisan look for the project’s files (package.json, artisan) in that folder, so you move into it first with cd (“change directory”).' },
      [{ text: 'It downloads the project’s packages.', about: 'npm install / composer install' }, { text: 'It creates a copy of the project.', about: 'cp or git clone' }, { text: 'It saves your work to GitHub.', about: 'git push' }], lineOf((b) => b.parts?.[0]?.text === 'cd'));
  return shuffle(qs);
}

export const WHO = new Proxy({ claude: 'Claude', codex: 'ChatGPT' }, { get: (t, k) => t[k] || freeai.byId(k)?.name });
const isFreeProvider = (p) => freeai.isFree(p);

async function readLimits(provider, settings) {
  if (provider === 'codex') return codexLimitsSnapshot();
  if (isFreeProvider(provider)) return null; // free models: no plan limit to read
  return probeClaude(settings);
}

async function callAI(provider, settings, opts) {
  if (provider === 'codex') return callCodex(settings, opts);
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

// Estimated calls for explaining a part / rating an explanation, sized by the part's complexity tier.
export function lessonCalls(chars, tier = 'medium', provider = 'claude') {
  const pl = tierPlan(tier, provider, loadSettings());
  // + the per-function list (about one line of output per 40 characters of code, capped)
  const out = (Math.min(9000, 1200 + chars / 5) + Math.min(1500, chars / 40)) * TIERS[tier].explainFactor * (EFFORT_OUT[pl.effort] || 1);
  return [{ inChars: chars + LESSON_SYSTEM.length + 3000, outTokens: Math.round(out), model: pl.model || 'sonnet' }];
}
export function reflectCalls(chars, tier = 'medium', provider = 'claude') {
  const pl = tierPlan(tier, provider, loadSettings());
  return [{ inChars: chars * 1.6 + REFLECT_SYSTEM.length + 2500, outTokens: Math.round(700 * (EFFORT_OUT[pl.effort] || 1)), model: pl.model || 'sonnet' }];
}
// What one call will use: provider, model, thinking effort and the estimate, for the UI.
export function budgetFor(provider, tier, calls) {
  if (!provider) return null;
  const pl = tierPlan(tier, provider, loadSettings());
  return { provider, model: pl.model || (isFreeProvider(provider) ? freeai.connection?.(provider)?.model : null) || null, effort: pl.effort, estimate: isFreeProvider(provider) ? freeai.freeEstimate(provider, calls.length) : usage.estimate(provider, calls) };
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
  if (lesson.kind === 'commands') { const lines = commandLessons(id)[+lessonId.slice(1) - 1].commands.map((c) => c.cmd); return { lesson, lines, totalLines: lines.length }; }
  const all = readLines(meta, lesson.path);
  const lines = all.slice(lesson.startLine - 1, lesson.endLine).map((l) => l.replace(/\t/g, '    ').replace(/\s+$/, ''));
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return { lesson, lines, totalLines: all.length };
}

export const lessonFile = (id, lid) => path.join(projectDir(id), 'lessons', lid + '.json');

// Verified facts about the package lines in this lesson (npm/Packagist/PyPI description, side, where used).
export async function lessonFacts(id, src) {
  if (src.lesson.kind === 'commands') return null;
  const f = lineFacts(loadMeta(id), loadInventory(id), src.lesson.path, src.lines, src.lesson.startLine);
  if (!f) return null;
  await describe(Object.fromEntries(Object.values(f).map((x) => [x.manifest + ':' + x.name, x])));
  return f;
}
function factsText(facts) {
  if (!facts) return '';
  return '\nPackage facts (from the manifests, the code and the package registries; trust these):\n' + Object.entries(facts).map(([ln, f]) =>
    `line ${ln}: ${f.name} | ${f.side}${f.dev ? ' (dev only)' : ''} | ${f.description || 'no registry description'} | used in: ${f.usedIn.join(', ') || 'not imported directly'} | added with: ${f.addedBy || 'n/a'}${f.note ? ' | ' + f.note : ''}`).join('\n') + '\n';
}
function lessonPrompt(id, src, facts) {
  const an = loadAnalysis(id);
  const flows = an.flows.filter((f) => f.steps.some((s) => s.path === src.lesson.path)).map((f) => `${f.name}: ` + f.steps.map((s) => s.path).join(' -> ')).join('\n');
  const numbered = src.lines.map((l, i) => `${String(src.lesson.startLine + i).padStart(4)} | ${l}`).join('\n');
  return `App: ${an.summary}\nStack: ${JSON.stringify(an.stack)}\nFlows through this file:\n${flows || '(none)'}\n` +
    `Other files in the app: ${Object.values(an.layers).flat().map((f) => f.path).slice(0, 80).join(', ')}\n\n` +
    `Lesson: ${src.lesson.title}. Goal: ${src.lesson.goal}\nFile: ${src.lesson.path} (lines ${src.lesson.startLine}-${src.lesson.startLine + src.lines.length - 1} of ${src.totalLines})\n${factsText(facts)}\n${numbered}`;
}

// Explains one lesson, trying `order` in turn. Returns { provider, blocks } or throws with what was tried.
async function explainLesson(id, lessonId, order, settings, { onNote, skip } = {}) {
  const src = lessonSource(id, lessonId);
  if (!src) throw new Error('Lesson not found');
  const prompt = lessonPrompt(id, src, await lessonFacts(id, src).catch(() => null));
  const { tier } = complexity(src.lesson, src.lines);
  const tried = [];
  for (const provider of order) {
    if (skip?.has(provider)) continue;
    if (!isFreeProvider(provider) && guardCap(provider, usage.estimate(provider, lessonCalls(prompt.length, tier, provider)), settings)) { tried.push(`${WHO[provider]}: over your cap`); continue; }
    onNote?.(`${WHO[provider]}…`);
    const pl = tierPlan(tier, provider, settings);
    const model = pl.model;
    const r = await callAI(provider, settings, { system: LESSON_SYSTEM + '\n' + (LEVEL_TEXT[settings.level] || ''), prompt, schema: LESSON_SCHEMA, model, effort: pl.effort, onModel: (m) => onNote?.(`${WHO[provider]} · ${m}`) });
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
    const quiz = (d.quiz || []).filter((q) => q.options?.length >= 2 && q.answer >= 0 && q.answer < q.options.length).slice(0, 4);
    const functions = cleanFunctions(d.functions, first, last);
    writeJSON(lessonFile(id, lessonId), { overview: d.overview, blocks, gapLines, quiz, functions, provider, model: r.usage?.model || model || 'default', createdAt: new Date().toISOString(), tried });
    return { provider, blocks: blocks.length, tried };
  }
  const e = new Error(tried.length ? tried.join(' · ') : 'No AI available.');
  e.tried = tried;
  throw e;
}

export function startLesson(id, lessonId, { order = [] } = {}) {
  const settings = loadSettings();
  if (isCommandLesson(lessonId)) return { error: 'Command lessons are already explained.' };
  if (!order.length) return { error: 'No AI is connected yet.' };
  const src = lessonSource(id, lessonId);
  if (!src) return { error: 'Lesson not found' };
  const est = estimateOne(order[0], lessonCalls(lessonPrompt(id, src).length, complexity(src.lesson, src.lines).tier, order[0]));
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
  const todo = lessonIds.filter((lid) => !isCommandLesson(lid) && !fs.existsSync(lessonFile(id, lid)));
  if (!order.length) return { error: 'No AI is connected yet.' };
  if (!todo.length) return { error: 'Those lessons are already explained.' };
  const an = loadAnalysis(id);
  const title = (lid) => { const l = an.lessons.find((x) => x.id === lid); return `${lid}. ${l?.title || lid}`; };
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


// --------------- "In your own words" (writing-to-learn) ---------------
// Optional: the learner explains the part in their own words; the AI rates it against the real code,
// says what's right, what's missing and why it matters, and what's wrong. They can retry or move on.
export const REFLECT_SCHEMA = obj({
  score: int, verdict: str,
  good: arr(str),
  missing: arr(obj({ point: str, why: str })),
  wrong: arr(obj({ said: str, actually: str })),
  nextTry: str,
});
const REFLECT_SYSTEM = `You are Unvibe, a kind but honest senior developer. The learner just typed a part of their own app and then explained it in their own words.
Judge their explanation against the actual code (and the reference notes, if given). Reward understanding, not wording or grammar: short, plain explanations that capture the idea score well. English may not be their first language.
- score: 0-10. 9-10 = explains what it does AND why it's in this app AND how it connects to other parts. 6-8 = main idea right, misses an important piece. 3-5 = partly right or vague. 0-2 = wrong or off-topic.
- verdict: one encouraging sentence that names the score's main reason.
- good: what they got right (quote their idea briefly). Can be empty.
- missing: the most important ideas they left out (max 4). why = why that idea matters in THIS app, in plain words.
- wrong: misunderstandings, if any: said = their claim, actually = the correct idea, referring to the code.
- nextTry: one concrete hint for a better explanation, without giving the full answer.
If this is a retry, judge the new text on its own, and mention in verdict if it improved.
Never invent behaviour that isn't in the code.`;
export const reflectFile = (id) => path.join(projectDir(id), 'reflections.json');
export function reflections(id, lid) { const all = readJSON(reflectFile(id), {}); return lid ? all[lid] || [] : all; }

export function startReflect(id, lessonId, text, { order = [] } = {}) {
  const settings = loadSettings();
  text = String(text || '').trim();
  if (text.length < 15) return { error: 'Write at least a sentence about what this part does.' };
  if (text.length > 4000) return { error: 'That’s long. A few sentences is enough.' };
  if (!order.length) return { error: 'Connect an AI to get feedback on your explanation.' };
  const src = lessonSource(id, lessonId); if (!src) return { error: 'Lesson not found' };
  const detail = isCommandLesson(lessonId) ? commandDetail(id, lessonId) : readJSON(lessonFile(id, lessonId));
  const prev = reflections(id, lessonId);
  const numbered = src.lines.map((l, i) => `${String(src.lesson.startLine + i).padStart(4)} | ${l}`).join('\n');
  const notes = detail ? `Reference notes (Unvibe's explanation of this part):\n${detail.overview}\n` + detail.blocks.map((b) => `- lines ${b.startLine}-${b.endLine} ${b.title}: ${b.what} Why: ${b.why}`).join('\n') : '(no reference notes)';
  const prompt = `App: ${loadAnalysis(id)?.summary || ''}\nLesson: ${src.lesson.title}\n${src.lesson.kind === 'commands' ? 'Terminal commands' : 'File: ' + src.lesson.path}\n\n${numbered}\n\n${notes}\n\n` +
    (prev.length ? `Their previous attempt (score ${prev[prev.length - 1].score}/10):\n"""${prev[prev.length - 1].text}"""\n\n` : '') +
    `The learner's explanation in their own words:\n"""${text}"""`;
  const cx = complexity(src.lesson, src.lines);
  const job = newJob('reflect', id, ['Reading your explanation']);
  (async () => {
    step(job, 0);
    const tried = [];
    for (const provider of order) {
      if (!isFreeProvider(provider) && guardCap(provider, usage.estimate(provider, [{ inChars: prompt.length + REFLECT_SYSTEM.length, outTokens: reflectCalls(0, cx.tier, provider)[0].outTokens, model: tierPlan(cx.tier, provider, settings).model || 'sonnet' }]), settings)) { tried.push(`${WHO[provider]}: over your cap`); continue; }
      const pl = tierPlan(cx.tier, provider, settings);
      job.steps[0].note = `${WHO[provider]}${pl.model ? ' · ' + pl.model : ''}…`;
      const model = pl.model;
      const t0 = Date.now();
      const r = await callAI(provider, settings, { system: REFLECT_SYSTEM + '\n' + (LEVEL_TEXT[settings.level] || ''), prompt, schema: REFLECT_SCHEMA, model, effort: pl.effort, maxOut: pl.maxOut });
      usage.record({ provider, model, task: 'reflect', projectId: id, usage: r.usage });
      if (r.usage?.limits && !isFreeProvider(provider)) usage.setSnapshot(provider, r.usage.limits);
      if (!r.ok || !r.data || typeof r.data.score !== 'number') { tried.push(`${WHO[provider]}: ${short(r.error || 'unusable answer')}`); continue; }
      const d = r.data;
      const attempt = { at: new Date().toISOString(), text, score: Math.max(0, Math.min(10, Math.round(d.score))), verdict: d.verdict, good: (d.good || []).slice(0, 5), missing: (d.missing || []).slice(0, 4), wrong: (d.wrong || []).slice(0, 4), nextTry: d.nextTry, provider, model: r.usage?.model || model || null, tier: cx.tier, effort: pl.effort, ms: Date.now() - t0, tokens: r.usage?.tokens || null };
      const all = readJSON(reflectFile(id), {}); (all[lessonId] ||= []).push(attempt); writeJSON(reflectFile(id), all);
      job.result = { attempt, attempts: all[lessonId].length, best: Math.max(...all[lessonId].map((a) => a.score)) };
      step(job, 0, 'done', `by ${WHO[provider]}`); job.status = 'done';
      return;
    }
    fail(job, new Error('None of your AIs could check it. ' + tried.join(' · ')));
  })();
  return { job };
}


// --------------- quiz: question bank, more questions, deeper explanations ---------------
export const QUIZ_CAP = 15; // most questions Unvibe will make for one part
const quizStore = (id) => path.join(projectDir(id), 'quiz.json'); // { [lessonId]: { extra: [], detail: { [qid]: {...} } } }
const withIds = (qs, src) => qs.map((q) => ({ ...q, id: q.id || qid(q.question), source: q.source || src }));
export function quizBank(id, lid) {
  const store = readJSON(quizStore(id), {})[lid] || {};
  let base;
  if (isCommandLesson(lid)) base = commandDetail(id, lid)?.quiz || [];
  else base = withIds(readJSON(lessonFile(id, lid))?.quiz || [], 'ai');
  const extra = withIds(store.extra || [], 'ai');
  const ids = new Set(base.map((q) => q.id));
  const all = [...base, ...extra.filter((q) => !ids.has(q.id))];
  return { questions: all, details: store.detail || {}, canMore: !isCommandLesson(lid) && all.length < QUIZ_CAP, cap: QUIZ_CAP };
}
function saveQuizStore(id, lid, f) { const all = readJSON(quizStore(id), {}); all[lid] = f(all[lid] || {}); writeJSON(quizStore(id), all); }

export const QUIZ_MORE_SCHEMA = obj({ questions: arr(obj({ question: str, options: arr(str), answer: int, explain: str, whyWrong: arr(str), lines: arr(int) })) });
export const QUIZ_DETAIL_SCHEMA = obj({ detail: str, example: str, terms: arr(obj({ term: str, meaning: str })), whyWrong: arr(str) });
const QUIZ_SYSTEM = `You are Unvibe, a patient senior developer teaching someone their own app's code. They learn by building, many have only "vibe coded" with AI.
Write technically correct but simple English: short sentences, define any jargon the first time, refer to the learner's real code and line numbers.`;

// Small AI job with fallback across the learner's AIs (same rules as explanations: caps, tiers, usage).
function smallAIJob({ kind, id, lessonId, tier, level, label, prompt, system, schema, order, outTokens, check, onData }) {
  const settings = loadSettings();
  const cx = tier ? { tier } : (() => { const src = lessonSource(id, lessonId); return complexity(src.lesson, src.lines); })();
  const job = newJob(kind, id, [label]);
  (async () => {
    step(job, 0);
    const tried = [];
    for (const provider of order) {
      const pl = tierPlan(cx.tier, provider, settings);
      if (!isFreeProvider(provider) && guardCap(provider, usage.estimate(provider, [{ inChars: prompt.length + system.length, outTokens, model: pl.model || 'sonnet' }]), settings)) { tried.push(`${WHO[provider]}: over your cap`); continue; }
      job.steps[0].note = `${WHO[provider]}${pl.model ? ' · ' + pl.model : ''}…`;
      const r = await callAI(provider, settings, { system: system + '\n' + (LEVEL_TEXT[level || settings.level] || ''), prompt, schema, model: pl.model, effort: pl.effort, maxOut: Math.max(pl.maxOut || 0, outTokens) });
      usage.record({ provider, model: pl.model, task: kind, projectId: id, usage: r.usage });
      if (r.usage?.limits && !isFreeProvider(provider)) usage.setSnapshot(provider, r.usage.limits);
      if (!r.ok || !r.data || !check(r.data)) { tried.push(`${WHO[provider]}: ${short(r.error || 'unusable answer')}`); continue; }
      try { job.result = onData(r.data, { provider, model: r.usage?.model || pl.model || null, tier: cx.tier }); }
      catch (e) { fail(job, new Error(`The answer came back but couldn’t be saved: ${short(e.message)}`)); return; }
      step(job, 0, 'done', `by ${WHO[provider]}`); job.status = 'done';
      return;
    }
    fail(job, new Error('None of your AIs could do it. ' + tried.join(' · ')));
  })();
  return { job };
}
function codeFor(id, lessonId) {
  const src = lessonSource(id, lessonId);
  const numbered = src.lines.map((l, i) => `${String(src.lesson.startLine + i).padStart(4)} | ${l}`).join('\n');
  return { src, text: `App: ${loadAnalysis(id)?.summary || ''}\nLesson: ${src.lesson.title}\n${src.lesson.kind === 'commands' ? 'Terminal commands the developer ran' : 'File: ' + src.lesson.path}\n\n${numbered}` };
}

// 3 new questions that aren't in the bank yet.
export function startQuizMore(id, lessonId, { order = [] } = {}) {
  if (isCommandLesson(lessonId)) return { error: 'This part has a fixed set of questions.' };
  if (!order.length) return { error: 'Connect an AI to get more questions.' };
  const bank = quizBank(id, lessonId);
  if (bank.questions.length >= QUIZ_CAP) return { error: `That’s the most questions Unvibe makes for one part (${QUIZ_CAP}). Use Back to see earlier ones.` };
  const { src, text } = codeFor(id, lessonId);
  const prompt = `${text}\n\nQuestions the learner already has (do NOT repeat or rephrase these):\n${bank.questions.map((q) => '- ' + q.question).join('\n') || '(none)'}\n\n` +
    `Write 3 NEW multiple-choice questions about different parts or ideas in this code: why it is written this way, what happens if it changes, how it connects to the rest of the app. Not trivia. 3 options each, answer = index of the correct option. explain = 2-3 plain sentences that teach why the answer is right in this app, naming the lines. whyWrong = one short sentence per option (empty string for the correct one). lines = the line numbers (${src.lesson.startLine}-${src.lesson.startLine + src.lines.length - 1}) the question is about. If there is truly nothing new worth asking, return an empty list.`;
  return smallAIJob({ kind: 'quiz', id, lessonId, label: 'Writing new questions', prompt, system: QUIZ_SYSTEM, schema: QUIZ_MORE_SCHEMA, order, outTokens: 1600,
    check: (d) => Array.isArray(d.questions),
    onData: (d) => {
      const have = new Set(bank.questions.map((q) => q.question.trim().toLowerCase()));
      const fresh = withIds(d.questions.filter((q) => q.options?.length >= 2 && q.answer >= 0 && q.answer < q.options.length && !have.has(q.question.trim().toLowerCase())), 'ai')
        .slice(0, QUIZ_CAP - bank.questions.length);
      saveQuizStore(id, lessonId, (st) => ({ ...st, extra: [...(st.extra || []), ...fresh] }));
      return { questions: fresh, total: bank.questions.length + fresh.length, cap: QUIZ_CAP };
    } });
}

// A deeper, still simple explanation of one question, with an example from the learner's code. Saved, so it's free the second time.
export function startQuizExplain(id, lessonId, questionId, { order = [] } = {}) {
  const bank = quizBank(id, lessonId);
  const q = bank.questions.find((x) => x.id === questionId); if (!q) return { error: 'Question not found' };
  if (bank.details[questionId]) return { cached: bank.details[questionId] };
  if (!order.length) return { error: 'Connect an AI to get a deeper explanation.' };
  const { text } = codeFor(id, lessonId);
  const prompt = `${text}\n\nQuestion: ${q.question}\nOptions:\n${q.options.map((o, k) => `${k === q.answer ? '(correct) ' : ''}${o}`).join('\n')}\nShort explanation they already saw: ${q.explain}\n\n` +
    `The learner wants to really understand this. Explain it more deeply but simply:\n- detail: 4-7 short sentences. Start from what the thing is, then how it works, then why this app needs it. Technically correct, no unexplained jargon.\n- example: one concrete example from THIS code (quote a line or name the line number) or a tiny realistic scenario in this app.\n- terms: 2-4 key words used above with a one-line meaning each.\n- whyWrong: one short plain sentence per option, in the same order, saying why that option is wrong in this code (empty string for the correct one).`;
  return smallAIJob({ kind: 'quizexplain', id, lessonId, label: 'Explaining in more detail', prompt, system: QUIZ_SYSTEM, schema: QUIZ_DETAIL_SCHEMA, order, outTokens: 1000,
    check: (d) => typeof d.detail === 'string' && d.detail.length > 20,
    onData: (d, meta) => {
      const out = { detail: d.detail, example: d.example, terms: (d.terms || []).slice(0, 5), whyWrong: (d.whyWrong || []).slice(0, q.options.length), ...meta };
      saveQuizStore(id, lessonId, (st) => ({ ...st, detail: { ...(st.detail || {}), [questionId]: out } }));
      return out;
    } });
}

// Shared with server/guide.js
export { smallAIJob as aiJob, obj as schemaObj, arr as schemaArr, str as schemaStr, isFreeProvider, guardCap };
