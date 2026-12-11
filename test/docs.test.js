// Keeps the docs (site/docs) honest: every page is in the menu and vice versa, every link points somewhere real,
// install lines match the website and README word for word, and the Markdown renderer never lets HTML through.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, slug, plainText, words } from '../site/docs/md.js';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const docs = path.join(repo, 'site', 'docs');
const nav = JSON.parse(fs.readFileSync(path.join(docs, 'nav.json'), 'utf8'));
const pages = nav.sections.flatMap((s) => s.pages);
const files = fs.readdirSync(path.join(docs, 'content')).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
const md = (p) => fs.readFileSync(path.join(docs, 'content', p + '.md'), 'utf8');

test('every menu entry has a page, and every page is in the menu (once)', () => {
  const ids = pages.map((p) => p.p);
  assert.deepEqual([...new Set(ids)].sort(), ids.slice().sort(), 'a page is listed twice');
  assert.deepEqual(ids.slice().sort(), files.slice().sort());
  for (const p of pages) assert.ok(render(md(p.p)).title, `${p.p}.md needs a # title`);
});

test('links between pages, and to headings, point somewhere real', () => {
  const anchors = Object.fromEntries(files.map((p) => [p, new Set(render(md(p)).headings.map((h) => h.id))]));
  for (const p of files) {
    for (const [, target] of md(p).matchAll(/\]\(([^)\s]+)\)/g)) {
      const m = /^(?:\/docs)?\?p=([\w-]+)(?:#([\w-]+))?$/.exec(target);
      if (m) {
        assert.ok(anchors[m[1]], `${p}.md links to missing page "${m[1]}"`);
        if (m[2]) assert.ok(anchors[m[1]].has(m[2]), `${p}.md links to missing heading "${m[1]}#${m[2]}"`);
      } else if (target.startsWith('#')) {
        assert.ok(anchors[p].has(target.slice(1)), `${p}.md links to missing heading "${target}"`);
      } else {
        assert.match(target, /^(https?:\/\/|mailto:|\/)/, `${p}.md has a link the docs page would drop: ${target}`);
      }
    }
  }
});

test('install and uninstall lines are the same in the docs, on the website and in the README', () => {
  const site = fs.readFileSync(path.join(repo, 'site', 'index.html'), 'utf8');
  const readme = fs.readFileSync(path.join(repo, 'README.md'), 'utf8');
  const install = md('install'), uninstall = md('uninstall');
  const mac = 'curl -fsSL https://unvibeapp.vercel.app/install.sh | bash';
  const win = 'irm unvibeapp.vercel.app/install | iex';
  for (const [name, text] of [['site/index.html', site], ['README.md', readme], ['docs install.md', install]]) {
    assert.ok(text.includes(mac), `${name} is missing the Mac line`);
    assert.ok(text.includes(win), `${name} is missing the Windows line`);
  }
  assert.ok(uninstall.includes(mac + ' -s -- --uninstall'));
  assert.ok(site.includes(mac + ' -s -- --uninstall'));
  // And the installer really answers to what the docs promise.
  const sh = fs.readFileSync(path.join(repo, 'site', 'install.sh'), 'utf8');
  assert.match(sh, /'--uninstall'/);
  assert.match(fs.readFileSync(path.join(repo, 'site', 'install.sh'), 'utf8'), /--all/);
});

