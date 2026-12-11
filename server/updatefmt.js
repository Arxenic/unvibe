// Pure helpers for the "update available" notice. No network, no files: easy to test.

export const isSha = (s) => typeof s === 'string' && /^[0-9a-f]{40}$/.test(s);

// "https://github.com/Arxenic/unvibe.git" -> "Arxenic/unvibe" (null if it is not a plain GitHub repo).
export function parseRepo(url) {
  const m = String(url || '').match(/^(?:git\+)?https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

const MERGE = /^Merge (pull request|branch|remote-tracking branch|commit)\b/i;

// One plain line per change. Commit text comes from the internet, so it is only ever shown as text.
export function titleOf(message, max = 100) {
  const line = String(message || '').split(/\r?\n/)[0].replace(/\s+/g, ' ').trim();
  if (!line || MERGE.test(line)) return null;
  return line.length > max ? line.slice(0, max - 1).trimEnd() + '…' : line;
}

// compare = GitHub "compare installed...main" answer; recent = newest commits on main (newest first).
// Returns null when there is nothing to tell the learner.
export function summarize(compare, recent, { max = 5 } = {}) {
  const ahead = Number(compare?.ahead_by) || 0;
  if (!['ahead', 'diverged'].includes(compare?.status) || ahead < 1) return null;
  const list = Array.isArray(recent) ? recent.slice(0, ahead) : [];
  const latest = list[0]?.sha;
  if (!isSha(latest)) return null;
  const titles = [];
  for (const c of list) {
    const t = titleOf(c?.commit?.message);
    if (t && !titles.includes(t)) titles.push(t);
    if (titles.length >= max) break;
  }
  return { behind: ahead, latest, date: list[0]?.commit?.committer?.date || null, titles, more: Math.max(0, ahead - titles.length), diverged: compare.status === 'diverged' };
}

// How to update, per way of installing. Plain words; the git command goes in its own box.
export function howTo(kind, platform = process.platform) {
  if (kind === 'git') return { text: 'Stop Unvibe, then update the folder you cloned it into and start it again.', command: 'git pull' };
  if (platform === 'win32') return { text: 'Open Unvibe-Setup again (or paste the install line from unvibeapp.vercel.app). It replaces the app and keeps your projects and settings.', command: null };
  if (platform === 'darwin' && kind === 'installer') return { text: 'Open Terminal, paste the install line from unvibeapp.vercel.app and press Return. It replaces the app and keeps your projects and settings.', command: null };
  return { text: 'Download the newest Unvibe from its page and replace your copy. Your projects and settings are kept.', command: null };
}

const DAY = 24 * 3600 * 1000;
// Check at most once a day; after a rate-limit answer, wait until backoffUntil.
export function due(state, now = Date.now()) {
  if (state?.backoffUntil && now < state.backoffUntil) return false;
  return !state?.checkedAt || now - state.checkedAt >= DAY;
}

// Show the badge only for an update this person has not already waved away.
export function visible(result, dismissedSha) {
  return !!result && result.latest !== dismissedSha;
}

export const DAY_MS = DAY;
