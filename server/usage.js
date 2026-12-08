// Usage shown as "% of your plan limit", never tokens.
// Real percentages come from the providers (Claude Code rate_limit_event, Codex session logs).
// We learn "how much % does one unit of work cost" from before/after readings around each job.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, readJSON, writeJSON } from './config.js';

const FILE = path.join(HOME, 'usage.json');
const LEDGER = path.join(HOME, 'ledger.jsonl');

// Rough starting points until we've measured this user's plan. Labelled "rough" in the UI.
const DEFAULT_RATE = {
  claude: { weekly: 1.4, fiveHour: 7 },   // % per list-price dollar
  codex: { weekly: 2.0, fiveHour: 10 },   // % per million weighted tokens
};
// List prices per million tokens, used only to predict Claude "units" before a call.
const CLAUDE_PRICE = { haiku: [1, 5], sonnet: [3, 15], opus: [5, 25] };
const CALL_OVERHEAD = { claude: 4000, codex: 18000 }; // tokens each CLI adds per call

function state() { return readJSON(FILE, { snapshot: {}, calib: {} }); }
function save(s) { writeJSON(FILE, s); }

export function snapshot(provider) { return state().snapshot[provider] || null; }
export function setSnapshot(provider, limits) {
  if (!limits) return;
  const s = state(); s.snapshot[provider] = { ...limits, at: limits.at || Date.now() }; save(s);
}

export function rate(provider) {
  const c = state().calib[provider];
  const d = DEFAULT_RATE[provider];
  // Trust our own measurement once we've seen at least 3 percentage points move.
  if (c && c.pctWeekly >= 3 && c.units > 0) {
    const five = c.pctFive >= 3 ? c.pctFive / c.units : (c.pctWeekly / c.units) * (d.fiveHour / d.weekly);
    return { weekly: c.pctWeekly / c.units, fiveHour: five, calibrated: true, samples: c.samples };
  }
  return { ...d, calibrated: false, samples: c?.samples || 0 };
}

export function record({ provider, model, task, projectId, usage }) {
  const line = { t: new Date().toISOString(), provider, model, task, projectId, units: usage?.units || 0, tokens: usage?.tokens || {}, limits: usage?.limits || null };
  fs.appendFileSync(LEDGER, JSON.stringify(line) + '\n');
}

// Called once per job with readings before and after.
export function calibrate(provider, before, after, units) {
  if (!before || !after || !(units > 0)) return null;
  const sameWeek = !before.weeklyResets || before.weeklyResets === after.weeklyResets;
  const sameFive = !before.fiveHourResets || before.fiveHourResets === after.fiveHourResets;
  const s = state();
  const c = s.calib[provider] || { units: 0, pctWeekly: 0, pctFive: 0, samples: 0 };
  let used = false;
  if (sameWeek && after.weekly != null && before.weekly != null && after.weekly >= before.weekly) {
    c.pctWeekly += after.weekly - before.weekly; used = true;
    if (sameFive && after.fiveHour != null && before.fiveHour != null && after.fiveHour >= before.fiveHour) c.pctFive += after.fiveHour - before.fiveHour;
  }
  if (used) { c.units += units; c.samples += 1; s.calib[provider] = c; save(s); }
  return { weekly: after.weekly != null && before.weekly != null ? Math.round((after.weekly - before.weekly) * 10) / 10 : null };
}

// Predict units for a set of planned calls: [{ inChars, outTokens, model }]
export function predictUnits(provider, calls) {
  let units = 0;
  for (const c of calls) {
    const inTok = Math.ceil(c.inChars / 3.6) + CALL_OVERHEAD[provider];
    if (provider === 'claude') {
      const [pi, po] = CLAUDE_PRICE[c.model] || CLAUDE_PRICE.sonnet;
      units += (inTok * pi + c.outTokens * po) / 1e6;
    } else {
      units += (inTok * 0.4 + c.outTokens * 4) / 1e6; // part of the CLI overhead is cached
    }
  }
  return units;
}

export function estimate(provider, calls) {
  const units = predictUnits(provider, calls);
  const r = rate(provider);
  const snap = snapshot(provider);
  // small one-off calls: two decimals so a light check and a deep one don't both read "0.1%"
  const fine = (x) => (x < 0.1 ? Math.max(0.01, Math.round(x * 100) / 100) : Math.round(x * 10) / 10);
  const weekly = fine(units * r.weekly);
  const fiveHour = fine(units * r.fiveHour);
  return {
    provider, weekly, fiveHour, calibrated: r.calibrated,
    now: snap ? { weekly: snap.weekly, fiveHour: snap.fiveHour, at: snap.at, weeklyResets: snap.weeklyResets, fiveHourResets: snap.fiveHourResets } : null,
  };
}