test('the docs mention the settings and buttons by the names the app really uses', () => {
  const app = ['app.js', 'live.js', 'index.html'].map((f) => fs.readFileSync(path.join(repo, 'web', f), 'utf8')).join('\n');
  const all = files.map(md).join('\n');
  const named = [...all.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]);
  // Labels the docs present as things to click or tick in the app. If one is renamed in the app, update the docs.
  const uiLabels = ['Update now', 'Not now', 'Update by hand instead', 'Tell me when a newer Unvibe is available', 'Keep my code on this computer',
    'Use them together', 'Use only the one I pick', 'Connect a free AI', 'Get lessons ready', 'Explain this part', 'Fill gaps', 'Recall', 'Checkpoint',
    'Learn only one part', 'Make my path', 'Find it on this computer', 'Browse…', 'Check again', 'Check usage', 'Run anyway', 'Download model', 'Stop Unvibe', 'Analyze for free', 'Analyze with', 'Pick from your GitHub', 'Blueprint', 'Map', 'List', 'Describe each part', 'Download SVG', 'Download PNG'];
  for (const l of uiLabels) {
    assert.ok(app.includes(l), `the app no longer says "${l}"; update the docs that mention it`);
  }
  assert.ok(named.includes('Update now') && named.includes('Keep my code on this computer'));
});

test('the Markdown renderer escapes HTML and drops unsafe links', () => {
  const { html } = render('# T\n\n<script>alert(1)</script> and <img src=x onerror=alert(1)>\n\n[bad](javascript:alert(1)) [ok](?p=install) [ext](https://example.com)');
  assert.ok(!/<script|<img/i.test(html), html);
  assert.match(html, /&lt;script&gt;/);
  assert.ok(!html.includes('javascript:'));
  assert.match(html, /<a href="\?p=install">ok<\/a>/);
  assert.match(html, /<a href="https:\/\/example.com" target="_blank" rel="noopener">ext<\/a>/);
  const code = render('```bash\necho "<b>" && rm -rf x\n```').html;
  assert.match(code, /<pre data-lang="bash"><code>echo &quot;&lt;b&gt;&quot; &amp;&amp; rm -rf x<\/code><\/pre>/);
});

test('the Markdown renderer handles the pieces the docs use', () => {
  const r = render([
    '# Title', '', 'Text with **bold**, *it* and `code`.', '', '## Same', '## Same', '',
    '1. One', '2. Two with code:', '   ```bash', '   ls', '   ```', '3. Three', '',
    '- a', '- b', '', '| A | B |', '|---|---|', '| `x` | **y** |', '',
    '> [!WARNING]', '> Careful.', '', '<!-- live:whats-new -->',
  ].join('\n'));
  assert.equal(r.title, 'Title');
  assert.deepEqual(r.headings.map((h) => h.id), ['same', 'same-2']);
  assert.match(r.html, /<strong>bold<\/strong>, <em>it<\/em> and <code>code<\/code>/);
  assert.match(r.html, /<ol><li>One<\/li><li><p>Two with code:<\/p>\n<pre data-lang="bash"><code>ls<\/code><\/pre><\/li><li>Three<\/li><\/ol>/);
  assert.match(r.html, /<ul><li>a<\/li><li>b<\/li><\/ul>/);
  assert.match(r.html, /<td><code>x<\/code><\/td><td><strong>y<\/strong><\/td>/);
  assert.match(r.html, /<aside class="callout warning"><p class="callout-title">Watch out<\/p><p>Careful.<\/p><\/aside>/);
  assert.match(r.html, /<div class="live" data-live="whats-new"><\/div>/);
  assert.equal(slug('What’s new?'), 'what-s-new');
  assert.equal(plainText('# A\n\n**b** [c](?p=d)\n```\nx\n```'), 'A b c');
});

test('an indented list still renders (and never hangs the page)', () => {
  assert.match(render('# T\n\n  - item\n  - two').html, /<ul><li>item<\/li><li>two<\/li><\/ul>/);
  assert.match(render('   1. one\n').html, /<ol><li>one<\/li><\/ol>/);
});

test('search splits words the same way for the query and the page text', () => {
  const text = plainText('Start with `UNVIBE_NO_UPDATE_CHECK=1`.').toLowerCase();
  for (const t of words('UNVIBE_NO_UPDATE_CHECK')) assert.ok(text.includes(t), t);
  assert.deepEqual(words('Learn  only-one part'), ['learn', 'only', 'one', 'part']);
});
