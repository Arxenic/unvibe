// Repo inventory without AI: files, languages, manifests, and a short outline of each file.
// This is free and fast, and it's what the usage estimate is based on.
import { execFileSync } from 'node:child_process';
import { blockedByMacShim } from './platform.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DIRS, writeJSON, readJSON } from './config.js';
import { tokenForGit } from './github.js';
import { gitTokenEnv } from './githubfmt.js';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', '.turbo', '.vercel',
  '.output', 'coverage', '__pycache__', '.venv', 'venv', 'env', '.mypy_cache', '.pytest_cache', 'vendor', 'target', 'bin', 'obj',
  '.idea', '.vscode', '.expo', 'Pods', '.gradle', '.dart_tool', 'storage', '.cache', 'public/build', 'tmp']);
const SKIP_FILES = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|Gemfile\.lock|poetry\.lock|Cargo\.lock|go\.sum|uv\.lock|\.DS_Store)$|\.min\.(js|css)$|\.map$/i;

export const LANG = {
  js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript',
  py: 'Python', rb: 'Ruby', php: 'PHP', go: 'Go', rs: 'Rust', java: 'Java', kt: 'Kotlin', kts: 'Kotlin', cs: 'C#', swift: 'Swift',
  dart: 'Dart', vue: 'Vue', svelte: 'Svelte', astro: 'Astro', html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'SCSS', sass: 'SCSS', less: 'CSS',
  sql: 'SQL', prisma: 'Prisma', graphql: 'GraphQL', gql: 'GraphQL', sh: 'Shell', ps1: 'PowerShell', blade: 'Blade', erb: 'ERB',
  ex: 'Elixir', exs: 'Elixir', scala: 'Scala', c: 'C', h: 'C', cpp: 'C++', hpp: 'C++', lua: 'Lua', r: 'R',
  json: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', md: 'Markdown', mdx: 'MDX', env: 'Env', xml: 'XML',
};
const CODE_LANGS = new Set(Object.values(LANG).filter((l) => !['JSON', 'YAML', 'TOML', 'Markdown', 'MDX', 'Env', 'XML'].includes(l)));
const MANIFESTS = /(^|\/)(package\.json|requirements\.txt|pyproject\.toml|Pipfile|setup\.py|composer\.json|Gemfile|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|pubspec\.yaml|mix\.exs|[^/]+\.csproj|Dockerfile|docker-compose\.ya?ml|compose\.ya?ml|\.env\.example|\.env\.sample|vercel\.json|netlify\.toml|fly\.toml|render\.yaml|schema\.prisma|drizzle\.config\.[jt]s|supabase\/config\.toml|next\.config\.[jm]?[jt]s|vite\.config\.[jt]s|nuxt\.config\.[jt]s|astro\.config\.m?[jt]s|tsconfig\.json|manage\.py|artisan|app\.json)$/;

const OUTLINE = new RegExp([
  String.raw`^\s*(import|from|require|use|using|package|include)\b`,
  String.raw`^\s*export\b`,
  String.raw`^\s*(async\s+)?(def|class|func|fn|function|interface|type|enum|struct|trait|impl|module|model|table|schema)\b`,
  String.raw`^\s*(public|private|protected|static)\s.*[({]\s*$`,
  String.raw`^\s*(const|let|var)\s+\w+\s*=\s*(async\s*)?(\(|function|\w+\s*=>|create|new|express|Router|z\.)`,
  String.raw`^\s*(@\w+(\.\w+)*\(|@(app|router|api|bp)\.)`,
  String.raw`\b(app|router|server|api|route|Route)\s*[.:]+\s*(get|post|put|patch|delete|use|route|resource|group)\s*\(`,
  String.raw`^\s*(path|re_path|url)\(`,
  String.raw`\b(fetch|axios\.\w+|useQuery|useMutation|supabase\.from|prisma\.\w+\.\w+|db\.(select|insert|update|delete|query))\s*\(`,
  String.raw`^\s*(CREATE|ALTER)\s+TABLE`,
].join('|'), 'i');

export function isGitUrl(s) {
  return /^(https?:\/\/|git@)[^\s]+$/i.test(s.trim()) || /^github\.com\/[\w.-]+\/[\w.-]+/i.test(s.trim()) || /^[\w.-]+\/[\w.-]+$/.test(s.trim());
}

