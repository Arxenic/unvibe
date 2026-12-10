// Runs server/update.js against made-up app folders and a fake GitHub. Never touches the network or the real data folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'unvibe-update-test-'));
process.env.UNVIBE_HOME = path.join(base, 'home');            // so importing the server code never creates the real ~/.unvibe
const { createUpdater, installedBuild, startBackground } = await import('../server/update.js');
let n = 0;
const mk = () => { const d = path.join(base, 'case' + n++); fs.mkdirSync(d, { recursive: true }); return d; };
const w = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const sha = (c) => String(c).repeat(40).slice(0, 40);
const OLD = sha('a'), NEW = sha('b'), NEWER = sha('c');

const installerApp = (s = OLD) => { const d = mk(); w(path.join(d, '.unvibe-build.json'), JSON.stringify({ sha: s, channel: 'installer' })); return d; };
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

// A fake GitHub. `state.compare` and `state.commits` can be changed between calls.
function fakeGitHub(state) {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    if (state.throws) throw new Error('offline');
    if (/\/compare\//.test(url)) return reply(state.cmpStatus || 200, state.compare);
    if (/\/commits\?/.test(url)) return reply(200, state.commits);
    return reply(404, {});
  };
  return { fetchFn, calls };
}
const commits = (...titles) => titles.map((t, i) => ({ sha: sha(String.fromCharCode(98 + i)), commit: { message: t, committer: { date: '2026-12-10T00:00:00Z' } } }));
const updaterFor = (appDir, gh, extra = {}) => {
  const clock = { t: 1_800_000_000_000 };
  const u = createUpdater({ appDir, file: path.join(mk(), 'update-check.json'), fetchFn: gh.fetchFn, now: () => clock.t, enabled: () => true, repo: 'Arxenic/unvibe', base: 'https://fake.test', platform: 'win32', ...extra });
  return { u, clock };
};

test('installedBuild: installer stamp wins; bad stamp is ignored', () => {
  assert.deepEqual(installedBuild(installerApp()), { sha: OLD, kind: 'installer' });
  const d = mk(); w(path.join(d, '.unvibe-build.json'), '{"sha":"nope"}');
  assert.equal(installedBuild(d), null);
  w(path.join(mk(), 'x'), '1');
  assert.equal(installedBuild(mk()), null);
});

test('installedBuild reads a git checkout without git: loose ref, packed ref, detached, worktree', () => {
  let d = mk(); w(path.join(d, '.git/HEAD'), 'ref: refs/heads/main\n'); w(path.join(d, '.git/refs/heads/main'), OLD + '\n');
  assert.deepEqual(installedBuild(d), { sha: OLD, kind: 'git' });
  d = mk(); w(path.join(d, '.git/HEAD'), 'ref: refs/heads/main\n'); w(path.join(d, '.git/packed-refs'), `# pack-refs\n${NEW} refs/heads/main\n${OLD} refs/heads/other\n`);
  assert.equal(installedBuild(d).sha, NEW);
  d = mk(); w(path.join(d, '.git/HEAD'), OLD + '\n');
  assert.equal(installedBuild(d).sha, OLD);
  // worktree: ".git" is a file; the branch lives in the main repo's folder (commondir)
  const main = mk(); w(path.join(main, '.git/refs/heads/feat'), NEWER);
  const wt = path.join(main, '.git/worktrees/wt'); w(path.join(wt, 'HEAD'), 'ref: refs/heads/feat\n'); w(path.join(wt, 'commondir'), '../..');
  const app = mk(); w(path.join(app, '.git'), `gitdir: ${wt}\n`);
  assert.equal(installedBuild(app).sha, NEWER);
});

test('installedBuild refuses a ref that climbs out of the git folder', () => {
  const d = mk(); w(path.join(d, '.git/HEAD'), 'ref: ../../../etc/passwd\n');
  assert.equal(installedBuild(d), null);
});

