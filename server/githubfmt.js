// Pure helpers for the GitHub repo picker. No imports, no file or network access, so they are easy to test.

// Accepts the characters GitHub tokens are made of (ghp_…, github_pat_…, gho_…). Anything else is rejected
// before it is sent anywhere.
export const looksLikeToken = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]{20,255}$/.test(t);

// "owner/name" with only the characters GitHub allows.
export const validRepoName = (s) => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/.test(s);

// Shows the start and end of a token only, never the middle.
export const maskToken = (t) => (t && t.length > 12 ? t.slice(0, 4) + '…' + t.slice(-4) : t ? '…' : '');

// Keeps only the fields the picker needs from GitHub's repo objects. Drops malformed rows.
export function shapeRepos(rows) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object' || !validRepoName(r.full_name)) continue;
    const [owner, name] = r.full_name.split('/');
    out.push({
      fullName: r.full_name, owner, name, private: !!r.private,
      description: typeof r.description === 'string' ? r.description.slice(0, 200) : '',
      language: typeof r.language === 'string' ? r.language : '',
      pushedAt: typeof r.pushed_at === 'string' ? r.pushed_at : '',
      archived: !!r.archived, fork: !!r.fork,
    });
  }
  return out;
}

// Case-insensitive match on the name, owner or description. Empty query returns everything.
export function filterRepos(repos, q) {
  const s = String(q || '').trim().toLowerCase();
  if (!s) return repos;
  return repos.filter((r) => r.fullName.toLowerCase().includes(s) || r.description.toLowerCase().includes(s));
}

// Environment for git so it sends the token as an HTTP header for github.com only.
// Passed as environment variables, never in the command line (other users can read command lines with `ps`)
// and never written to the repo's .git/config. Needs git 2.31 or newer.
export function gitTokenEnv(token, base = {}) {
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  return {
    ...base,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
  };
}

// Which AIs will see this repo's code, split into groups the privacy notice can word.
// `team` is the list from /api/state (each { id, kind: 'sub' | 'free' | 'local', on }); `routes` is { analysis: [{id}], lesson: [{id}] }.
export function aiExposure(team, routes) {
  const kind = Object.fromEntries((team || []).map((t) => [t.id, t.kind]));
  const ids = [...new Set(['analysis', 'lesson'].flatMap((k) => (routes?.[k] || []).map((r) => r.id)))];
  const pick = (k) => ids.filter((id) => kind[id] === k);
  return { sub: pick('sub'), free: pick('free'), local: pick('local'), none: ids.length === 0 };
}
