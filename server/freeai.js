// Free AI connections: API keys (Gemini, Groq, NVIDIA, OpenRouter, NYO, Hugging Face, any
// OpenAI-compatible server) and AI running on the learner's own computer (Ollama, LM Studio).
// Keys are stored only in Unvibe's data folder on this computer and are sent only to that provider.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, readJSON, writeJSON } from './config.js';
import { parseJSONLoose } from './providers.js';
import { newJob, step, fail } from './jobs.js';

const KEYS = path.join(HOME, 'keys.json');

export const CATALOG = [
  {
    id: 'gemini', name: 'Google Gemini', group: 'free', kind: 'key',
    tagline: 'Best free choice for most people. Reads big repos.',
    base: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey', keyUrlLabel: 'Open Google AI Studio',
    keyPrefix: 'AIza', needs: 'A Google account. No card.',
    free: 'Free daily allowance per model. Your exact limits are in AI Studio.',
    privacy: 'On the free tier Google may use what you send to improve its products (not in the EU, UK or Switzerland). Don’t use it on code you must keep private.',
    steps: ['Click “Open Google AI Studio” and sign in with your Google account.', 'Click “Create API key”. If it asks for a project, let it create one.', 'Copy the key (it starts with AIza) and paste it here.'],
    models: ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'],
    modelFilter: /flash|gemma/i, budget: 140_000, maxOut: 16_000, json: true,
  },
  {
    id: 'groq', name: 'Groq', group: 'free', kind: 'key',
    tagline: 'Very fast. Small per-minute limit, so big repos get a shorter overview.',
    base: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys', keyUrlLabel: 'Open Groq Console',
    keyPrefix: 'gsk_', needs: 'An email, Google or GitHub login. No card.',
    free: 'About 1,000 requests a day and 8,000 tokens a minute.',
    privacy: 'Groq says it does not train on your API data.',
    steps: ['Click “Open Groq Console” and sign up (email, Google or GitHub).', 'Click “Create API Key”, give it any name, and press Submit.', 'Copy the key (it starts with gsk_) and paste it here. It’s shown only once.'],
    models: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b', 'llama-3.1-8b-instant'],
    modelFilter: /gpt-oss-(120|20)b$|qwen3|llama/i, budget: 16_000, maxOut: 3_500, small: true, json: true,
    extra: (model) => (/gpt-oss|qwen3/.test(model) ? { reasoning_effort: 'low', reasoning_format: 'hidden' } : {}),
  },
  {
    id: 'nvidia', name: 'NVIDIA', group: 'free', kind: 'key',
    tagline: 'Strong open models, big context. About 40 requests a minute.',
    base: 'https://integrate.api.nvidia.com/v1', keyUrl: 'https://build.nvidia.com/settings/api-keys', keyUrlLabel: 'Open NVIDIA Build',
    keyPrefix: 'nvapi-', needs: 'An NVIDIA account (free). It may ask to verify your phone.',
    free: 'Free for learning and testing, no credits to run out. About 40 requests a minute.',
    privacy: 'Covered by NVIDIA’s API trial terms; meant for development, not production.',
    steps: ['Click “Open NVIDIA Build” and log in or create a free account.', 'If asked, verify your email or phone.', 'Click “Generate API Key”, copy it (starts with nvapi-) and paste it here.'],
    models: ['z-ai/glm-5.3-flash', 'nvidia/nemotron-3.5-lightning-30b-a3b', 'moonshotai/kimi-k3.1-pro', 'nvidia/nemotron-3-ultra-550b-a55b', 'deepseek-ai/deepseek-v4.1-flash', 'meta/llama-3.3-70b-instruct'],
    modelFilter: /glm|nemotron-3(\.5)?-(lightning|ultra|super)|kimi|deepseek|llama-3\.3|qwen/i, budget: 100_000, maxOut: 12_000, json: false,
  },
  {
    id: 'openrouter', name: 'OpenRouter', group: 'free', kind: 'key',
    tagline: 'Many free models in one place. 50 free requests a day.',
    base: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/settings/keys', keyUrlLabel: 'Open OpenRouter',
    keyPrefix: 'sk-or-', needs: 'An email, Google or GitHub login. No card.',
    free: '50 requests a day on models marked “free” (1,000 a day if you ever add $10 of credit).',
    privacy: 'Some free models are run by providers that may log prompts. You can change this in OpenRouter’s privacy settings.',
    steps: ['Click “Open OpenRouter” and sign in.', 'Click “Create API Key”, name it “Unvibe”, and leave the credit limit empty.', 'Copy the key (it starts with sk-or-) and paste it here.'],
    models: [], freeOnly: true, budget: 60_000, maxOut: 12_000, json: true,
  },
  {
    id: 'ollama', name: 'Ollama', group: 'local', kind: 'local',
    tagline: 'Runs on your own computer. Private and unlimited, but needs a decent PC.',
    base: 'http://127.0.0.1:11434', downloadUrl: 'https://ollama.com/download', keyUrlLabel: 'Download Ollama',
    needs: 'About 5 GB of disk space and 8 GB of RAM or more.',
    free: 'Completely free, no limits. Speed depends on your computer.',
    privacy: 'Your code never leaves your computer.',
    steps: ['Click “Download Ollama”, install it and open it once.', 'Come back here and press “Check again”.', 'Press “Download model” (one time, about 4.7 GB), then “Connect”.'],
    recommended: [
      { id: 'qwen2.5-coder:7b', size: '4.7 GB', note: 'Recommended. Needs about 8 GB of RAM.' },
      { id: 'qwen2.5-coder:3b', size: '1.9 GB', note: 'For slower or older computers.' },
    ],
    budget: 24_000, maxOut: 6_000, small: true, ctx: 16_384,
  },
  {
    id: 'lmstudio', name: 'LM Studio', group: 'local', kind: 'local',
    tagline: 'Desktop app for running AI on your computer.',
    base: 'http://127.0.0.1:1234/v1', downloadUrl: 'https://lmstudio.ai/download', keyUrlLabel: 'Download LM Studio',
    needs: 'About 5 GB of disk space and 8 GB of RAM or more.',
    free: 'Completely free, no limits. Speed depends on your computer.',
    privacy: 'Your code never leaves your computer.',
    steps: ['Download and open LM Studio.', 'Search for and download a model, for example “Qwen2.5 Coder 7B Instruct”.', 'Open the Developer tab and switch “Start server” on, then come back and press “Check again”.'],
    budget: 24_000, maxOut: 6_000, small: true, json: false,
  },
  {
    id: 'nyo', name: 'NYO', group: 'other', kind: 'key',
    tagline: 'Gateway to open models (GLM, Qwen, DeepSeek, Gemma).',
    base: 'https://llm.nyolab.ai/api/public/v1', keyUrl: 'https://llm.nyolab.ai/dashboard', keyUrlLabel: 'Open NYO dashboard',
    keyPrefix: 'rk_live_', needs: 'An account approved by NYO (or an invite code).',
    free: 'Uses the credit balance on your NYO key. Free only if your account was given credit.',
    privacy: 'Per NYO’s terms.',
    steps: ['Click “Open NYO dashboard” and sign up. New accounts wait for approval unless you have an invite code.', 'Once approved, press “New key” and copy it (starts with rk_live_).', 'Paste it here.'],
    models: ['glm-5.3-flash', 'qwen3-30b', 'gemma-3-27b'], budget: 60_000, maxOut: 10_000, json: false,
  },
  {
    id: 'huggingface', name: 'Hugging Face', group: 'other', kind: 'key',
    tagline: 'Hundreds of open models through one token.',
    base: 'https://router.huggingface.co/v1', keyUrl: 'https://huggingface.co/settings/tokens/new?tokenType=fineGrained', keyUrlLabel: 'Open Hugging Face',
    keyPrefix: 'hf_', needs: 'A Hugging Face account.',
    free: 'Not really free: free accounts get little or no monthly credit. PRO ($9/month) includes $2 a month.',
    privacy: 'Requests are routed to third-party providers.',
    steps: ['Click “Open Hugging Face” and sign in.', 'Tick “Make calls to Inference Providers”, then “Create token”.', 'Copy the token (starts with hf_) and paste it here.'],
    models: ['deepseek-ai/DeepSeek-V4.1-Flash-1017', 'Qwen/Qwen3.8-27B', 'zai-org/GLM-5.3-Flash', 'openai/gpt-oss-20b'], budget: 60_000, maxOut: 10_000, json: false,
  },
  {
    id: 'custom', name: 'Other (OpenAI-compatible)', group: 'other', kind: 'custom',
    tagline: 'Any service or local server that speaks the OpenAI API.',
    needs: 'The server address, a model name, and a key if it needs one.',
    free: 'Depends on the service.', privacy: 'Depends on the service.',
    steps: ['Paste the base URL (it usually ends in /v1).', 'Paste the API key, or leave it empty for local servers.', 'Type the model name and press Connect.'],
    budget: 60_000, maxOut: 8_000, json: false,
  },
];
export const byId = (id) => CATALOG.find((p) => p.id === id);
export const isFree = (id) => !!byId(id);

