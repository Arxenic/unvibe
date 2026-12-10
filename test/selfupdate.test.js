// Updates made-up app folders from a made-up download, and real throwaway git repos. Never touches the real app or data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';   // not Git's tar, which misreads C:\ paths
let hasGit = true; try { execFileSync('git', ['--version'], { stdio: 'pipe' }); } catch { hasGit = false; }

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'unvibe-selfupdate-test-'));
process.env.UNVIBE_HOME = path.join(base, 'home');
const { updateFiles, updateGit, restartArgs } = await import('../server/selfupdate.js');

let n = 0;
const mk = () => { const d = path.join(base, 'c' + n++); fs.mkdirSync(d, { recursive: true }); return d; };
const w = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const r = (f) => fs.readFileSync(f, 'utf8');
const SHA = 'b'.repeat(40);

function release(name = 'unvibe', files = {}) {                    // a .tar.gz like GitHub's: one folder holding the project
  const d = mk(), top = path.join(d, `unvibe-${SHA}`);
  const all = { 'package.json': JSON.stringify({ name }), 'bin/unvibe.js': 'new bin', 'server/index.js': 'new server', 'web/index.html': 'new html', 'web/added.js': 'added', ...files };
  for (const [f, t] of Object.entries(all)) w(path.join(top, f), t);
  const out = path.join(d, 'r.tar.gz');
  execFileSync(TAR, ['-czf', out, '-C', d, `unvibe-${SHA}`]);
  return fs.readFileSync(out);
}
function oldApp() {
  const d = mk();
  w(path.join(d, 'package.json'), '{"name":"unvibe"}'); w(path.join(d, 'bin/unvibe.js'), 'old bin'); w(path.join(d, 'server/index.js'), 'old server');
  w(path.join(d, 'web/index.html'), 'old html'); w(path.join(d, 'web/removed-later.js'), 'stale'); w(path.join(d, '.unvibe-build.json'), '{"sha":"' + 'a'.repeat(40) + '"}');
  return d;
}
const serve = (bytes, status = 200, headers = {}) => async () => ({ ok: status === 200, status, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, arrayBuffer: async () => bytes });
const go = (app, bytes, extra = {}) => updateFiles({ appDir: app, sha: SHA, repo: 'o/r', workDir: path.join(mk(), 'work'), fetchFn: serve(bytes), ...extra });

test('files update: new files in, old files updated, stale files gone, build stamp moved on, scratch folder cleaned', async () => {
  const app = oldApp(), work = path.join(mk(), 'work');
  w(path.join(app, 'gone/deep/x.js'), 'old');
  await go(app, release(), { workDir: work });
  assert.equal(r(path.join(app, 'server/index.js')), 'new server');
  assert.equal(r(path.join(app, 'web/added.js')), 'added');
  assert.equal(fs.existsSync(path.join(app, 'web/removed-later.js')), false);
  assert.equal(fs.existsSync(path.join(app, 'gone')), false);                      // a folder the new version dropped entirely is removed too
  assert.equal(JSON.parse(r(path.join(app, '.unvibe-build.json'))).sha, SHA);
  assert.equal(fs.existsSync(work), false);
});

test('a data folder inside the app folder is never touched', async () => {
  const app = oldApp(), data = path.join(app, '.data');
  w(path.join(data, 'settings.json'), 'precious'); w(path.join(data, 'projects/p1/progress.json'), 'mine');
  await go(app, release(), { protect: [data], workDir: path.join(data, 'update-tmp') });
  assert.equal(r(path.join(data, 'settings.json')), 'precious');
  assert.equal(r(path.join(data, 'projects/p1/progress.json')), 'mine');
  assert.equal(r(path.join(app, 'server/index.js')), 'new server');
});

test('refuses when the data folder is the app folder itself, before touching even the scratch folder', async () => {
  const app = oldApp(), work = path.join(app, 'update-tmp');          // with data folder = app folder, the scratch folder lives inside it
  w(path.join(work, 'sentinel.txt'), 'keep me');
  await assert.rejects(go(app, release(), { protect: [app], workDir: work }), /same folder as the app/);
  assert.equal(r(path.join(work, 'sentinel.txt')), 'keep me');
  assert.equal(r(path.join(app, 'server/index.js')), 'old server');
});

test('a leftover backup that cannot be moved aside stops the update and is not deleted', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const app = oldApp(), parent = mk(), work = path.join(parent, 'work');
  w(path.join(work, 'old/server/index.js'), 'rescue me');
  fs.chmodSync(parent, 0o555);                                         // renaming the scratch folder is not allowed
  try {
    await assert.rejects(go(app, release(), { workDir: work }), /could not be moved aside/);
    assert.equal(r(path.join(work, 'old/server/index.js')), 'rescue me');
    assert.equal(r(path.join(app, 'server/index.js')), 'old server');
  } finally { fs.chmodSync(parent, 0o755); }
});

test('if putting the old version back also fails, the backup is kept and its location reported', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const app = oldApp(), work = path.join(mk(), 'work');
  w(path.join(app, 'ro/a.txt'), 'locked'); fs.chmodSync(path.join(app, 'ro/a.txt'), 0o444); fs.chmodSync(path.join(app, 'ro'), 0o555);   // a file that can be neither removed nor overwritten
  try {
    await assert.rejects(go(app, release(), { workDir: work }), /could not be put back[\s\S]*saved in/);
    assert.equal(r(path.join(work, 'old/server/index.js')), 'old server');                  // the backup is still there
  } finally { fs.chmodSync(path.join(app, 'ro'), 0o755); fs.chmodSync(path.join(app, 'ro/a.txt'), 0o644); }
});

