import test from 'node:test';
import assert from 'node:assert/strict';
import { due, howTo, isSha, parseRepo, summarize, titleOf, visible } from '../server/updatefmt.js';

const sha = (n) => String(n).padStart(40, '0').replace(/./g, (c, i) => (i < 39 ? '0' : c));
const commit = (n, message) => ({ sha: sha(n), commit: { message, committer: { date: '2026-12-10T00:00:00Z' } } });

test('parseRepo accepts plain GitHub URLs only', () => {
  assert.equal(parseRepo('https://github.com/Arxenic/unvibe.git'), 'Arxenic/unvibe');
  assert.equal(parseRepo('git+https://github.com/a/b'), 'a/b');
  assert.equal(parseRepo('https://evil.example/a/b'), null);
  assert.equal(parseRepo('https://github.com/a/b/../../c'), null);
  assert.equal(parseRepo(undefined), null);
});

test('titleOf: first line only, trimmed, merges hidden, long ones cut', () => {
  assert.equal(titleOf('Fix the quiz\n\nlong body'), 'Fix the quiz');
  assert.equal(titleOf('Merge pull request #4 from x/y'), null);
  assert.equal(titleOf('Merge branch main into feat'), null);
  assert.equal(titleOf('   '), null);
  assert.equal(titleOf('x'.repeat(300)).length, 100);
  assert.ok(titleOf('x'.repeat(300)).endsWith('…'));
});

test('titleOf keeps hostile text as plain text (the page escapes it)', () => {
  assert.equal(titleOf('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>');
});

test('summarize: only when main is ahead; newest first; counts what is left', () => {
  const recent = [commit(9, 'Newest'), commit(8, 'Merge pull request #1'), commit(7, 'Middle'), commit(6, 'Old')];
  const r = summarize({ status: 'ahead', ahead_by: 3 }, recent, { max: 5 });
  assert.deepEqual(r.titles, ['Newest', 'Middle']);                  // only the 3 newest commits count; the merge is hidden
  assert.equal(r.behind, 3);
  assert.equal(r.latest, sha(9));
  assert.equal(r.more, 1);
  assert.equal(summarize({ status: 'identical', ahead_by: 0 }, recent), null);
  assert.equal(summarize({ status: 'behind', ahead_by: 0 }, recent), null);
  assert.equal(summarize({ status: 'ahead', ahead_by: 2 }, []), null);
  assert.equal(summarize({ status: 'ahead', ahead_by: 2 }, [{ sha: 'nope', commit: { message: 'x' } }]), null);
  assert.equal(summarize({ status: 'diverged', ahead_by: 1 }, recent).diverged, true);
});

test('summarize caps the list and reports the rest', () => {
  const recent = Array.from({ length: 12 }, (_, i) => commit(100 - i, `Change ${i}`));
  const r = summarize({ status: 'ahead', ahead_by: 12 }, recent, { max: 5 });
  assert.equal(r.titles.length, 5);
  assert.equal(r.more, 7);
});

test('due: once a day, and not while backing off', () => {
  const now = 10 * 24 * 3600 * 1000;
  assert.equal(due({}, now), true);
  assert.equal(due({ checkedAt: now - 3600_000 }, now), false);
  assert.equal(due({ checkedAt: now - 25 * 3600_000 }, now), true);
  assert.equal(due({ checkedAt: now - 25 * 3600_000, backoffUntil: now + 1000 }, now), false);
});

test('visible: a dismissed update stays hidden until a newer one arrives', () => {
  assert.equal(visible({ latest: sha(1) }, undefined), true);
  assert.equal(visible({ latest: sha(1) }, sha(1)), false);
  assert.equal(visible({ latest: sha(2) }, sha(1)), true);
  assert.equal(visible(null, undefined), false);
});

test('howTo gives the right steps for each way of installing', () => {
  assert.equal(howTo('git').command, 'git pull');
  assert.match(howTo('installer', 'win32').text, /Unvibe-Setup/);
  assert.equal(howTo('installer', 'darwin').command, null);
  assert.match(howTo('installer', 'darwin').text, /Terminal/);        // the Mac installer: paste the line again
  assert.match(howTo('installer', 'linux').text, /Download the newest/);
  assert.ok(isSha(sha(5)) && !isSha('abc'));
});