// ---------------- stored connections ----------------
const loadKeys = () => readJSON(KEYS, {});
function saveKeys(k) { writeJSON(KEYS, k); try { fs.chmodSync(KEYS, 0o600); } catch {} }
const mask = (k) => (k ? k.slice(0, Math.min(6, k.length - 4)) + '…' + k.slice(-4) : '');

export function connection(id) { return loadKeys()[id] || null; }
export function disconnect(id) { const k = loadKeys(); delete k[id]; saveKeys(k); }

// ---------------- HTTP helpers ----------------
async function http(url, { method = 'GET', headers = {}, body, timeout = 30_000 } = {}) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, ok: r.ok, json, text, headers: r.headers };
}
const authHeaders = (p, c) => {
  const h = c?.key ? { Authorization: `Bearer ${c.key}` } : {};
  if (p.id === 'openrouter') Object.assign(h, { 'HTTP-Referer': 'https://github.com/Arxenic/unvibe', 'X-Title': 'Unvibe' });
  return h;
};
const baseOf = (p, c) => (c?.baseUrl || process.env['UNVIBE_BASE_' + p.id.toUpperCase()] || p.base || '').replace(/\/+$/, ''); // env override for tests
function errText(r) {
  const m = r.json?.error?.message || r.json?.error || r.json?.message || r.text || '';
  return (typeof m === 'string' ? m : JSON.stringify(m)).slice(0, 300);
}
function friendly(p, r) {
  if (r.status === 401 || r.status === 403) return `${p.name} rejected the key. Check that you copied all of it, or make a new one.`;
  if (r.status === 402) return `${p.name} says this account has no credit for that model.`;
  if (r.status === 429) return `${p.name}’s free limit is reached for now. Wait a bit (or until tomorrow), or connect another free AI.`;
  if (r.status === 404) return `${p.name} doesn’t have that model (${errText(r).slice(0, 120)}).`;
  return `${p.name} error ${r.status}: ${errText(r)}`;
}

