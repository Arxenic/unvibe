// Where Unvibe keeps its data, plus user settings.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argHome = (() => {
  const i = process.argv.indexOf('--home');
  return i > -1 ? process.argv[i + 1] : null;
})();

export const HOME = path.resolve(argHome || process.env.UNVIBE_HOME || path.join(os.homedir(), '.unvibe'));
export const DIRS = {
  repos: path.join(HOME, 'repos'),       // GitHub repos cloned for analysis
  projects: path.join(HOME, 'projects'), // per-project analysis, lessons, progress
  tmp: path.join(HOME, 'tmp'),           // empty working folders for AI calls
};
for (const d of [HOME, ...Object.values(DIRS)]) fs.mkdirSync(d, { recursive: true });

const SETTINGS_FILE = path.join(HOME, 'settings.json');
const DEFAULTS = {
  provider: 'claude',          // 'claude' | 'codex' | a free AI id
  claudePath: '',              // optional override
  codexPath: '',               // optional override (codex.js or codex.exe)
  claudeModels: { analysis: 'sonnet', lesson: 'sonnet' },
  budgetMode: 'auto',          // auto = model and thinking follow how complex each part is; fixed = same for all
  codexModel: '',              // empty = the user's Codex default
  weeklyCap: 80,               // refuse to start work that would pass this % of the weekly limit
  level: 'read',               // 'new' | 'read' | 'write'
  updateCheck: true,           // once a day, ask GitHub whether a newer Unvibe exists (never downloads anything)
};

export function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; }
  catch { return { ...DEFAULTS }; }
}
export function saveSettings(patch) {
  const next = { ...loadSettings(), ...patch };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
  return next;
}

export function readJSON(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
export function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}
