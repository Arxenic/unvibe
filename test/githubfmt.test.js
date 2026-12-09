import test from 'node:test';
import assert from 'node:assert/strict';
import { aiExposure, filterRepos, gitTokenEnv, looksLikeToken, maskToken, shapeRepos, validRepoName } from '../server/githubfmt.js';

test('looksLikeToken: accepts token characters, rejects everything else', () => {
  assert.ok(looksLikeToken('github_pat_' + 'A1b2'.repeat(10)));
  assert.ok(looksLikeToken('ghp_' + 'x'.repeat(36)));
  for (const bad of ['', 'short', 'has space ' + 'x'.repeat(30), 'x'.repeat(300), 'tok\nen' + 'x'.repeat(30), 'a;b' + 'x'.repeat(30), null, undefined, 42]) assert.equal(looksLikeToken(bad), false);
});

test('validRepoName: owner/name only', () => {
  assert.ok(validRepoName('marcxxv/unvibe'));
  assert.ok(validRepoName('some-org/app.v2_x'));
  for (const bad of ['unvibe', 'a/b/c', '../etc/passwd', 'a/..', '-a/b', 'a b/c', '', 'a/b c', 'owner/;rm -rf', null]) assert.equal(validRepoName(bad), false, String(bad));
});

test('maskToken never shows the middle', () => {
  const t = 'github_pat_ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const m = maskToken(t);
  assert.equal(m, 'gith…WXYZ');
  assert.ok(!m.includes('ABCDEF'));
  assert.equal(maskToken(''), '');
});

test('shapeRepos keeps the useful fields and drops malformed rows', () => {
  const out = shapeRepos([
    { full_name: 'me/app', private: true, description: 'x'.repeat(500), language: 'JavaScript', pushed_at: '2026-12-01T00:00:00Z', archived: false, fork: true, secret: 'nope' },
    { full_name: 'bad name' }, null, 'str', { private: true },
  ]);
  assert.equal(out.length, 1);
  assert.deepEqual(Object.keys(out[0]).sort(), ['archived', 'description', 'fork', 'fullName', 'language', 'name', 'owner', 'private', 'pushedAt']);
  assert.equal(out[0].description.length, 200);
  assert.equal(out[0].owner, 'me');
  assert.deepEqual(shapeRepos(undefined), []);
});

test('filterRepos matches name or description, case-insensitively', () => {
  const repos = shapeRepos([{ full_name: 'me/Recipe-Box', description: 'Cooking app' }, { full_name: 'me/blog', description: 'my recipes site' }, { full_name: 'me/other', description: '' }]);
  assert.equal(filterRepos(repos, 'RECIPE').length, 2);
  assert.equal(filterRepos(repos, 'cooking').length, 1);
  assert.equal(filterRepos(repos, '  ').length, 3);
  assert.equal(filterRepos(repos, 'zzz').length, 0);
});

test('gitTokenEnv: header goes in environment variables for github.com only, base env kept', () => {
  const env = gitTokenEnv('ghp_' + 'x'.repeat(36), { PATH: '/bin', KEEP: '1' });
  assert.equal(env.KEEP, '1');
  assert.equal(env.GIT_CONFIG_COUNT, '1');
  assert.equal(env.GIT_CONFIG_KEY_0, 'http.https://github.com/.extraheader');
  const b64 = env.GIT_CONFIG_VALUE_0.replace('Authorization: Basic ', '');
  assert.equal(Buffer.from(b64, 'base64').toString(), 'x-access-token:ghp_' + 'x'.repeat(36));
});

test('aiExposure groups the AIs that will see the code', () => {
  const team = [{ id: 'claude', kind: 'sub' }, { id: 'groq', kind: 'free' }, { id: 'ollama', kind: 'local' }];
  const e = aiExposure(team, { analysis: [{ id: 'claude' }, { id: 'groq' }], lesson: [{ id: 'groq' }, { id: 'ollama' }] });
  assert.deepEqual(e, { sub: ['claude'], free: ['groq'], local: ['ollama'], none: false });
  assert.equal(aiExposure([], { analysis: [], lesson: [] }).none, true);
  assert.equal(aiExposure(undefined, undefined).none, true);
});