// ---------------- local detection ----------------
async function ollamaTags(p, c) {
  try { const r = await http(baseOf(p, c) + '/api/tags', { timeout: 2500 }); return r.ok ? (r.json?.models || []).map((m) => ({ id: m.name, size: m.size })) : null; }
  catch { return null; }
}
async function listModels(p, c) {
  if (p.id === 'ollama') { const t = await ollamaTags(p, c); return t ? t.map((m) => m.id) : null; }
  const r = await http(baseOf(p, c) + '/models', { headers: authHeaders(p, c), timeout: p.kind === 'local' ? 2500 : 20_000 });
  if (!r.ok) return { error: r };
  let data = r.json?.data || r.json?.models || [];
  if (p.freeOnly) data = data.filter((m) => /:free$/.test(m.id) || (m.pricing && +m.pricing.prompt === 0 && +m.pricing.completion === 0));
  if (p.id === 'openrouter') data.sort((a, b) => (b.context_length || 0) - (a.context_length || 0));
  return data.map((m) => String(m.id || m.name || '').replace(/^models\//, '')).filter(Boolean)
    .filter((id) => !/embed|whisper|tts|guard|safety|rerank|vision-only|image|audio|orpheus|pii/i.test(id));
}
function pickModel(p, models, wanted) {
  if (wanted && (!models || models.includes(wanted))) return wanted;
  if (!models || !models.length) return p.models?.[0] || null;
  const pref = (p.models || []).find((m) => models.includes(m));
  if (pref) return pref;
  const f = p.modelFilter ? models.find((m) => p.modelFilter.test(m)) : null;
  return f || models[0];
}

// ---------------- status for the UI ----------------
export async function status() {
  const keys = loadKeys();
  const out = {};
  await Promise.all(CATALOG.map(async (p) => {
    const c = keys[p.id];
    const s = { id: p.id, connected: !!c, model: c?.model || null, models: c?.models || [], keyMasked: mask(c?.key), usage: c?.usage || null, baseUrl: p.kind === 'custom' ? c?.baseUrl || '' : undefined };
    if (p.kind === 'local') {
      const models = await listModels(p, c).catch(() => null);
      s.running = Array.isArray(models);
      s.models = Array.isArray(models) ? models : [];
      if (c && s.running && !s.models.includes(c.model)) s.connected = false, s.problem = `The model ${c.model} is no longer installed.`;
      if (c && !s.running) s.problem = `${p.name} isn’t running. Open it, then press Check again.`;
    }
    out[p.id] = s;
  }));
  return out;
}

// ---------------- connect: validate with a real tiny request, then save ----------------
export async function connect(id, { key, model, baseUrl } = {}) {
  const p = byId(id); if (!p) throw new Error('Unknown AI');
  key = (key || '').trim().replace(/^Bearer\s+/i, '');
  if (p.kind === 'key' && !key) throw new Error('Paste your key first.');
  if (p.kind === 'custom' && !/^https?:\/\//i.test(baseUrl || '')) throw new Error('Paste the server address, e.g. http://localhost:8080/v1');
  const c = { key: key || undefined, baseUrl: p.kind === 'custom' ? baseUrl.trim() : undefined };
  let models = await listModels(p, c).catch((e) => ({ error: { status: 0, text: String(e.message || e) } }));
  if (models?.error) {
    const r = models.error;
    if (r.status === 401 || r.status === 403) throw new Error(friendly(p, r));
    if (p.kind === 'local' || (p.kind === 'custom' && r.status === 0)) throw new Error(`Can’t reach ${p.name} at ${baseOf(p, c)}. Is it open and running?`);
    models = null; // some providers don't list models; the test call below decides
  }
  if (p.kind === 'local' && !models.length) throw new Error(`${p.name} is running but has no models yet. Download one first.`);
  const candidates = [pickModel(p, models, model), ...(p.models || [])].filter((m, i, a) => m && a.indexOf(m) === i).slice(0, 4);
  if (p.kind === 'custom' && !candidates.length) throw new Error('Type the model name.');
  let lastErr = null;
  for (const m of candidates) {
    const r = await chat(p, { ...c, model: m }, { prompt: 'Reply with exactly: ok', maxOut: 400, test: true }).catch((e) => ({ ok: false, error: e.message }));
    if (r.ok) {
      const keys = loadKeys();
      keys[id] = { ...c, model: m, models: (models || []).slice(0, 60), connectedAt: new Date().toISOString(), usage: r.usage?.limits || null };
      saveKeys(keys);
      return { ok: true, model: m, models: models || [] };
    }
    lastErr = r.error;
    if (/rejected the key|limit is reached/.test(lastErr)) break;
  }
  throw new Error(lastErr || 'Could not connect.');
}

export function setModel(id, model) {
  const keys = loadKeys(); if (!keys[id]) throw new Error('Not connected');
  keys[id].model = model; saveKeys(keys);
}

// ---------------- chat calls ----------------
function stripThinking(s) { return String(s || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^\s*<think>[\s\S]*$/i, '').trim(); }
function readLimitHeaders(p, h) {
  // Groq and OpenRouter-style headers: requests per day
  const lim = +h.get('x-ratelimit-limit-requests'), rem = +h.get('x-ratelimit-remaining-requests');
  if (lim > 0 && rem >= 0) return { daily: { limit: lim, remaining: rem, usedPct: Math.round(1000 * (lim - rem) / lim) / 10 }, at: Date.now() };
  return null;
}

async function chat(p, c, { system, prompt, schema, maxOut, test }) {
  const max = Math.min(maxOut || p.maxOut || 8000, p.maxOut || 8000);
  let sys = system || 'You are a helpful assistant.';
  if (schema) sys += `\n\nReply with ONLY one JSON object (no prose, no code fences) matching this JSON Schema; every property is required:\n${JSON.stringify(schema)}`;
  if (p.id === 'ollama') {
    const r = await http(baseOf(p, c) + '/api/chat', {
      method: 'POST', timeout: 900_000,
      body: { model: c.model, stream: false, messages: [{ role: 'system', content: sys }, { role: 'user', content: prompt }], ...(schema ? { format: schema } : {}), options: { num_ctx: p.ctx || 16384, temperature: 0.2, num_predict: max } },
    }).catch((e) => ({ ok: false, status: 0, text: String(e.message || e) }));
    if (!r.ok) return { ok: false, error: r.status ? friendly(p, r) : `Can’t reach Ollama (${r.text}). Is it running?` };
    return { ok: true, text: stripThinking(r.json?.message?.content), usage: { tokens: { input: r.json?.prompt_eval_count || 0, output: r.json?.eval_count || 0 } } };
  }
  const ladder = [
    { ...(p.extra ? p.extra(c.model) : {}), ...(schema && p.json ? { response_format: { type: 'json_object' } } : {}) },
    { ...(schema && p.json ? { response_format: { type: 'json_object' } } : {}) },
    {},
  ].filter((x, i, a) => i === 0 || JSON.stringify(x) !== JSON.stringify(a[i - 1]));
  let r, waited = false;
  for (let i = 0; i < ladder.length; i++) {
    const body = { model: c.model, messages: [{ role: 'system', content: sys }, { role: 'user', content: prompt }], temperature: 0.2, max_tokens: max, ...ladder[i] };
    r = await http(baseOf(p, c) + '/chat/completions', { method: 'POST', headers: authHeaders(p, c), body, timeout: test ? 60_000 : 600_000 })
      .catch((e) => ({ ok: false, status: 0, text: /timeout|aborted/i.test(String(e)) ? 'timed out' : String(e.message || e), headers: new Headers() }));
    if (r.status === 429 && !waited && !test) {
      // short per-minute limits: wait and retry once. Daily limits: give up now so another AI can take over.
      const ra = +r.headers.get('retry-after') || 10;
      if (ra <= 30 && !/per day|daily|quota/i.test(errText(r))) { waited = true; await new Promise((res) => setTimeout(res, Math.max(1, ra) * 1000)); i--; continue; }
    }
    if (r.status === 400 && i < ladder.length - 1) continue; // drop optional parameters this provider doesn't accept
    break;
  }
  if (!r.ok) return { ok: false, error: r.status ? friendly(p, r) : `Can’t reach ${p.name}: ${r.text}` };
  const msg = r.json?.choices?.[0]?.message;
  const text = stripThinking(msg?.content || '');
  if (!text) return { ok: false, error: `${p.name} returned an empty answer${r.json?.choices?.[0]?.finish_reason === 'length' ? ' (it ran out of room; try a smaller scope)' : ''}.` };
  const u = r.json?.usage || {};
  return { ok: true, text, usage: { tokens: { input: u.prompt_tokens || 0, output: u.completion_tokens || 0 }, limits: readLimitHeaders(p, r.headers) } };
}

// Used by analyze.js. Same return shape as the subscription providers.
export async function call(id, { prompt, system, schema, onModel, maxOut }) {
  const p = byId(id); const c = connection(id);
  if (!p || !c) return { ok: false, error: 'This AI is not connected. Open “Connect AI” on the start page.' };
  onModel?.(c.model);
  let r = await chat(p, c, { system, prompt, schema, maxOut });
  let data = r.ok && schema ? parseJSONLoose(r.text) : null;
  if (r.ok && schema && !data) {
    r = await chat(p, c, { system, prompt: prompt + '\n\nIMPORTANT: your previous answer was not valid JSON. Reply with ONLY the JSON object.', schema, maxOut: maxOut ? Math.round(maxOut * 1.5) : undefined });
    data = r.ok ? parseJSONLoose(r.text) : null;
  }
  if (r.usage?.limits) { const keys = loadKeys(); if (keys[id]) { keys[id].usage = r.usage.limits; saveKeys(keys); } }
  const usage = { units: 0, free: true, model: c.model, tokens: r.usage?.tokens || {}, limits: r.usage?.limits || null };
  if (!r.ok) return { ok: false, error: r.error, usage };
  if (schema && !data) return { ok: false, error: `${p.name} (${c.model}) didn’t return a usable answer. Try again, or pick a bigger model or another AI.`, usage };
  return { ok: true, data, text: r.text, usage };
}

// ---------------- Ollama: one-click model download ----------------
export function pullOllama(model) {
  const p = byId('ollama');
  const job = newJob('pull', null, [`Downloading ${model}`]);
  (async () => {
    try {
      step(job, 0, 'doing', 'starting…');
      const res = await fetch(baseOf(p) + '/api/pull', { method: 'POST', body: JSON.stringify({ model, stream: true }), headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new Error(`Ollama: ${await res.text()}`);
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) > -1) {
          const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
          let ev; try { ev = JSON.parse(line); } catch { continue; }
          if (ev.error) throw new Error(ev.error);
          if (ev.total && ev.completed != null) step(job, 0, 'doing', `${Math.floor(100 * ev.completed / ev.total)}% of ${(ev.total / 1e9).toFixed(1)} GB`);
          else if (ev.status) step(job, 0, 'doing', ev.status);
        }
      }
      step(job, 0, 'done', 'downloaded');
      job.status = 'done';
    } catch (e) { fail(job, e); }
  })();
  return job;
}

// For the "free" estimate: how much of the daily allowance a job would take, when the provider tells us.
export function freeEstimate(id, requests = 1) {
  const p = byId(id), c = connection(id);
  const d = c?.usage?.daily;
  return { provider: id, free: true, weekly: 0, fiveHour: 0, calibrated: true, now: null, requests, budget: p?.budget, model: c?.model || null,
    daily: d ? { limit: d.limit, remaining: d.remaining, usedPct: d.usedPct, jobPct: Math.round(1000 * requests / d.limit) / 10 } : null };
}