test('an update is found, summarised, and shown with the right steps', async () => {
  const gh = fakeGitHub({ compare: { status: 'ahead', ahead_by: 2 }, commits: commits('Add the update notice', 'Merge pull request #9 from a/b', 'Old change') });
  const { u } = updaterFor(installerApp(), gh);
  assert.equal(u.status().available, false);                   // nothing known yet: no network call from status()
  assert.equal(gh.calls.length, 0);
  await u.check();
  const s = u.status();
  assert.equal(s.available, true);
  assert.equal(s.behind, 2);
  assert.deepEqual(s.titles, ['Add the update notice']);
  assert.match(s.how.text, /Unvibe-Setup/);
  assert.equal(s.url, `https://github.com/Arxenic/unvibe/compare/${OLD}...main`);
  assert.match(gh.calls[0], new RegExp(`/repos/Arxenic/unvibe/compare/${OLD}\\.\\.\\.main`));
});

test('up to date: no badge, remembers when it checked', async () => {
  const gh = fakeGitHub({ compare: { status: 'identical', ahead_by: 0 } });
  const { u } = updaterFor(installerApp(), gh);
  await u.check();
  const s = u.status();
  assert.equal(s.available, false);
  assert.ok(s.checkedAt);
  assert.equal(gh.calls.length, 1);                            // no second request for the commit list
});

test('only one network check a day; a new install is checked at once', async () => {
  const gh = fakeGitHub({ compare: { status: 'identical', ahead_by: 0 } });
  const app = installerApp();
  const { u, clock } = updaterFor(app, gh);
  await u.check(); await u.check();
  assert.equal(gh.calls.length, 1);
  clock.t += 25 * 3600_000; await u.check();
  assert.equal(gh.calls.length, 2);
  w(path.join(app, '.unvibe-build.json'), JSON.stringify({ sha: NEW }));   // learner re-installed: different build
  await u.check();
  assert.equal(gh.calls.length, 3);
});

test('stays silent: switch off, unknown version, a commit GitHub does not know, offline, server errors', async () => {
  let gh = fakeGitHub({ compare: { status: 'ahead', ahead_by: 1 }, commits: commits('x') });
  let { u } = updaterFor(installerApp(), gh, { enabled: () => false });
  await u.check({ force: true });
  assert.equal(gh.calls.length, 0); assert.equal(u.status().enabled, false);

  ({ u } = updaterFor(mk(), gh));
  await u.check({ force: true });
  assert.equal(gh.calls.length, 0); assert.equal(u.status().known, false);

  gh = fakeGitHub({ cmpStatus: 404, compare: {} });            // a fork's or a local commit
  ({ u } = updaterFor(installerApp(), gh));
  await u.check();
  assert.equal(u.status().available, false);
  assert.equal(u.status().comparable, false);                  // Settings must not claim "newest version" here

  gh = fakeGitHub({ throws: true });                           // offline: must not throw, must not record a check
  ({ u } = updaterFor(installerApp(), gh));
  await u.check(); assert.equal(u.status().available, false); assert.equal(u.status().checkedAt, null);

  gh = fakeGitHub({ cmpStatus: 500, compare: {} });
  ({ u } = updaterFor(installerApp(), gh));
  await u.check(); assert.equal(u.status().checkedAt, null);
});

test('rate limited: waits until tomorrow, even for "Check now"', async () => {
  const gh = fakeGitHub({ cmpStatus: 403, compare: {} });
  const { u, clock } = updaterFor(installerApp(), gh);
  await u.check();
  await u.check({ force: true });
  await u.check();                                              // a restart or the 6-hourly timer: also quiet
  assert.equal(gh.calls.length, 1);
  clock.t += 25 * 3600_000; await u.check();
  assert.equal(gh.calls.length, 2);
});

test('"Not now" hides this update; a newer one shows again', async () => {
  const state = { compare: { status: 'ahead', ahead_by: 1 }, commits: commits('First') };
  const gh = fakeGitHub(state);
  const { u, clock } = updaterFor(installerApp(), gh);
  await u.check();
  const first = u.status();
  assert.equal(first.available, true);
  const after = u.dismiss(first.latest);
  assert.equal(after.available, false);                         // badge hidden...
  assert.equal(after.pending, true);                            // ...but Settings still knows an update exists
  assert.equal(u.dismiss('not-a-sha').available, false);
  state.compare = { status: 'ahead', ahead_by: 2 }; state.commits = [{ sha: NEWER, commit: { message: 'Second' } }, ...commits('First')];
  clock.t += 25 * 3600_000; await u.check();
  const second = u.status();
  assert.equal(second.available, true);
  assert.equal(second.latest, NEWER);
});