function normalizeGitUrl(s) {
  s = s.trim().replace(/\/+$/, '');
  if (/^[\w.-]+\/[\w.-]+$/.test(s)) s = 'https://github.com/' + s;
  if (/^github\.com\//i.test(s)) s = 'https://' + s;
  const m = s.match(/^https?:\/\/(www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(\.git)?(\/tree\/.*)?$/i);
  if (m) return { url: `https://github.com/${m[2]}/${m[3]}.git`, name: m[3], owner: m[2] };
  if (!/^https:\/\//i.test(s)) throw new Error('Only https Git URLs are supported.');
  const name = s.split('/').pop().replace(/\.git$/, '');
  return { url: s, name, owner: null };
}

// Uses the GitHub CLI's login (if installed and signed in) so private repos work.
// Never lets Git wait on a hidden username prompt or a credential-manager window.
let ghOk = null;
function ghAvailable() {
  if (ghOk !== null) return ghOk;
  try { execFileSync('gh', ['auth', 'status'], { stdio: 'ignore', timeout: 15_000, windowsHide: true }); ghOk = true; } catch { ghOk = false; }
  return ghOk;
}
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '' };
function gitArgs(args) {
  // A token pasted into Unvibe is passed to git through the environment (see gitEnv), so no credential helper is needed.
  const cred = tokenForGit() ? ['-c', 'credential.helper='] : ghAvailable() ? ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential'] : ['-c', 'credential.helper='];
  return [...cred, '-c', 'credential.interactive=false', ...args];
}
// GIT_ENV, plus the pasted GitHub token (if any) as an HTTP header for github.com only.
function gitEnv() { const t = tokenForGit(); return t ? gitTokenEnv(t, GIT_ENV) : GIT_ENV; }
function gitError(e, url) {
  const msg = String(e.stderr || e.message || e);
  if (/could not read Username|Authentication failed|terminal prompts disabled|not found|403|Repository not found/i.test(msg)) {
    return new Error(ghAvailable()
      ? `Couldn't open ${url}. It's private and your GitHub account doesn't have access, or the URL is wrong.`
      : `Couldn't open ${url}. It's private or the URL is wrong. For private repos, press "Connect GitHub" on the home screen, or clone it yourself and scan the folder.`);
  }
  if (e.code === 'ETIMEDOUT' || /timed out/i.test(msg)) return new Error('Downloading the repo took too long. Clone it yourself and scan the folder instead.');
  return new Error('git clone failed: ' + msg.trim().split('\n').slice(-2).join(' ').slice(0, 300));
}

let gitOk = null;
function gitAvailable() {
  if (gitOk !== null) return gitOk;
  // On a Mac without the developer tools, /usr/bin/git only opens an install window: count that as no Git (the .zip path works).
  if (blockedByMacShim('git')) return (gitOk = false);
  try { execFileSync('git', ['--version'], { stdio: 'ignore', timeout: 10_000, windowsHide: true }); gitOk = true; } catch { gitOk = false; }
  return gitOk;
}

// No Git on this computer: download the repo as a .zip from GitHub (public repos) and unpack it.
async function downloadZip(owner, name, dest) {
  const token = tokenForGit();
  // With a pasted token, ask the GitHub API for the zip (works for private repos); the token only goes to api.github.com.
  const url = token ? `https://api.github.com/repos/${owner}/${name}/zipball` : `https://codeload.github.com/${owner}/${name}/zip/HEAD`;
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(300_000), ...(token ? { headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'unvibe' } } : {}) });
  if (res.status === 404) throw new Error(`Couldn't download ${owner}/${name}. It's private or the URL is wrong. For private repos, install Git and the GitHub CLI, or download the project yourself and scan the folder.`);
  if (!res.ok) throw new Error(`GitHub download failed (${res.status}).`);
  const tmp = dest + '.zip';
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  const unpack = dest + '.unpack';
  fs.rmSync(unpack, { recursive: true, force: true }); fs.mkdirSync(unpack, { recursive: true });
  try {
    if (process.platform === 'win32') {
      const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
      const tar = path.join(sys, 'tar.exe'); // built into Windows 10 and 11, reads .zip
      if (fs.existsSync(tar)) execFileSync(tar, ['-xf', tmp, '-C', unpack], { windowsHide: true });
      else execFileSync(path.join(sys, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${tmp}' -DestinationPath '${unpack}' -Force`], { windowsHide: true });
    } else if (process.platform === 'darwin') execFileSync('/usr/bin/tar', ['-xf', tmp, '-C', unpack]);
    else execFileSync('unzip', ['-q', tmp, '-d', unpack]);
  } catch (e) { throw new Error('Could not unpack the download: ' + String(e.message || e).slice(0, 200)); }
  const inner = fs.readdirSync(unpack);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.renameSync(inner.length === 1 ? path.join(unpack, inner[0]) : unpack, dest);
  fs.rmSync(unpack, { recursive: true, force: true }); fs.rmSync(tmp, { force: true });
}

function cloneRepo(src) {
  const { url, name, owner } = normalizeGitUrl(src);
  const dest = path.join(DIRS.repos, `${owner ? owner + '__' : ''}${name}`.replace(/[^\w.-]/g, '_'));
  const opts = { stdio: ['ignore', 'ignore', 'pipe'], timeout: 600_000, windowsHide: true, env: gitEnv() };
  const complete = () => { try { execFileSync('git', ['-C', dest, 'rev-parse', '--verify', 'HEAD'], { stdio: 'ignore', windowsHide: true }); return fs.readdirSync(dest).length > 1; } catch { return false; } };
  if (fs.existsSync(path.join(dest, '.git')) && complete()) {
    try { execFileSync('git', gitArgs(['-C', dest, 'pull', '--ff-only', '--depth', '1']), { ...opts, timeout: 180_000 }); } catch {}
  } else {
    fs.rmSync(dest, { recursive: true, force: true });
    try {
      // Shallow + skip big files (images, videos, dumps); Unvibe ignores files over 400 KB anyway.
      execFileSync('git', gitArgs(['clone', '--depth', '1', '--single-branch', '--no-tags', '--filter=blob:limit=400k', url, dest]), opts);
    } catch (e) {
      fs.rmSync(dest, { recursive: true, force: true });
      throw gitError(e, url);
    }
    if (!complete()) { fs.rmSync(dest, { recursive: true, force: true }); throw new Error('The download finished but no files came with it. Is the repo empty?'); }
  }
  return { root: dest, name, url };
}

function listFiles(root) {
  if (fs.existsSync(path.join(root, '.git'))) {
    try {
      const out = execFileSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { maxBuffer: 64 << 20, windowsHide: true });
      return out.toString('utf8').split('\0').filter(Boolean);
    } catch {}
  }
  const res = [];
  const walk = (dir, rel) => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !SKIP_DIRS.has(r) && !e.name.startsWith('.')) walk(path.join(dir, e.name), r); }
      else if (e.isFile()) res.push(r);
      if (res.length > 20000) return;
    }
  };
  walk(root, '');
  return res;
}

