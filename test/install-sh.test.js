// Runs the real macOS installer (site/install.sh) against a made-up Unvibe download, in a throwaway folder whose
// name has a space and an apostrophe. Never touches ~/Applications, ~/.unvibe or LaunchServices. macOS only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mac = process.platform === 'darwin';
const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(repo, 'site', 'install.sh');

test('install.sh is valid bash 3.2 (the bash every Mac ships)', { skip: process.platform === 'win32' }, () => {
  execFileSync('/bin/bash', ['-n', script]);
});

test('the macOS installer installs, updates, launches and uninstalls', { skip: !mac && 'macOS only' }, () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "unvibe install test's "));
  const DIR = path.join(base, 'Unvibe Install'), APPS = path.join(base, 'Apps'), DATA = path.join(base, 'my data');
  // A tiny stand-in for Unvibe: its bin/unvibe.js just writes down how it was started.
  const fake = (name, version, body) => {
    const src = path.join(base, 'src-' + name), root = path.join(src, 'unvibe-' + name);
    fs.mkdirSync(path.join(root, 'bin'), { recursive: true });
    fs.mkdirSync(path.join(root, 'site', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name, version }, null, 2));
    fs.writeFileSync(path.join(root, 'bin', 'unvibe.js'), body ?? `require('fs').writeFileSync(process.argv[process.argv.indexOf('--home') + 1] + '/started.json', JSON.stringify({ argv: process.argv.slice(2), path: process.env.PATH, cwd: process.cwd() }));`);
    fs.copyFileSync(path.join(repo, 'site', 'assets', 'unvibe-512.png'), path.join(root, 'site', 'assets', 'unvibe-512.png'));
    const tgz = path.join(base, name + '-' + version + '.tar.gz');
    execFileSync('tar', ['-czf', tgz, '-C', src, path.basename(root)]);
    return tgz;
  };
  const run = (args = [], extra = {}) => spawnSync('/bin/bash', [script, ...args], {
    encoding: 'utf8',
    env: { HOME: base, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', UNVIBE_DIR: DIR, UNVIBE_APPS: APPS, UNVIBE_DATA: DATA, UNVIBE_NODE: process.execPath, UNVIBE_NO_LAUNCH: '1', UNVIBE_NO_REGISTER: '1', ...extra },
  });
  try {
    // First install.
    let r = run([], { UNVIBE_SOURCE: fake('unvibe', '1.0.0') });
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const bundle = path.join(APPS, 'Unvibe.app', 'Contents');
    const plist = fs.readFileSync(path.join(bundle, 'Info.plist'), 'utf8');
    assert.match(plist, /<string>unvibe<\/string>/, 'claims unvibe:// links');
    assert.match(plist, /<key>CFBundleShortVersionString<\/key><string>1\.0\.0<\/string>/);
    execFileSync('/usr/bin/plutil', ['-lint', path.join(bundle, 'Info.plist')]);
    assert.ok(fs.statSync(path.join(bundle, 'Resources', 'unvibe.icns')).size > 1000, 'has an icon');
    assert.ok(fs.existsSync(path.join(DIR, 'uninstall.sh')));
    assert.ok(!fs.existsSync(path.join(DIR, 'app', '.unvibe-build.json')), 'a local test source has no GitHub version to remember');
    assert.deepEqual(fs.readdirSync(DIR).filter((f) => f.startsWith('tmp')), [], 'scratch folder cleaned up');

    // The app's launcher, started the way Finder starts it (bare PATH): runs our Node with the data folder.
    fs.writeFileSync(path.join(DATA, 'keep.txt'), 'my project');
    execFileSync(path.join(bundle, 'MacOS', 'Unvibe'), { env: { HOME: base, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' } });
    const started = path.join(DATA, 'started.json');
    for (let i = 0; i < 50 && !fs.existsSync(started); i++) execFileSync('/bin/sleep', ['0.1']);
    const s = JSON.parse(fs.readFileSync(started, 'utf8'));
    assert.deepEqual(s.argv, ['--home', DATA, '--log']);
    assert.equal(fs.realpathSync(s.cwd), fs.realpathSync(DATA));

    // Something that isn't Unvibe is refused and the installed copy is untouched.
    r = run([], { UNVIBE_SOURCE: fake('not-unvibe', '6.6.6') });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /doesn't look like Unvibe/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(DIR, 'app', 'package.json'), 'utf8')).version, '1.0.0');

    // Running it again updates in place and keeps the data.
    r = run([], { UNVIBE_SOURCE: fake('unvibe', '2.0.0') });
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.equal(JSON.parse(fs.readFileSync(path.join(DIR, 'app', 'package.json'), 'utf8')).version, '2.0.0');
    assert.match(fs.readFileSync(path.join(bundle, 'Info.plist'), 'utf8'), /<string>2\.0\.0<\/string>/);
    assert.equal(fs.readFileSync(path.join(DATA, 'keep.txt'), 'utf8'), 'my project');

    // A data folder inside the app folder is refused (updates replace that folder).
    r = run([], { UNVIBE_SOURCE: fake('unvibe', '3.0.0'), UNVIBE_DATA: path.join(DIR, 'app', 'data') });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /can't be inside the app folder/);

    // Uninstall: app and bundle gone, projects kept unless --all.
    r = run(['--uninstall']);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.ok(!fs.existsSync(DIR) && !fs.existsSync(path.join(APPS, 'Unvibe.app')));
    assert.match(r.stdout, /still in/);
    assert.equal(fs.readFileSync(path.join(DATA, 'keep.txt'), 'utf8'), 'my project');
    r = run(['--uninstall']);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /isn't installed/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
