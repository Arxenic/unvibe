// Picks which of the learner's AIs does which job, and in what order to fall back.
//   analysis : one big request per repo -> the AI that reads the most code best
//   lesson   : many small requests      -> fast AIs with generous daily limits
// If the first choice fails or runs out, the next one takes over automatically.
import * as freeai from './freeai.js';

// ctx = characters of repo overview it can take in one request
export const PROFILE = {
  claude:      { kind: 'sub',   ctx: 140_000, strengths: 'Strongest at understanding code' },
  codex:       { kind: 'sub',   ctx: 140_000, strengths: 'Strong at understanding code' },
  gemini:      { kind: 'free',  ctx: 140_000, strengths: 'Reads whole repos, free' },
  nvidia:      { kind: 'free',  ctx: 100_000, strengths: 'Big context, about 40 requests a minute' },
  groq:        { kind: 'free',  ctx: 16_000,  strengths: 'Fastest, about 1,000 requests a day; small context' },
  openrouter:  { kind: 'free',  ctx: 60_000,  strengths: 'Only 50 requests a day, so kept as a backup' },
  nyo:         { kind: 'free',  ctx: 60_000,  strengths: 'Open models on your NYO credit' },
  huggingface: { kind: 'free',  ctx: 60_000,  strengths: 'Open models on your HF credit' },
  custom:      { kind: 'free',  ctx: 60_000,  strengths: 'Your own server' },
  ollama:      { kind: 'local', ctx: 24_000,  strengths: 'Private and unlimited, but slower' },
  lmstudio:    { kind: 'local', ctx: 24_000,  strengths: 'Private and unlimited, but slower' },
  opencode:    { kind: 'free',  ctx: 4_000,   strengths: 'Experimental; often busy' },
};

// Preference per job (first = tried first).
export const PREF = {
  analysis: ['claude', 'codex', 'gemini', 'nvidia', 'nyo', 'custom', 'huggingface', 'openrouter', 'groq', 'lmstudio', 'ollama', 'opencode'],
  lesson:   ['groq', 'gemini', 'nvidia', 'claude', 'codex', 'nyo', 'custom', 'huggingface', 'lmstudio', 'ollama', 'openrouter', 'opencode'],
};
export const TASK_NAME = { analysis: 'Map the app and plan lessons', lesson: 'Explain lessons' };
const WHY = {
  analysis: {
    claude: 'best at reading a whole codebase', codex: 'good at reading a whole codebase', gemini: 'reads big repos in one go, free',
    nvidia: 'large context, free', groq: 'small context, so big repos get a summary', ollama: 'private, but small context', lmstudio: 'private, but small context',
  },
  lesson: {
    groq: 'fastest, about 1,000 free requests a day', gemini: 'good explanations, free', nvidia: 'free, about 40 a minute',
    claude: 'uses a little of your Claude limit each time', codex: 'uses a little of your ChatGPT limit each time',
    openrouter: 'only 50 a day, kept for emergencies', ollama: 'private and unlimited', lmstudio: 'private and unlimited',
  },
};

export function available(status, settings) {
  const out = [];
  if (status?.claude?.loggedIn) out.push('claude');
  if (status?.codex?.loggedIn) out.push('codex');
  for (const p of freeai.CATALOG) if (status?.free?.[p.id]?.connected) out.push(p.id);
  if (status?.opencode?.loggedIn) out.push('opencode');
  const off = settings.teamOff || {};
  let list = out.filter((id) => !off[id]);
  if (settings.localOnly) list = list.filter((id) => PROFILE[id]?.kind === 'local');
  return list;
}

// Ordered list of AIs to try for a job. `chars` = size of the repo overview (analysis only).
export function order(task, status, settings, { chars = 0 } = {}) {
  const av = available(status, settings);
  if (settings.aiMode === 'one') return av.includes(settings.provider) ? [settings.provider] : [];
  const pref = PREF[task] || PREF.lesson;
  let list = [...av].sort((a, b) => pref.indexOf(a) - pref.indexOf(b));
  if (task === 'analysis' && chars) {
    // AIs that can read the whole overview go first; the rest stay as backups
    const fits = list.filter((id) => (PROFILE[id]?.ctx || 0) >= chars * 0.9);
    list = [...fits, ...list.filter((id) => !fits.includes(id))];
  }
  const pin = settings.pin?.[task];
  if (pin && list.includes(pin)) list = [pin, ...list.filter((id) => id !== pin)];
  return list;
}

export function why(task, id) { return WHY[task]?.[id] || PROFILE[id]?.strengths || ''; }

export function describe(status, settings, chars) {
  const all = available({ ...status }, { ...settings, teamOff: {}, localOnly: false });
  return {
    mode: settings.aiMode || 'auto', localOnly: !!settings.localOnly, teamOff: settings.teamOff || {}, pin: settings.pin || {},
    team: all.map((id) => ({ id, kind: PROFILE[id]?.kind, strengths: PROFILE[id]?.strengths, on: !(settings.teamOff || {})[id] })),
    routes: Object.fromEntries(['analysis', 'lesson'].map((t) => [t, order(t, status, settings, { chars }).map((id) => ({ id, why: why(t, id) }))])),
  };
}

// Errors after which an AI should be skipped for the rest of a batch.
export const isExhausted = (msg) => /limit|429|rejected|credit|used up|not connected|isn.t running|can.t reach|not installed|cap/i.test(String(msg || ''));