const extOf = (p) => {
  const b = p.split('/').pop();
  if (/^\.env/.test(b)) return 'env';
  if (b === 'Dockerfile') return 'docker';
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(i + 1).toLowerCase() : '';
};

export function projectIdFor(source) {
  const base = source.replace(/\.git$/, '').split(/[\\/]/).filter(Boolean).pop() || 'repo';
  const h = crypto.createHash('sha1').update(source.toLowerCase()).digest('hex').slice(0, 6);
  return `${base.replace(/[^\w.-]/g, '_').toLowerCase()}-${h}`;
}

export async function scanAsync(sourceInput) {
  const input = sourceInput.trim();
  const looksLocal = fs.existsSync(input) && fs.statSync(input).isDirectory();
  if (!looksLocal && isGitUrl(input) && !gitAvailable()) {
    const { name, owner, url } = normalizeGitUrl(input);
    if (!owner) throw new Error('Without Git installed, only github.com links work.');
    const dest = path.join(DIRS.repos, `${owner}__${name}`.replace(/[^\w.-]/g, '_'));
    await downloadZip(owner, name, dest);
    return scan(dest, { source: url, name, kind: 'git' });
  }
  return scan(input);
}

export function scan(sourceInput, override) {
  const input = sourceInput.trim();
  let root, name, source, kind;
  const looksLocal = fs.existsSync(input) && fs.statSync(input).isDirectory();
  if (override) { root = path.resolve(input); ({ name, source, kind } = override); }
  else if (looksLocal) { root = path.resolve(input); name = path.basename(root); source = root; kind = 'folder'; }
  else if (isGitUrl(input)) { const c = cloneRepo(input); root = c.root; name = c.name; source = c.url; kind = 'git'; }
  else throw new Error('Enter a folder on this computer or a GitHub URL.');

  const files = [];
  const langs = {};
  for (const rel of listFiles(root)) {
    const r = rel.replace(/\\/g, '/');
    if (r.split('/').some((seg) => SKIP_DIRS.has(seg)) || SKIP_FILES.test(r)) continue;
    const ext = extOf(r);
    const lang = LANG[ext] || (ext === 'docker' ? 'Docker' : null);
    if (!lang && !MANIFESTS.test(r)) continue;
    const abs = path.join(root, r);
    let st; try { st = fs.statSync(abs); } catch { continue; }
    if (!st.isFile() || st.size > 400_000) continue;
    let text; try { text = fs.readFileSync(abs, 'utf8'); } catch { continue; }
    if (text.includes('\u0000')) continue;
    const lines = text.split(/\r?\n/);
    const isEnvSecret = ext === 'env' && !/example|sample|template/i.test(r);
    const f = { path: r, lang: lang || 'Config', lines: lines.length, bytes: st.size, manifest: MANIFESTS.test(r), envFile: isEnvSecret };
    if (!isEnvSecret && CODE_LANGS.has(f.lang)) {
      const hits = [];
      for (let k = 0; k < lines.length && hits.length < 16; k++) if (OUTLINE.test(lines[k])) hits.push(`${k + 1}: ${lines[k].trim().slice(0, 150)}`);
      f.outline = hits;
    }
    files.push(f);
    langs[f.lang] = (langs[f.lang] || 0) + lines.length;
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  const codeFiles = files.filter((f) => CODE_LANGS.has(f.lang));
  const id = projectIdFor(source);
  const meta = { id, name, source, kind, root, scannedAt: new Date().toISOString() };
  const inv = {
    files,
    totals: { files: files.length, codeFiles: codeFiles.length, lines: codeFiles.reduce((s, f) => s + f.lines, 0) },
    languages: Object.entries(langs).filter(([l]) => CODE_LANGS.has(l)).sort((a, b) => b[1] - a[1]).map(([lang, lines]) => ({ lang, lines })),
    committedEnv: files.filter((f) => f.envFile).map((f) => f.path),
  };
  const dir = path.join(DIRS.projects, id);
  const prev = readJSON(path.join(dir, 'meta.json'), {});
  writeJSON(path.join(dir, 'meta.json'), { ...prev, ...meta, createdAt: prev.createdAt || meta.scannedAt });
  writeJSON(path.join(dir, 'inventory.json'), inv);
  return { meta, inventory: inv };
}

// Compact text description of the repo for the AI (tree + manifests + outlines).
export function repoDigest(meta, inv, { scope = 'all', maxChars = 140_000 } = {}) {
  const skipForCore = (p) => /(^|\/)(tests?|__tests__|spec|e2e|cypress|docs?|stories|storybook|examples?|fixtures|mocks?|\.github)(\/|$)|(^|\/)test[-_]|\.(test|spec|stories)\.\w+$/i.test(p);
  let files = inv.files.filter((f) => !f.envFile);
  if (scope === 'core') {
    const core = files.filter((f) => !skipForCore(f.path) && !['CSS', 'SCSS', 'Markdown', 'MDX'].includes(f.lang));
    files = core.some((f) => f.outline) ? core : files;
  }
  const parts = [];
  parts.push(`Repository: ${meta.name}\nCode files: ${inv.totals.codeFiles}, code lines: ${inv.totals.lines}`);
  parts.push('Languages: ' + inv.languages.map((l) => `${l.lang} ${l.lines}`).join(', '));
  if (inv.committedEnv.length) parts.push('Committed env files (contents withheld): ' + inv.committedEnv.join(', '));
  parts.push('\n## File list (path, lines)\n' + files.map((f) => `${f.path} (${f.lines})`).join('\n'));
  const manifests = files.filter((f) => f.manifest && f.bytes < 30_000 && !/tsconfig/.test(f.path)).slice(0, 25);
  let budget = maxChars - parts.join('\n').length;
  const mParts = [];
  for (const m of manifests) {
    let t; try { t = fs.readFileSync(path.join(meta.root, m.path), 'utf8'); } catch { continue; }
    t = t.length > 4000 ? t.slice(0, 4000) + '\n…(truncated)' : t;
    if (budget - t.length < 20_000) break;
    mParts.push(`--- ${m.path} ---\n${t}`); budget -= t.length + 20;
  }
  if (mParts.length) parts.push('\n## Manifests and config\n' + mParts.join('\n'));
  const oParts = [];
  for (const f of files) {
    if (!f.outline || !f.outline.length) continue;
    const block = `### ${f.path}\n${f.outline.join('\n')}`;
    if (budget - block.length < 0) { oParts.push('…(more files omitted for size)'); break; }
    oParts.push(block); budget -= block.length + 1;
  }
  if (oParts.length) parts.push('\n## Outlines (line number: imports, declarations, routes, data calls)\n' + oParts.join('\n'));
  return parts.join('\n');
}

export function readLines(meta, relPath) {
  const abs = path.resolve(meta.root, relPath);
  if (!abs.startsWith(path.resolve(meta.root))) throw new Error('Path outside the repo');
  // a link inside the project can point anywhere on the computer: check where it really leads
  const root = fs.realpathSync(meta.root), real = fs.realpathSync(abs);
  if (real !== root && !real.startsWith(root + path.sep)) throw new Error('Path outside the repo');
  return fs.readFileSync(real, 'utf8').replace(/\r\n?/g, '\n').split('\n');
}

// What changed in the repo since Unvibe scanned it. Never touches the learner's copy (no pull): for a downloaded
// repo it fetches the newest commits and compares; for a folder on this computer it compares with the commit that was
// current when it was scanned, plus edits not committed yet. Lessons keep matching the code they were made from.
export function changesSince(meta) {
  const root = meta.root;
  const run = (args) => execFileSync('git', gitArgs(['-C', root, ...args]), { encoding: 'utf8', timeout: 120_000, windowsHide: true, env: gitEnv(), maxBuffer: 32 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
  if (!gitAvailable()) return { ok: false, message: 'Git isn’t installed on this computer, so Unvibe can’t compare versions.' };
  try { run(['rev-parse', '--is-inside-work-tree']); } catch { return { ok: false, message: 'This folder isn’t a Git repo, so there is no history to compare.' }; }
  let base, target = null, where;
  try {
    if (meta.kind === 'git') {
      base = run(['rev-parse', 'HEAD']).trim();
      run(['fetch', '--quiet', '--depth', '50', 'origin']);
      target = run(['rev-parse', 'FETCH_HEAD']).trim(); where = 'on GitHub';
    } else {
      base = run(['rev-list', '-1', `--before=${meta.scannedAt}`, 'HEAD']).trim();
      where = 'in your folder';
      if (!base) return { ok: false, message: 'There is no commit from before the scan to compare with.' };
    }
  } catch (e) { return { ok: false, message: gitError(e, meta.source).message }; }
  const range = target ? [base, target] : [base];
  const files = run(['diff', '--name-status', '-M', ...range]).trim().split('\n').filter(Boolean).map((l) => {
    const [st, ...p] = l.split('\t'); return { status: st[0], path: p[p.length - 1].replace(/\\/g, '/'), from: p.length > 1 ? p[0] : null };
  });
  if (!target) for (const f of run(['ls-files', '--others', '--exclude-standard']).trim().split('\n').filter(Boolean)) files.push({ status: 'A', path: f.replace(/\\/g, '/'), from: null, untracked: true });
  const patch = files.length ? run(['diff', '-M', '--unified=3', ...range]) : '';
  const commits = run(['log', '--format=%h %s', `${base}..${target || 'HEAD'}`]).trim().split('\n').filter(Boolean).slice(0, 30);
  return { ok: true, base: base.slice(0, 7), target: target ? target.slice(0, 7) : 'working copy', where, files, patch, commits };
}
