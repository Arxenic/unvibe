// "What would happen on a Mac / on Windows?" answered from any computer: the helpers take the platform as an argument.
import test from 'node:test';
import assert from 'node:assert/strict';
import { npmCliCandidates, npmCli, macExtraDirs, looksBare, mergePath, isMacShim } from '../server/platform.js';

test('npm is found where each platform keeps it', () => {
  // macOS/Linux Node (nodejs.org tarball, Homebrew, fnm): bin/node + lib/node_modules/npm
  const mac = '/Users/a/Library/Application Support/Unvibe/node/bin/node';
  assert.equal(npmCliCandidates(mac, 'darwin')[0], '/Users/a/Library/Application Support/Unvibe/node/lib/node_modules/npm/bin/npm-cli.js');
  assert.equal(npmCli(mac, 'darwin', (f) => f.endsWith('/lib/node_modules/npm/bin/npm-cli.js')), npmCliCandidates(mac, 'darwin')[0]);
  // Windows zip: node.exe + node_modules\npm next to it
  const win = 'C:\\Users\\a\\AppData\\Local\\Unvibe\\node\\node.exe';
  assert.equal(npmCliCandidates(win, 'win32')[0], 'C:\\Users\\a\\AppData\\Local\\Unvibe\\node\\node_modules\\npm\\bin\\npm-cli.js');
  assert.equal(npmCli(win, 'win32', () => false), null);   // nothing there: caller falls back to `npm` on PATH
});

test('a Finder-launched PATH gets the usual Mac tool folders, in front of Apple\'s stand-ins', () => {
  const bare = '/usr/bin:/bin:/usr/sbin:/sbin';
  assert.equal(looksBare(bare), true);
  assert.equal(looksBare('/opt/homebrew/bin:/usr/bin'), false);
  const extras = macExtraDirs('/Users/a/.unvibe-node/bin/node', '/Users/a');
  const exists = (d) => ['/Users/a/.unvibe-node/bin', '/opt/homebrew/bin', '/Users/a/.local/bin'].includes(d);
  const out = mergePath({ current: bare, extras, exists }).split(':');
  assert.deepEqual(out.slice(0, 3), ['/Users/a/.unvibe-node/bin', '/opt/homebrew/bin', '/Users/a/.local/bin']);
  assert.ok(out.indexOf('/opt/homebrew/bin') < out.indexOf('/usr/bin'), 'Homebrew git must win over /usr/bin/git');
  assert.ok(!out.includes('/usr/local/bin'), 'folders that do not exist are not added');
});

test('a Terminal PATH is left in its own order; the login shell fills gaps without duplicates', () => {
  const current = '/Users/a/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin';
  const same = mergePath({ current, extras: ['/opt/homebrew/bin', '/usr/local/bin'], exists: () => true });
  assert.equal(same, current);
  const merged = mergePath({ current: '/usr/bin:/bin', shellPath: '/Users/a/.fnm/bin:/usr/bin', extras: [], exists: () => true });
  assert.equal(merged, '/Users/a/.fnm/bin:/usr/bin:/bin');
});

test('Apple\'s git/python stand-ins count as missing only on a Mac without the developer tools', () => {
  assert.equal(isMacShim('/usr/bin/git', { platform: 'darwin', toolsInstalled: false }), true);
  assert.equal(isMacShim('/usr/bin/python3', { platform: 'darwin', toolsInstalled: () => false }), true);
  assert.equal(isMacShim('/usr/bin/git', { platform: 'darwin', toolsInstalled: true }), false);
  assert.equal(isMacShim('/opt/homebrew/bin/git', { platform: 'darwin', toolsInstalled: false }), false);
  assert.equal(isMacShim('/usr/bin/ssh', { platform: 'darwin', toolsInstalled: false }), false);
  assert.equal(isMacShim('/usr/bin/git', { platform: 'linux', toolsInstalled: false }), false);
  assert.equal(isMacShim(null, { platform: 'darwin', toolsInstalled: false }), false);
});
