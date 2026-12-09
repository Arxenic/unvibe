import test from 'node:test';
import assert from 'node:assert/strict';
import { forbiddenRoot, isCodeFile, isInside, labelFor, looksLikeProject, markersIn, pretty } from '../server/localfmt.js';

test('isCodeFile: source files yes, docs and data no', () => {
  for (const f of ['a.js', 'App.TSX', 'main.py', 'x.go', 'style.css', 'index.html']) assert.ok(isCodeFile(f), f);
  for (const f of ['README.md', 'photo.png', 'data.json', 'notes.txt', '.gitignore', 'Makefile', '']) assert.equal(isCodeFile(f), false, f);
});

test('markersIn: names the project kinds once, in order', () => {
  assert.deepEqual(markersIn(['README.md', 'package.json', '.git', 'x.js']), ['Node', 'Git']);
  assert.deepEqual(markersIn(['pyproject.toml', 'requirements.txt']), ['Python']);
  assert.deepEqual(markersIn(['a.txt']), []);
  assert.deepEqual(markersIn(undefined), []);
});

test('looksLikeProject: a marker, or 3+ code files in the folder itself', () => {
  assert.ok(looksLikeProject(['Git'], 0));
  assert.ok(looksLikeProject([], 3));
  assert.equal(looksLikeProject([], 2), false);
  assert.equal(looksLikeProject(undefined, 0), false);
});

test('labelFor is plain about what it found', () => {
  assert.equal(labelFor(['Node'], 1), '1 code file');
  assert.equal(labelFor(['Node'], 42), '42 code files');
  assert.equal(labelFor(['Node'], 300), '300+ code files');
  assert.equal(labelFor(['Git'], 0), 'No code files found');
  assert.equal(labelFor([], 0), 'No code found');
});

test('forbiddenRoot: disk root, home itself and system folders are refused; project folders are fine', () => {
  const home = '/Users/me';
  for (const p of ['/', '/Users/me', '/Users/me/', '/usr/local', '/System/Library', '/etc', '/Library/Foo']) assert.equal(forbiddenRoot(p, home, 'darwin'), true, p);
  for (const p of ['/Users/me/Projects', '/Users/me/Documents', '/Volumes/Work/code']) assert.equal(forbiddenRoot(p, home, 'darwin'), false, p);
  assert.equal(forbiddenRoot('C:\\', 'C:\\Users\\me', 'win32'), true);
  assert.equal(forbiddenRoot('C:\\Windows\\System32', 'C:\\Users\\me', 'win32'), true);
  assert.equal(forbiddenRoot('C:\\Users\\me\\code', 'C:\\Users\\me', 'win32'), false);
});

test('isInside is not fooled by a shared prefix', () => {
  assert.ok(isInside('/a/b/c', '/a/b'));
  assert.ok(isInside('/a/b', '/a/b'));
  assert.equal(isInside('/a/bc', '/a/b'), false);
  assert.equal(isInside('/a', '/a/b'), false);
});

test('markersIn ignores inherited names: a folder called "constructor" is not a marker', () => {
  assert.deepEqual(markersIn(['constructor', 'toString', '__proto__', 'hasOwnProperty']), []);
  assert.deepEqual(markersIn(['constructor', 'go.mod']), ['Go']);
});

test('labelFor says so when the count stopped early', () => {
  assert.equal(labelFor(['Node'], 0, true), 'No code files in the first few folders');
  assert.equal(labelFor(['Node'], 4, true), '4+ code files');
  assert.equal(labelFor(['Node'], 0, false), 'No code files found');
});

test('isInside is case-exact by default (Linux) and ignores case only when asked (Windows, macOS)', () => {
  assert.equal(isInside('/home/me/code/app', '/home/me/Code'), false);
  assert.equal(isInside('/home/me/code/app', '/home/me/Code', true), true);
  assert.equal(isInside('/home/me/Code/app', '/home/me/Code'), true);
  assert.equal(forbiddenRoot('/Usr/local', '/home/me', 'linux'), false); // different folder on Linux
  assert.equal(forbiddenRoot('/Usr/local', '/home/me', 'darwin'), true);
});

test('pretty shortens the home folder only', () => {
  assert.equal(pretty('/Users/me/Projects/app', '/Users/me'), '~/Projects/app');
  assert.equal(pretty('/Users/me', '/Users/me'), '~');
  assert.equal(pretty('/Users/meow/x', '/Users/me'), '/Users/meow/x');
  assert.equal(pretty('/Volumes/Work/x', '/Users/me'), '/Volumes/Work/x');
});
