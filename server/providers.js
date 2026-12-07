// AI through the user's own subscription, via the official CLIs:
//   Claude  -> Claude Code (`claude auth login`, claude.ai subscription)
//   ChatGPT -> Codex CLI   (`codex login`, Sign in with ChatGPT)
// Unvibe never sees passwords or tokens. Every AI call runs in an empty folder with
// tools off (Claude) or a read-only sandbox (Codex), so text inside a repo can't make
// the model run commands or touch files.
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DIRS } from './config.js';

const IS_WIN = process.platform === 'win32';
const exists = (p) => { try { return !!p && fs.statSync(p).isFile(); } catch { return false; } };

function which(name) {
  try {
    const out = execFileSync(IS_WIN ? 'where' : 'which', [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch { return []; }
}

// ---------- locating the CLIs ----------
export function findClaude(settings) {
  const exe = IS_WIN ? 'claude.exe' : 'claude';
  const c = [settings.claudePath, process.env.UNVIBE_CLAUDE];
  for (const p of which('claude')) {
    // npm installs a .cmd shim on Windows; the real binary sits next to it in node_modules.
    if (IS_WIN && !/\.exe$/i.test(p)) c.push(path.join(path.dirname(p), 'node_modules', '@anthropic-ai', 'claude-code', 'bin', exe));
    else c.push(p);
  }
  const home = os.homedir();
  if (process.env.APPDATA) c.push(path.join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', exe));
  c.push(path.join(home, '.local', 'bin', exe), path.join(home, '.claude', 'local', exe));
  const hit = c.find(exists);
  return hit ? { cmd: hit, pre: [] } : null;
}

export function findCodex(settings) {
  const c = [];
  const add = (p) => {
    if (!p) return;
    if (/\.m?js$/i.test(p)) c.push({ cmd: process.execPath, pre: [p], file: p });
    else c.push({ cmd: p, pre: [], file: p });
  };
  add(settings.codexPath); add(process.env.UNVIBE_CODEX);
  for (const p of which('codex')) {
    if (IS_WIN && !/\.exe$/i.test(p)) add(path.join(path.dirname(p), 'node_modules', '@openai', 'codex', 'bin', 'codex.js'));
    else add(p);
  }
  if (process.env.APPDATA) add(path.join(process.env.APPDATA, 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js'));
  const hit = c.find((x) => exists(x.file));
  return hit ? { cmd: hit.cmd, pre: hit.pre } : null;
}

// ---------- process helper ----------
export function run(cmd, args, { input, cwd, timeout = 60_000, env } = {}) {
  return new Promise((resolve) => {
    let out = '', err = '', done = false;
    const child = spawn(cmd, args, { cwd, env: env || process.env, windowsHide: true });
    const timer = setTimeout(() => { if (!done) { child.kill(); err += '\n[unvibe] timed out'; } }, timeout);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { err += String(e); });
    child.on('close', (code) => { done = true; clearTimeout(timer); resolve({ code, stdout: out, stderr: err }); });
    if (input != null) child.stdin.end(input); else child.stdin.end();
  });
}

function emptyDir() {
  const d = path.join(DIRS.tmp, 'ai-' + crypto.randomBytes(5).toString('hex'));
  fs.mkdirSync(d, { recursive: true });
  return d;
}
const rmrf = (d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} };

// ---------- status + sign-in ----------
export async function status(settings) {
  const out = { claude: { installed: false, loggedIn: false }, codex: { installed: false, loggedIn: false } };
  const cl = findClaude(settings);
  if (cl) {
    out.claude.installed = true;
    const r = await run(cl.cmd, [...cl.pre, 'auth', 'status'], { timeout: 30_000 });
    try {
      const j = JSON.parse(r.stdout);
      out.claude.loggedIn = !!j.loggedIn;
      out.claude.account = j.email || null;
      out.claude.method = j.authMethod || null;
    } catch { out.claude.error = (r.stderr || r.stdout).slice(0, 200); }
  }
  const cx = findCodex(settings);
  if (cx) {
    out.codex.installed = true;
    const r = await run(cx.cmd, [...cx.pre, 'login', 'status'], { timeout: 30_000 });
    const txt = (r.stdout + '\n' + r.stderr).trim();
    out.codex.loggedIn = /logged in/i.test(txt) && !/not logged in/i.test(txt);
    out.codex.method = txt.split('\n').find((l) => /logged in/i.test(l)) || null;
  }
  const oc = findOpencode(settings);
  out.opencode = { installed: !!oc, loggedIn: !!oc, free: true };
  if (oc) {
    const models = await opencodeModels(settings);
    const m = pickOpencodeModel(settings, models);
    out.opencode.models = models;
    out.opencode.model = m;
    out.opencode.modelInfo = OPENCODE_PREFS.find((x) => x.id === m) || (m ? { id: m, name: m, data: 'check OpenCode’s data terms' } : null);
    if (!m) { out.opencode.loggedIn = false; out.opencode.error = 'No free models available right now.'; }
  }
  return out;
}

export function loginCommand(provider, settings) {
  const t = provider === 'claude' ? findClaude(settings) : findCodex(settings);
  if (!t) return null;
  const parts = [t.cmd, ...t.pre, ...(provider === 'claude' ? ['auth', 'login'] : ['login'])];
  return parts;
}

// Opens the provider's own sign-in in a terminal window. Returns the command for manual use too.
export function openLogin(provider, settings) {
  const parts = loginCommand(provider, settings);
  if (!parts) return { ok: false, reason: 'not-installed' };
  const q = (s) => (/[\s"]/.test(s) ? `"${s}"` : s);
  const line = parts.map(q).join(' ');
  try {
    if (IS_WIN) {
      spawn('cmd.exe', ['/c', `start "Unvibe sign-in" cmd /k "${line}"`], { detached: true, windowsVerbatimArguments: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      const esc = line.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      spawn('osascript', ['-e', `tell application "Terminal" to do script "${esc}"`, '-e', 'tell application "Terminal" to activate'], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('x-terminal-emulator', ['-e', ...parts], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
    }
    return { ok: true, command: line };
  } catch (e) {
    return { ok: false, reason: String(e), command: line };
  }
}

// ---------- AI calls ----------
// Both return { ok, data|text, usage: { units, tokens: {...}, limits: {weekly, fiveHour, resets} }, error }

function claudeLimits(ev) {
  const w = ev?.rate_limit_info?.unifiedWindows;
  if (!w) return null;
  return {
    weekly: w.seven_day ? Math.round(w.seven_day.utilization * 1000) / 10 : null,
    fiveHour: w.five_hour ? Math.round(w.five_hour.utilization * 1000) / 10 : null,
    weeklyResets: w.seven_day?.resetsAt || null,
    fiveHourResets: w.five_hour?.resetsAt || null,
    at: Date.now(),
  };
}

export async function callClaude(settings, { prompt, system, model = 'sonnet', effort, schema, timeout = 600_000 }) {
  const cl = findClaude(settings);
  if (!cl) return { ok: false, error: 'Claude Code is not installed.' };
  const cwd = emptyDir();
  const args = [...cl.pre, '-p', '--model', model, '--output-format', 'stream-json', '--verbose',
    '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence'];
  if (effort) args.push('--effort', effort);
  if (system) args.push('--system-prompt', system);
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  const r = await run(cl.cmd, args, { input: prompt, cwd, timeout });
  rmrf(cwd);
  let result = null, limits = null;
  for (const line of r.stdout.split('\n')) {
    if (!line.trim().startsWith('{')) continue;
    let ev; try { ev = JSON.parse(line); } catch { continue; }
    if (ev.type === 'rate_limit_event') limits = claudeLimits(ev) || limits;
    if (ev.type === 'result') result = ev;
  }
  if (!result) return { ok: false, error: (r.stderr || r.stdout || 'No answer from Claude Code').slice(-600), usage: { limits } };
  const u = result.usage || {};
  const usage = {
    units: result.total_cost_usd || 0, // list-price dollars: a common scale across Claude models
    tokens: { input: u.input_tokens || 0, output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0 },
    limits,
  };
  if (result.is_error) return { ok: false, error: String(result.result || result.subtype).slice(0, 600), usage };
  let data = result.structured_output ?? null;
  if (schema && data == null) data = parseJSONLoose(result.result);
  return { ok: true, data, text: result.result, usage };
}

function codexHome() { return process.env.CODEX_HOME || path.join(os.homedir(), '.codex'); }

function codexSessionFiles(limitDays = 4) {
  const root = path.join(codexHome(), 'sessions');
  const out = [];
  const list = (d) => { try { return fs.readdirSync(d).sort().reverse(); } catch { return []; } };
  let days = 0;
  for (const y of list(root)) for (const m of list(path.join(root, y))) for (const d of list(path.join(root, y, m))) {
    if (days++ >= limitDays) return out;
    for (const f of list(path.join(root, y, m, d))) if (f.endsWith('.jsonl')) out.push(path.join(root, y, m, d, f));
  }
  return out;
}

function codexLimitsFromFile(file) {
  let txt; try { txt = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const lines = txt.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"rate_limits"')) continue;
    try {
      const j = JSON.parse(lines[i]);
      const rl = j?.payload?.rate_limits || j?.rate_limits || j?.msg?.rate_limits;
      if (!rl) continue;
      const now = Date.now() / 1000;
      const pct = (w) => (w ? (w.resets_at && w.resets_at < now ? 0 : w.used_percent) : null);
      return {
        fiveHour: pct(rl.primary), weekly: pct(rl.secondary),
        fiveHourResets: rl.primary?.resets_at || null, weeklyResets: rl.secondary?.resets_at || null,
        plan: rl.plan_type || null, at: fs.statSync(file).mtimeMs,
      };
    } catch {}
  }
  return null;
}

// Latest known Codex limits from the CLI's own session logs (no AI call needed).
export function codexLimitsSnapshot() {
  const files = codexSessionFiles().map((f) => ({ f, t: fs.statSync(f).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const { f } of files.slice(0, 15)) { const l = codexLimitsFromFile(f); if (l) return l; }
  return null;
}

export async function callCodex(settings, { prompt, system, model, effort, schema, timeout = 900_000 }) {
  const cx = findCodex(settings);
  if (!cx) return { ok: false, error: 'Codex CLI is not installed.' };
  const cwd = emptyDir();
  const outFile = path.join(cwd, 'answer.txt');
  const args = [...cx.pre, 'exec', '--json', '--sandbox', 'read-only', '--skip-git-repo-check', '-o', outFile];
  if (schema) { const sf = path.join(cwd, 'schema.json'); fs.writeFileSync(sf, JSON.stringify(schema)); args.push('--output-schema', sf); }
  if (model) args.push('-m', model);
  if (effort) args.push('-c', `model_reasoning_effort="${effort}"`);
  args.push('-');
  const full = (system ? `# Instructions\n${system}\n\n# Task\n` : '') + prompt;
  const r = await run(cx.cmd, args, { input: full, cwd, timeout });
  let thread = null, tok = null, failed = null;
  for (const line of r.stdout.split('\n')) {
    let ev; try { ev = JSON.parse(line); } catch { continue; }
    if (ev.type === 'thread.started') thread = ev.thread_id;
    if (ev.type === 'turn.completed') tok = ev.usage;
    if (ev.type === 'turn.failed' || ev.type === 'error') failed = ev.error?.message || ev.message || 'Codex failed';
  }
  let text = null; try { text = fs.readFileSync(outFile, 'utf8'); } catch {}
  rmrf(cwd);
  let limits = null;
  if (thread) {
    const f = codexSessionFiles(2).find((x) => x.includes(thread));
    if (f) limits = codexLimitsFromFile(f);
  }
  const t = tok || {};
  const usage = {
    // token-weighted units (millions): fresh input 1x, cached input 0.1x, output 4x
    units: (((t.input_tokens || 0) - (t.cached_input_tokens || 0)) + (t.cached_input_tokens || 0) * 0.1 + ((t.output_tokens || 0) + (t.reasoning_output_tokens || 0)) * 4) / 1e6,
    tokens: { input: t.input_tokens || 0, output: t.output_tokens || 0, cacheRead: t.cached_input_tokens || 0, reasoning: t.reasoning_output_tokens || 0 },
    limits,
  };
  if (failed || text == null) return { ok: false, error: (failed || r.stderr || 'No answer from Codex').slice(-600), usage };
  return { ok: true, data: schema ? parseJSONLoose(text) : null, text, usage };
}


// ---------- OpenCode (free models, no account) ----------
// OpenCode's own provider serves some models free "for a limited time", only from inside OpenCode.
// Unvibe runs it with its own isolated config (all tools off) so it never touches the user's setup.
export const OPENCODE_PREFS = [
  // zero retention / no training first: learners' code can be private
  { id: 'deepseek-v4.1-flash-free', name: 'DeepSeek V4.1 Flash', data: 'zero retention, not used for training' },
  { id: 'hy4-flash-free', name: 'Hy4 Flash', data: 'zero retention, not used for training' },
  { id: 'glm-5.3-flash-free', name: 'GLM-5.3 Flash', data: 'zero retention, not used for training' },
  { id: 'longcat-2.5-free', name: 'LongCat 2.5', data: 'check OpenCode’s data terms' },
  { id: 'beam-free', name: 'Beam', data: 'not used for training, kept 30 days' },
  { id: 'big-pickle', name: 'Big Pickle', data: 'may be used to improve the model while free' },
];
const OC_HOME = () => path.join(DIRS.tmp, '..', 'opencode');
const OC_TOOLS = () => path.join(DIRS.tmp, '..', 'tools');

function opencodeEnv() {
  const base = path.resolve(OC_HOME());
  const env = { ...process.env, XDG_DATA_HOME: path.join(base, 'data'), XDG_CONFIG_HOME: path.join(base, 'config'),
    XDG_CACHE_HOME: path.join(base, 'cache'), XDG_STATE_HOME: path.join(base, 'state'), OPENCODE_DISABLE_AUTOUPDATE: '1' };
  const cfgDir = path.join(env.XDG_CONFIG_HOME, 'opencode');
  const cfg = path.join(cfgDir, 'opencode.json');
  if (!exists(cfg)) {
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.writeFileSync(cfg, JSON.stringify({
      $schema: 'https://opencode.ai/config.json', autoupdate: false, share: 'disabled',
      permission: { edit: 'deny', bash: 'deny', webfetch: 'deny', external_directory: 'deny' },
      tools: Object.fromEntries(['bash', 'edit', 'write', 'patch', 'read', 'grep', 'glob', 'list', 'webfetch', 'websearch', 'todowrite', 'todoread', 'task', 'skill'].map((t) => [t, false])),
    }, null, 2));
  }
  return env;
}

export function findOpencode(settings) {
  const exe = IS_WIN ? 'opencode.exe' : 'opencode';
  const plat = `opencode-${IS_WIN ? 'windows' : process.platform}-${process.arch === 'arm64' ? 'arm64' : 'x64'}`;
  const inPkgDirs = (nm) => [path.join(nm, plat, 'bin', exe), path.join(nm, 'opencode-ai', 'node_modules', plat, 'bin', exe), path.join(nm, plat + '-baseline', 'bin', exe)];
  const c = [settings.opencodePath, process.env.UNVIBE_OPENCODE];
  c.push(...inPkgDirs(path.join(OC_TOOLS(), 'node_modules')));          // installed by Unvibe
  for (const p of which('opencode')) {
    if (IS_WIN && !/\.exe$/i.test(p)) c.push(...inPkgDirs(path.join(path.dirname(p), 'node_modules')));
    else c.push(p);
  }
  if (process.env.APPDATA) c.push(...inPkgDirs(path.join(process.env.APPDATA, 'npm', 'node_modules')));
  c.push(path.join(os.homedir(), '.opencode', 'bin', exe));
  const hit = c.find(exists);
  return hit ? { cmd: hit, pre: [] } : null;
}

// Installs OpenCode into Unvibe's own folder (no global install, no admin rights).
export async function installOpencode() {
  const dir = path.resolve(OC_TOOLS());
  fs.mkdirSync(dir, { recursive: true });
  const npm = IS_WIN ? 'npm.cmd' : 'npm';
  const r = await new Promise((resolve) => {
    let err = '';
    if (/["%^&|<>]/.test(dir)) return resolve({ code: 1, err: 'Unvibe data folder path has unusual characters: ' + dir });
    // npm is a .cmd on Windows, which needs a shell; pass one command string (no unescaped args).
    const child = IS_WIN
      ? spawn(`${npm} install --prefix "${dir}" opencode-ai@latest --no-fund --no-audit --loglevel=error`, { windowsHide: true, shell: true })
      : spawn(npm, ['install', '--prefix', dir, 'opencode-ai@latest', '--no-fund', '--no-audit', '--loglevel=error'], { windowsHide: true });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { err += String(e); });
    child.on('close', (code) => resolve({ code, err }));
  });
  if (r.code !== 0) return { ok: false, error: r.err.slice(-500) || 'npm install failed' };
  return { ok: !!findOpencode({}), error: findOpencode({}) ? null : 'Installed, but the OpenCode program was not found.' };
}

let ocModels = { t: 0, list: null };
export async function opencodeModels(settings, force) {
  if (!force && ocModels.list && Date.now() - ocModels.t < 30 * 60_000) return ocModels.list;
  const oc = findOpencode(settings); if (!oc) return [];
  const r = await run(oc.cmd, ['models', 'opencode'], { env: opencodeEnv(), timeout: 90_000 });
  const ids = r.stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('opencode/')).map((l) => l.slice(9));
  ocModels = { t: Date.now(), list: ids };
  return ids;
}
export function pickOpencodeModel(settings, available) {
  if (settings.opencodeModel && available.includes(settings.opencodeModel)) return settings.opencodeModel;
  const pref = OPENCODE_PREFS.find((m) => available.includes(m.id));
  return pref ? pref.id : available.find((m) => /free|pickle/.test(m)) || null;
}

// Runs one OpenCode request. OpenCode retries forever when the free limit is hit, so we read its
// logs live and stop the moment it reports the limit or a hard error.
function runOpencodeOnce(oc, model, input, timeout) {
  return new Promise((resolve) => {
    const cwd = emptyDir();
    try { execFileSync('git', ['init', '-q', cwd], { stdio: 'ignore', windowsHide: true }); } catch {} // stop OpenCode from walking up into a parent repo
    let out = '', err = '', verdict = null, done = false;
    const child = spawn(oc.cmd, ['run', '--pure', '--print-logs', '--log-level', 'WARN', '-m', 'opencode/' + model, '--format', 'json',
      'Follow the instructions in the attached input. Do not use any tools.'], { cwd, env: opencodeEnv(), windowsHide: true });
    const stop = (v) => { if (!verdict) verdict = v; try { child.kill(); } catch {} };
    const timer = setTimeout(() => stop('timeout'), timeout);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => {
      err += d;
      if (/Free usage limit reached/i.test(err)) stop('limit');
      else if (/model.{0,40}(not found|unavailable)|ModelNotFound|FreeTierError/i.test(err)) stop('unavailable');
      else if (/stream error[\s\S]{0,400}(5\d\d|overloaded|rate limit)/i.test(err)) stop('busy');
    });
    child.on('error', (e) => { err += String(e); });
    child.on('close', () => { done = true; clearTimeout(timer); rmrf(cwd); resolve({ out, err, verdict }); });
    child.stdin.end(input);
  });
}

function parseOpencodeEvents(out) {
  let text = '';
  const tokens = { input: 0, output: 0, cacheRead: 0 };
  let error = null;
  for (const line of out.split('\n')) {
    let ev; try { ev = JSON.parse(line); } catch { continue; }
    if (ev.type === 'text' && ev.part?.text) text += ev.part.text;
    if ((ev.type === 'step_finish' || ev.type === 'step-finish') && ev.part?.tokens) {
      const t = ev.part.tokens; tokens.input += t.input || 0; tokens.output += (t.output || 0) + (t.reasoning || 0); tokens.cacheRead += t.cache?.read || 0;
    }
    if (ev.type === 'error') error = ev.error?.data?.message || ev.error?.message || 'OpenCode error';
  }
  return { text, tokens, error };
}

export async function callOpencode(settings, { prompt, system, schema, timeout = 600_000, onModel }) {
  const oc = findOpencode(settings);
  if (!oc) return { ok: false, error: 'OpenCode is not installed.' };
  const available = await opencodeModels(settings);
  // preferred model first, then the rest of the free list in privacy order
  const first = pickOpencodeModel(settings, available);
  const order = [first, ...OPENCODE_PREFS.map((m) => m.id), ...available.filter((m) => /free|pickle/.test(m))]
    .filter((m, i, a) => m && available.includes(m) && a.indexOf(m) === i);
  if (!order.length) return { ok: false, error: 'OpenCode has no free models available right now. Try again later or use Claude/ChatGPT.' };
  let full = (system ? `# Instructions\n${system}\n\n` : '') + `# Task\n${prompt}`;
  if (schema) full += `\n\n# Output format\nReply with ONLY one JSON object, no prose and no code fences, that matches this JSON Schema exactly (every property is required):\n${JSON.stringify(schema)}`;
  const tried = [];
  const total = { input: 0, output: 0, cacheRead: 0 };
  for (const model of order.slice(0, 5)) {
    onModel?.(model);
    for (let attempt = 0; attempt < 2; attempt++) {
      const input = attempt ? full + '\n\nYour previous reply was not valid JSON. Reply again with ONLY the JSON object.' : full;
      const r = await runOpencodeOnce(oc, model, input, timeout);
      const p = parseOpencodeEvents(r.out);
      total.input += p.tokens.input; total.output += p.tokens.output; total.cacheRead += p.tokens.cacheRead;
      if (r.verdict === 'limit') { tried.push(`${model}: free limit reached`); break; }
      if (r.verdict === 'unavailable' || r.verdict === 'busy') { tried.push(`${model}: ${r.verdict}`); break; }
      if (r.verdict === 'timeout') { tried.push(`${model}: too slow`); break; }
      if (!p.text) { tried.push(`${model}: ${p.error || 'no answer'}`); break; }
      const data = schema ? parseJSONLoose(p.text) : null;
      if (schema && !data) { if (attempt === 0) continue; tried.push(`${model}: answer was not valid JSON`); break; }
      const info = OPENCODE_PREFS.find((m) => m.id === model);
      return { ok: true, data, text: p.text, usage: { units: 0, tokens: total, limits: null, free: true, model, modelData: info?.data || null, tried } };
    }
  }
  const allLimited = tried.length && tried.every((t) => /free limit/.test(t));
  return {
    ok: false,
    error: allLimited ? 'OpenCode’s free limit is used up on every free model for now. Try again later, or sign in to Claude or ChatGPT.'
      : 'The free models couldn’t finish this (' + tried.join('; ') + '). Try again later, or use Claude/ChatGPT.',
    usage: { units: 0, tokens: total, limits: null, free: true, tried },
  };
}

export function parseJSONLoose(s) {
  if (!s) return null;
  try { return JSON.parse(s); } catch {}
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (m) { try { return JSON.parse(m[1]); } catch {} }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a > -1 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
  return null;
}

// Tiny call that returns current Claude limits (costs a fraction of a cent of the plan).
export async function probeClaude(settings) {
  const r = await callClaude(settings, { prompt: 'Reply with: ok', model: 'haiku', timeout: 90_000 });
  return r.usage?.limits || null;
}
