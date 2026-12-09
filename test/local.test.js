// Runs server/local.js against a made-up home folder in a temp directory. Never looks at the real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'unvibe-local-test-'));
const fakeHome = path.join(base, 'home'), data = path.join(base, 'data');
const w = (rel, text = 'x') => { const f = path.join(fakeHome, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
w('Projects/app1/package.json', '{}'); w('Projects/app1/src/a.js'); w('Projects/app1/src/b.ts'); w('Projects/app1/node_modules/dep/package.json', '{}');
w('Projects/empty-proj/README.md'); fs.mkdirSync(path.join(fakeHome, 'Projects/empty-proj/.git'), { recursive: true });
w('Projects/notes/a.md'); w('Projects/notes/b.txt');
w('Projects/group/inner/go.mod'); w('Projects/group/inner/main.go');
w('Documents/loose/x.py'); w('Documents/loose/y.py'); w('Documents/loose/z.py');
w('Documents/taxes/2025.pdf');
process.env.HOME = fakeHome; process.env.USERPROFILE = fakeHome; process.env.UNVIBE_HOME = data;
const local = await import('../server/local.js');
test.after(() => fs.rmSync(base, { recursive: true, force: true }));
const P = (...a) => path.join(fakeHome, ...a);

test('suggests only folders that exist, never the home folder itself', () => {
  const r = local.roots();
  assert.deepEqual(r.suggested.map((x) => x.label).sort(), ['~/Documents', '~/Projects']);
  assert.deepEqual(r.approved, []);
});

test('approving: offered folders work, strangers and system folders do not', () => {
  local.roots(); // offers Projects and Documents
  assert.throws(() => local.addRoot(base), /Choose that folder/);
  assert.throws(() => local.addRoot('/usr'), /Choose that folder|too broad/);
  assert.throws(() => local.addRoot('relative/path'), /doesn’t exist/);
  const r = local.addRoot(P('Projects'));
  assert.deepEqual(r.approved.map((x) => x.label), ['~/Projects']);
  assert.deepEqual(local.roots().suggested.map((x) => x.label), ['~/Documents']);
  assert.ok(fs.existsSync(path.join(data, 'local-roots.json')));
});

test('find: projects with their kind and code count; skips docs-only folders, node_modules and does not enter a project', () => {
  const { projects, truncated } = local.findApproved();
  assert.equal(truncated, false);
  const byName = Object.fromEntries(projects.map((p) => [p.name, p]));
  assert.deepEqual(Object.keys(byName).sort(), ['app1', 'empty-proj', 'inner']);
  assert.deepEqual(byName.app1.markers, ['Node']);
  assert.equal(byName.app1.codeFiles, 2);
  assert.equal(byName.app1.hasCode, true);
  assert.equal(byName['empty-proj'].hasCode, false);
  assert.equal(byName['empty-proj'].label, 'No code files found');
  assert.equal(byName.inner.hasCode, true);
  assert.equal(byName.app1.shown, '~/Projects/app1');
});

test('find without any approved folder asks for one', () => {
  local.removeRoot(P('Projects'));
  assert.throws(() => local.findApproved(), /Choose a folder/);
  local.addRoot(P('Projects'));
});

test('a folder with code but no marker file is still found when it has 3+ code files', () => {
  local.addRoot(P('Documents'));
  const names = local.findApproved().projects.map((p) => p.name);
  assert.ok(names.includes('loose'));
  assert.ok(!names.includes('taxes'));
  local.removeRoot(P('Documents'));
});

test('allowed: approved folders and what was found, nothing else', () => {
  assert.equal(local.allowed(P('Projects/app1')), true);
  assert.equal(local.allowed(P('Projects/notes')), true); // inside an approved folder
  assert.equal(local.allowed(P('Documents/taxes')), false);
  assert.equal(local.allowed('/etc'), false);
  assert.equal(local.allowed(P('Projects/../Documents/taxes')), false);
  assert.equal(local.allowed(undefined), false);
});

test('describe: a project reports itself; a plain folder lists the projects inside', () => {
  const one = local.describe(P('Projects/app1'));
  assert.equal(one.isProject, true); assert.deepEqual(one.inside, []);
  const group = local.describe(P('Projects/group'));
  assert.equal(group.isProject, false);
  assert.deepEqual(group.inside.map((p) => p.name), ['inner']);
  const notes = local.describe(P('Projects/notes'));
  assert.equal(notes.hasCode, false); assert.deepEqual(notes.inside, []);
});

test('browse: a chosen folder is described and becomes allowed; cancel and missing folders are handled', async () => {
  process.env.UNVIBE_FAKE_BROWSE = P('Documents/loose');
  const r = await local.browse();
  assert.equal(r.cancelled, false); assert.equal(r.folder.name, 'loose'); assert.equal(r.folder.hasCode, true);
  assert.equal(local.allowed(P('Documents/loose')), true);
  process.env.UNVIBE_FAKE_BROWSE = ''; assert.deepEqual(await local.browse(), { cancelled: true });
  process.env.UNVIBE_FAKE_BROWSE = P('nope'); await assert.rejects(local.browse(), /doesn’t exist/);
  process.env.UNVIBE_FAKE_BROWSE = fakeHome;
  const home = await local.browse();
  assert.equal(home.folder.tooBroad, true); assert.deepEqual(home.folder.inside, []);
  delete process.env.UNVIBE_FAKE_BROWSE;
});

test('a chosen folder that is itself a project is one result, not a place to search (no "src" project)', () => {
  local.roots();
  local.addRoot(P('Projects/app1'));
  const names = local.find([P('Projects/app1')]).projects.map((p) => p.name);
  assert.deepEqual(names, ['app1']);
});

test('folders the system will not let us open are reported, not silently empty', () => {
  const gone = P('Projects/vanished');
  const r = local.find([gone]); // not a directory: skipped, not reported as blocked
  assert.deepEqual(r.projects, []);
  const locked = P('Documents/locked'); fs.mkdirSync(locked); fs.chmodSync(locked, 0o000);
  try {
    if (process.getuid && process.getuid() !== 0) {
      const b = local.find([locked]);
      assert.deepEqual(b.blocked, ['~/Documents/locked']);
      assert.deepEqual(b.projects, []);
    }
  } finally { fs.chmodSync(locked, 0o755); }
});
