// Runs server/github.js against a fake GitHub API on localhost, with a made-up token and an empty data folder.
// Never touches real GitHub or a real login.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const TOKEN = 'github_pat_' + 'TESTONLY0123456789'.repeat(2);
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'unvibe-gh-test-'));
const seen = [];
const mk = (i) => ({ full_name: `tester/repo-${String(i).padStart(3, '0')}`, private: i % 2 === 0, description: i === 3 ? 'recipe box' : '', language: 'JavaScript', pushed_at: '2026-12-01T00:00:00Z' });
const ALL = Array.from({ length: 130 }, (_, i) => mk(i));

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  seen.push({ url: req.url, auth: req.headers.authorization });
  res.setHeader('content-type', 'application/json');
  if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.statusCode = 401; return res.end('{"message":"Bad credentials"}'); }
  if (u.pathname === '/user') return res.end(JSON.stringify({ login: 'tester' }));
  if (u.pathname === '/user/repos') {
    const page = +u.searchParams.get('page') || 1, per = +u.searchParams.get('per_page') || 30;
    return res.end(JSON.stringify(ALL.slice((page - 1) * per, page * per)));
  }
  res.statusCode = 404; res.end('{}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.UNVIBE_HOME = home;
process.env.UNVIBE_GITHUB_API = `http://127.0.0.1:${server.address().port}`;
process.env.PATH = '/nonexistent'; // so a real `gh` on this computer is never used
const gh = await import('../server/github.js');
test.after(() => { server.close(); fs.rmSync(home, { recursive: true, force: true }); });

test('not connected: status says so and listing is refused', async () => {
  assert.equal((await gh.status()).connected, false);
  await assert.rejects(gh.listRepos(), /Connect GitHub first/);
});

test('connect rejects things that are not tokens without calling GitHub', async () => {
  const before = seen.length;
  await assert.rejects(gh.connect('not a token'), /doesn’t look like a GitHub token/);
  await assert.rejects(gh.connect(''), /doesn’t look like/);
  assert.equal(seen.length, before);
});

test('connect rejects a token GitHub does not accept, and saves nothing', async () => {
  await assert.rejects(gh.connect('wrong_token_' + 'x'.repeat(30)), /rejected that token/);
  assert.equal(fs.existsSync(path.join(home, 'github.json')), false);
});

test('connect saves the token in an owner-only file and never returns it', async () => {
  const r = await gh.connect(`  ${TOKEN}  `);
  assert.deepEqual(r, { connected: true, source: 'token', login: 'tester' });
  const f = path.join(home, 'github.json');
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).token, TOKEN);
  if (process.platform !== 'win32') assert.equal(fs.statSync(f).mode & 0o777, 0o600);
  const st = await gh.status();
  assert.deepEqual(st, { connected: true, source: 'token', login: 'tester' });
  assert.ok(!JSON.stringify(st).includes('TESTONLY'));
  assert.equal(gh.tokenForGit(), TOKEN);
});

test('a stale world-readable temp file is never reused for the token', async () => {
  if (process.platform === 'win32') return;
  const tmp = path.join(home, 'github.json.tmp');
  fs.writeFileSync(tmp, 'old', { mode: 0o644 });
  fs.chmodSync(tmp, 0o644);
  await gh.connect(TOKEN);
  assert.equal(fs.existsSync(tmp), false); // renamed into place, nothing left behind
  assert.equal(fs.statSync(path.join(home, 'github.json')).mode & 0o777, 0o600);
});

test('listRepos pages through results (130 repos = 2 pages), shaped, with a filter', async () => {
  const before = seen.length;
  const r = await gh.listRepos({ refresh: true });
  assert.equal(r.login, 'tester');
  assert.equal(r.repos.length, 130);
  assert.equal(seen.slice(before).filter((s) => s.url.startsWith('/user/repos')).length, 2);
  assert.ok(!JSON.stringify(r).includes('TESTONLY'));
  assert.equal(r.repos[0].fullName, 'tester/repo-000');
  assert.equal(r.repos[0].private, true);
  const f = await gh.listRepos({ q: 'recipe' });
  assert.deepEqual(f.repos.map((x) => x.fullName), ['tester/repo-003']);
});

test('listRepos is cached for a minute (no new requests)', async () => {
  await gh.listRepos({ refresh: true });
  const n = seen.length;
  await gh.listRepos({ q: 'repo-1' });
  assert.equal(seen.length, n);
});

test('the token is only ever sent as a Bearer header to the API', () => {
  for (const s of seen.filter((x) => x.auth)) { assert.equal(s.auth.startsWith('Bearer '), true); assert.ok(!s.url.includes('TESTONLY')); }
});

test('disconnect deletes the file and the token', async () => {
  await gh.disconnect();
  assert.equal(fs.existsSync(path.join(home, 'github.json')), false);
  assert.equal(gh.tokenForGit(), null);
  assert.equal((await gh.status()).connected, false);
});