test('a download that is not Unvibe changes nothing', async () => {
  const app = oldApp();
  await assert.rejects(go(app, release('something-else')), /not what Unvibe expected/);
  assert.equal(r(path.join(app, 'server/index.js')), 'old server');
  assert.equal(fs.existsSync(path.join(app, 'web/added.js')), false);
});

test('a failed download, a failed unpack, a bad commit ID: friendly error, nothing changed', async () => {
  const app = oldApp();
  await assert.rejects(go(app, Buffer.alloc(0), { fetchFn: serve(null, 404) }), /Could not download/);
  await assert.rejects(go(app, Buffer.from('not a tarball')), /Could not unpack/);
  await assert.rejects(go(app, Buffer.alloc(0), { fetchFn: serve(Buffer.alloc(0), 200, { 'content-length': String(500 * 1024 * 1024) }) }), /not what Unvibe expected/);   // too big: refused before reading
  await assert.rejects(updateFiles({ appDir: app, sha: 'main', repo: 'o/r', workDir: mk() }), /No update/);
  assert.equal(r(path.join(app, 'server/index.js')), 'old server');
});

test('if copying fails half way, the old version is put back', async () => {
  const app = oldApp();
  fs.mkdirSync(path.join(app, 'web/added.js'));                   // makes copying "web/added.js" fail after other files were already replaced
  await assert.rejects(go(app, release()), /put back/);
  assert.equal(r(path.join(app, 'server/index.js')), 'old server');
  assert.equal(r(path.join(app, 'bin/unvibe.js')), 'old bin');
  assert.equal(r(path.join(app, 'web/removed-later.js')), 'stale');
  assert.equal(JSON.parse(r(path.join(app, '.unvibe-build.json'))).sha, 'a'.repeat(40));   // still claims the old version
});

test('git copies update with a fast-forward pull, and refuse when there is work of their own', { skip: !hasGit }, async () => {
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, env, stdio: 'pipe' }).toString();
  const origin = mk(); git(origin, 'init', '-q', '--bare', '-b', 'main');
  const a = path.join(mk(), 'a'), b = path.join(mk(), 'b');
  git(base, 'clone', '-q', origin, a); w(path.join(a, 'f.txt'), '1'); git(a, 'add', '.'); git(a, 'commit', '-qm', 'one'); git(a, 'push', '-q', 'origin', 'HEAD:main');
  git(a, 'branch', '-q', '--set-upstream-to=origin/main');
  git(base, 'clone', '-q', origin, b); w(path.join(b, 'f.txt'), '2'); git(b, 'commit', '-qam', 'two'); git(b, 'push', '-q', 'origin', 'HEAD:main');
  w(path.join(a, 'f.txt'), 'mine');                                // uncommitted change of their own
  const target = git(b, 'rev-parse', 'HEAD').trim();
  await assert.rejects(updateGit({ appDir: a, sha: target }), /changes of your own/);
  assert.equal(r(path.join(a, 'f.txt')), 'mine');
  git(a, 'checkout', '-q', 'f.txt');
  await assert.rejects(updateGit({ appDir: a, sha: 'c'.repeat(40) }), /different copy of Unvibe/);   // not the version we promised: refuse
  assert.equal(r(path.join(a, 'f.txt')), '1');
  await updateGit({ appDir: a, sha: target });
  assert.equal(r(path.join(a, 'f.txt')), '2');
  await assert.rejects(updateGit({ appDir: a, sha: target }), /Nothing new came in/);          // already there
  // a checkout on another branch is never moved
  const a3 = path.join(mk(), 'a3'); git(base, 'clone', '-q', origin, a3); git(a3, 'reset', '-q', '--hard', 'HEAD~1'); git(a3, 'checkout', '-q', '-b', 'my-work');
  await assert.rejects(updateGit({ appDir: a3, sha: target }), /branch "my-work", not main/);
  assert.equal(r(path.join(a3, 'f.txt')), '1');
  // a branch that moved on after the update was announced is not installed
  w(path.join(b, 'f.txt'), '3'); git(b, 'commit', '-qam', 'three'); git(b, 'push', '-q', 'origin', 'HEAD:main');
  const a2 = path.join(mk(), 'a2'); git(base, 'clone', '-q', origin, a2); git(a2, 'reset', '-q', '--hard', 'HEAD~2');
  await updateGit({ appDir: a2, sha: target });                                                 // asked for "two"; "three" exists but is not taken
  assert.equal(r(path.join(a2, 'f.txt')), '2');
});

test('the restarted copy keeps the options, on the port we were actually using, without opening a new tab', () => {
  assert.deepEqual(restartArgs(['node', '/x/bin/unvibe.js', '--home', '/d', '--port', '4317', '--log'], 4318), ['/x/bin/unvibe.js', '--home', '/d', '--log', '--port', '4318', '--no-open']);
  assert.deepEqual(restartArgs(['node', '/x/bin/unvibe.js'], 4317), ['/x/bin/unvibe.js', '--port', '4317', '--no-open']);
});