test('a git checkout gets the git steps; local commits (diverged) still get a notice', async () => {
  const d = mk(); w(path.join(d, '.git/HEAD'), OLD); 
  const gh = fakeGitHub({ compare: { status: 'diverged', ahead_by: 1, behind_by: 3 }, commits: commits('Upstream change') });
  const { u } = updaterFor(d, gh);
  await u.check();
  const s = u.status();
  assert.equal(s.how.command, 'git pull');
  assert.equal(s.diverged, true);
});

test('hostile commit text only ever appears as text in the status, never in the link', async () => {
  const gh = fakeGitHub({ compare: { status: 'ahead', ahead_by: 1 }, commits: commits('<script>alert(1)</script>') });
  const { u } = updaterFor(installerApp(), gh);
  await u.check();
  const s = u.status();
  assert.equal(s.titles[0], '<script>alert(1)</script>');     // the page escapes it
  assert.match(s.url, /^https:\/\/github\.com\/Arxenic\/unvibe\/compare\/[0-9a-f]{40}\.\.\.main$/);
});

test('startBackground prints one line for a known update, once', async () => {
  const gh = fakeGitHub({ compare: { status: 'ahead', ahead_by: 3 }, commits: commits('A', 'B', 'C') });
  const { u } = updaterFor(installerApp(), gh);
  await u.check();
  const lines = [];
  startBackground(u, (l) => lines.push(l));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /3 new changes/);
  assert.match(lines[0], /Update now/);
});

test('apply installs the known update once, and only when there is one', async () => {
  const gh = fakeGitHub({ compare: { status: 'ahead', ahead_by: 1 }, commits: commits('Newer') });
  const calls = [];
  let release; const gate = new Promise((ok) => { release = ok; });
  const { u } = updaterFor(installerApp(), gh, { doFiles: async (a) => { calls.push(a); await gate; }, work: path.join(mk(), 'work') });
  await assert.rejects(u.apply(), /No update/);                // nothing known yet
  await u.check();
  const first = u.apply();
  await assert.rejects(u.apply(), /already being installed/);  // a second click while the first runs
  release(); await first;
  assert.equal(calls.length, 1);
  assert.equal(calls[0].sha, sha('b'));
  assert.equal(u.status().available, false);                   // the badge is gone until the restarted copy looks again
  await assert.rejects(u.apply(), /No update/);
});

test('apply uses git for git checkouts', async () => {
  const d = mk(); w(path.join(d, '.git/HEAD'), OLD);
  const gh = fakeGitHub({ compare: { status: 'ahead', ahead_by: 1 }, commits: commits('Newer') });
  let used = null;
  const { u } = updaterFor(d, gh, { doGit: async (a) => { used = 'git'; assert.equal(a.sha, sha('b')); }, doFiles: async () => { used = 'files'; } });
  await u.check(); await u.apply();
  assert.equal(used, 'git');
});

test('a rate limit on the commit list also means "try tomorrow"', async () => {
  const gh = fakeGitHub({ compare: { status: 'ahead', ahead_by: 1 }, commits: commits('Newer') });
  const wrapped = async (url) => (/\/commits\?/.test(url) ? { status: 403, ok: false, json: async () => ({}) } : gh.fetchFn(url));
  const { u, clock } = updaterFor(installerApp(), { fetchFn: wrapped });
  await u.check();
  await u.check({ force: true });                                 // "Check now": still quiet
  clock.t += 3600_000; await u.check();                           // an hour later: still quiet
  assert.equal(gh.calls.length, 1);                               // only the first compare call ever went out
  clock.t += 25 * 3600_000; await u.check();
  assert.equal(gh.calls.length, 2);                               // tomorrow it tries again
});

test('nothing new may start while an update is being installed', async () => {
  const jobs = await import('../server/jobs.js');
  assert.equal(jobs.beginUpdate(), true);
  assert.throws(() => jobs.newJob('analysis', 'p', ['x']), /installing an update/);
  assert.equal(jobs.beginUpdate(), false);                        // and a second update cannot start either
  jobs.endUpdate();
  const j = jobs.newJob('analysis', 'p', ['x']);
  assert.equal(jobs.beginUpdate(), false);                        // a running job blocks the update
  j.status = 'done';
  assert.equal(jobs.beginUpdate(), true); jobs.endUpdate();
});
