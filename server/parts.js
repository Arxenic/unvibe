// Finds the parts of an app (screens, API routes, database tables) and how they connect,
// by reading the code. No AI, no cost, works for many stacks:
//   screens   Next.js (app/pages), Astro, SvelteKit, Nuxt, React Router / Vue Router, Laravel views/Inertia, Flask templates, plain HTML
//   endpoints Next.js route handlers + pages/api, Vercel api/, Express/Hono/Fastify/Koa, Flask, FastAPI, Django, Laravel, SvelteKit, Astro, Supabase functions
//   tables    Prisma, SQL (CREATE TABLE anywhere), Drizzle, Mongoose, Django, SQLAlchemy, Laravel migrations, Supabase .from('x') usage
import fs from 'node:fs';
import path from 'node:path';

const CODE = /\.(m?[jt]sx?|cjs|vue|svelte|astro|py|php|sql|prisma|html?)$/i;
const MAX_FILE = 400_000;

function read(root, rel) {
  try { const p = path.join(root, rel); const st = fs.statSync(p); if (st.size > MAX_FILE) return ''; return fs.readFileSync(p, 'utf8'); } catch { return ''; }
}
const lineAt = (text, idx) => text.slice(0, idx).split('\n').length;
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';

// "app/(shop)/products/[id]/page.tsx" -> "/products/:id"
function fileRoute(rel, baseRe) {
  let r = rel.replace(baseRe, '').replace(/\.(m?[jt]sx?|astro|mdx?|vue|svelte)$/, '');
  r = r.split('/').filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith('@')).join('/');
  r = r.replace(/(^|\/)(page|route|\+page|\+server|\+page\.server|index)$/, '').replace(/\[\.\.\.(\w+)\]/g, '*').replace(/\[\[?(\w+)\]?\]/g, ':$1');
  return '/' + r.replace(/\/$/, '');
}
// Turn a route pattern into a regex that matches concrete URLs found in code (e.g. `/api/todos/${id}`).
function routeRegex(route) {
  const esc = route.replace(/[.+?^$()|\\]/g, '\\$&')
    .replace(/:\w+|\{[^}]+\}|<[^>]+>|\*/g, '[^/]+');
  return new RegExp('^' + esc.replace(/\/$/, '') + '/?$', 'i');
}
const normUrl = (u) => u.replace(/\$\{[^}]+\}/g, 'X').replace(/\{\{[^}]+\}\}/g, 'X').replace(/[?#].*$/, '').replace(/^https?:\/\/[^/]+/, '');

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export function detectParts(meta, inventory) {
  const root = meta.root;
  const files = inventory.files.map((f) => f.path).filter((p) => CODE.test(p) && !/(^|\/)(node_modules|vendor|dist|build|\.next|public\/build)\//.test(p));
  const has = new Set(inventory.files.map((f) => f.path));
  const texts = new Map();
  const T = (rel) => { if (!texts.has(rel)) texts.set(rel, read(root, rel)); return texts.get(rel); };

  const screens = [], endpoints = [], tables = [], inertia = [];
  const addScreen = (s) => { if (!screens.some((x) => x.route === s.route && x.file === s.file)) screens.push({ kind: 'screen', ...s }); };
  const addEndpoint = (e) => { if (!endpoints.some((x) => x.method === e.method && x.route === e.route)) endpoints.push({ kind: 'endpoint', ...e }); };
  const addTable = (t) => {
    const ex = tables.find((x) => x.name.toLowerCase() === t.name.toLowerCase());
    if (ex) { if (!ex.columns.length && t.columns.length) Object.assign(ex, t); return; }
    tables.push({ kind: 'table', ...t });
  };

  // ---------- file-based routing ----------
  for (const f of files) {
    let m;
    if ((m = f.match(/^(?:src\/)?app\/(.*\/)?page\.(m?[jt]sx?|mdx)$/))) addScreen({ route: fileRoute(f, /^(src\/)?app\//), file: f, line: 1, via: 'Next.js page' });
    else if ((m = f.match(/^(?:src\/)?pages\/(?!api\/)(?!_)(.+)\.(m?[jt]sx?)$/)) && !/\/_/.test(f)) addScreen({ route: fileRoute(f, /^(src\/)?pages\//), file: f, line: 1, via: 'Next.js page' });
    else if ((m = f.match(/^src\/pages\/(.+)\.(astro|mdx?)$/))) addScreen({ route: fileRoute(f, /^src\/pages\//), file: f, line: 1, via: 'Astro page' });
    else if ((m = f.match(/^src\/routes\/(.*\/)?\+page\.svelte$/))) addScreen({ route: fileRoute(f, /^src\/routes\//), file: f, line: 1, via: 'SvelteKit page' });
    else if ((m = f.match(/^(?:app\/)?pages\/(.+)\.vue$/))) addScreen({ route: fileRoute(f, /^(app\/)?pages\//), file: f, line: 1, via: 'Nuxt page' });
    else if ((m = f.match(/^resources\/js\/Pages\/(.+)\.(jsx|tsx|vue|svelte)$/)) && !/(^|\/)(components?|partials|hooks|utils|lib|types)\//i.test(m[1])) inertia.push({ name: m[1], file: f });

    // endpoints by file
    if (/^(?:src\/)?app\/(.*\/)?route\.(m?[jt]s)$/.test(f) || /^src\/routes\/(.*\/)?\+server\.(m?[jt]s)$/.test(f) || /^src\/pages\/.+\.(m?[jt]s)$/.test(f)) {
      const route = fileRoute(f, /^(src\/)?(app|routes|pages)\//);
      const text = T(f);
      const re = /export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|ALL)\b/g;
      let mm, any = false;
      while ((mm = re.exec(text))) { any = true; addEndpoint({ method: mm[1] === 'ALL' ? 'ANY' : mm[1], route, file: f, line: lineAt(text, mm.index), via: 'route handler' }); }
      if (!any && /\+server/.test(f)) addEndpoint({ method: 'GET', route, file: f, line: 1, via: 'route handler' });
    }
    if ((m = f.match(/^(?:src\/)?pages\/api\/(.+)\.(m?[jt]s)$/)) || (m = f.match(/^api\/(.+)\.(m?[jt]s|py)$/))) {
      const route = '/api' + fileRoute(f, /^(src\/)?(pages\/)?api\//);
      const text = T(f);
      const ms = [...new Set([...text.matchAll(/method\s*(?:===?|!==?)\s*['"](GET|POST|PUT|PATCH|DELETE)['"]/g), ...text.matchAll(/case\s+['"](GET|POST|PUT|PATCH|DELETE)['"]/g)].map((x) => x[1]))];
      const vercel = f.startsWith('api/') && !files.some((x) => /^(src\/)?(app|pages)\//.test(x) && /next/.test(T('package.json')));
      for (const method of ms.length ? ms : ['ANY']) addEndpoint({ method, route, file: f, line: 1, via: vercel ? 'Vercel function' : 'API file', ...(vercel ? { remote: 'Vercel' } : {}) });
    }
    if ((m = f.match(/^supabase\/functions\/([^/]+)\/index\.(m?[jt]s)$/))) addEndpoint({ method: 'POST', route: `/functions/v1/${m[1]}`, file: f, line: 1, via: 'Supabase function', remote: 'Supabase' });
  }

  if (inertia.length) {
    const rendered = new Map();
    for (const f of files) if (/\.php$/.test(f)) for (const m of T(f).matchAll(/Inertia::render\(\s*['"]([^'"]+)['"]|inertia\(\s*['"][^'"]*['"]\s*,\s*['"]([^'"]+)['"]/g)) rendered.set((m[1] || m[2]).replace(/\./g, '/'), { file: f, line: lineAt(T(f), m.index) });
    for (const pg of inertia) if (!rendered.size || [...rendered.keys()].some((k) => k.toLowerCase() === pg.name.toLowerCase())) addScreen({ route: null, name: pg.name.split('/').pop(), file: pg.file, line: 1, via: 'Inertia page' });
  }

  // ---------- code-based routing / schemas ----------
  const routerPrefixes = {}; // file -> prefix for Express routers mounted with app.use('/x', router)
  for (const f of files) {
    if (!/\.(m?[jt]s|cjs)$/.test(f)) continue;
    const text = T(f);
    // app.use('/api/todos', todosRouter)  +  import todosRouter from './routes/todos'
    for (const m of text.matchAll(/\.use\(\s*['"`]([^'"`]+)['"`]\s*,\s*(?:require\(\s*['"]([^'"]+)['"]\s*\)|(\w+))/g)) {
      let target = m[2];
      if (!target && m[3]) { const im = text.match(new RegExp(`(?:import\\s+${m[3]}\\s+from|const\\s+${m[3]}\\s*=\\s*require\\()\\s*['"]([^'"]+)['"]`)); target = im?.[1]; }
      if (!target || !target.startsWith('.')) continue;
      const resolved = resolveImport(f, target, has);
      if (resolved) routerPrefixes[resolved] = m[1].replace(/\/$/, '');
    }
  }
  for (const f of files) {
    const text = T(f); if (!text) continue;
    const ext = path.extname(f).toLowerCase();
    if (/\.(m?[jt]sx?|cjs)$/.test(f)) {
      // Express-style servers
      if (/\b(express|fastify|hono|koa|Router\(|createServer)\b/.test(text)) {
        for (const m of text.matchAll(/\b(\w+)\.(get|post|put|patch|delete|all)\(\s*['"`](\/[^'"`]*)['"`]/g)) {
          if (/^(axios|http|https|api|client|request|fetch|supabase|map|cache|params|headers|searchParams|res|req|db|knex|redis)$/i.test(m[1])) continue;
          const route = ((routerPrefixes[f] || '') + (m[3] === '/' && routerPrefixes[f] ? '' : m[3])) || '/';
          addEndpoint({ method: m[2] === 'all' ? 'ANY' : m[2].toUpperCase(), route, file: f, line: lineAt(text, m.index), via: 'server route' });
        }
      }
      // React Router / Vue Router route tables
      for (const m of text.matchAll(/<Route\b[^>]*?\bpath=["'{`]+([^"'`}]+)["'`}]+[^>]*?(?:element=\{\s*<\s*(\w+)|component=\{\s*(\w+))/g)) {
        addScreen({ route: m[1].startsWith('/') ? m[1] : '/' + m[1], name: m[2] || m[3], file: resolveComponent(f, text, m[2] || m[3], has) || f, line: resolveComponent(f, text, m[2] || m[3], has) ? 1 : lineAt(text, m.index), via: 'React Router' });
      }
      for (const m of text.matchAll(/\bpath:\s*['"`]([^'"`]*)['"`]\s*,[^}]{0,200}?\b(?:element:\s*<\s*(\w+)|component:\s*(?:\(\)\s*=>\s*import\(\s*['"]([^'"]+)['"]\)|(\w+))|Component:\s*(\w+))/g)) {
        const comp = m[2] || m[5] || m[6];
        const file = m[4] ? resolveImport(f, m[4], has) : resolveComponent(f, text, comp, has);
        addScreen({ route: m[1].startsWith('/') ? m[1] : '/' + m[1], name: comp, file: file || f, line: file ? 1 : lineAt(text, m.index), via: 'router' });
      }
      // Drizzle
      for (const m of text.matchAll(/\b(?:pgTable|sqliteTable|mysqlTable)\(\s*['"](\w+)['"]\s*,\s*\{([\s\S]*?)\n\s*\}/g)) {
        addTable({ name: m[1], file: f, line: lineAt(text, m.index), columns: [...m[2].matchAll(/^\s*(\w+)\s*:/gm)].map((x) => x[1]), via: 'Drizzle' });
      }
      // Mongoose
      for (const m of text.matchAll(/\bmodel\(\s*['"](\w+)['"]\s*,\s*(\w+)/g)) {
        const sm = text.match(new RegExp(`${m[2]}\\s*=\\s*new\\s+(?:mongoose\\.)?Schema\\(\\s*\\{([\\s\\S]*?)\\n\\s*\\}`));
        addTable({ name: m[1], file: f, line: lineAt(text, m.index), columns: sm ? [...sm[1].matchAll(/^\s{2,4}(\w+)\s*:/gm)].map((x) => x[1]) : [], via: 'Mongoose' });
      }
      // Sequelize
      for (const m of text.matchAll(/\.define\(\s*['"](\w+)['"]\s*,\s*\{([\s\S]*?)\n\s*\}/g)) addTable({ name: m[1], file: f, line: lineAt(text, m.index), columns: [...m[2].matchAll(/^\s*(\w+)\s*:/gm)].map((x) => x[1]), via: 'Sequelize' });
    }
    if (ext === '.prisma') {
      for (const m of text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
        addTable({ name: m[1], file: f, line: lineAt(text, m.index), columns: m[2].split('\n').map((l) => l.trim()).filter((l) => /^\w+\s+\w/.test(l) && !l.startsWith('@@')).map((l) => l.split(/\s+/)[0]), via: 'Prisma' });
      }
    }
    if (ext === '.py') {
      for (const m of text.matchAll(/@(\w+)\.(route|get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]([^)]*)\)/g)) {
        const line = lineAt(text, m.index);
        let methods = m[2] === 'route' ? (m[4].match(/methods\s*=\s*\[([^\]]+)\]/)?.[1].match(/[A-Z]+/g) || ['GET']) : [m[2].toUpperCase()];
        const prefix = text.match(new RegExp(`${m[1]}\\s*=\\s*(?:APIRouter|Blueprint)\\([^)]*(?:prefix|url_prefix)\\s*=\\s*['"]([^'"]+)['"]`))?.[1] || '';
        const route = (prefix + m[3]).replace(/<(?:\w+:)?(\w+)>/g, ':$1').replace(/\{(\w+)\}/g, ':$1');
        const body = text.slice(m.index, m.index + 1500).split(/\n(?=@|def |class )/).slice(0, 3).join('\n');
        if (/render_template|TemplateResponse|HTMLResponse/.test(body) && methods.includes('GET')) { addScreen({ route, file: f, line, via: 'Flask page' }); methods = methods.filter((x) => x !== 'GET'); }
        for (const method of methods) addEndpoint({ method, route, file: f, line, via: 'Python route' });
      }
      if (/urls\.py$/.test(f)) for (const m of text.matchAll(/\b(?:re_)?path\(\s*r?['"]([^'"]*)['"]/g)) if (!m[1].startsWith('admin')) addEndpoint({ method: 'ANY', route: '/' + m[1].replace(/<(?:\w+:)?(\w+)>/g, ':$1'), file: f, line: lineAt(text, m.index), via: 'Django URL' });
      for (const m of text.matchAll(/^class\s+(\w+)\((?:models\.Model|\w*Model)\):([\s\S]*?)(?=^\S|$(?![\s\S]))/gm)) {
        if (!/models\.Model/.test(m[0]) && !/Column\(|mapped_column\(/.test(m[2])) continue;
        const tn = m[2].match(/__tablename__\s*=\s*['"](\w+)['"]/)?.[1] || m[1];
        addTable({ name: tn, file: f, line: lineAt(text, m.index), columns: [...m[2].matchAll(/^\s+(\w+)\s*(?::\s*Mapped\[[^\]]+\])?\s*=\s*(?:models\.\w+|(?:db\.)?Column|mapped_column)\(/gm)].map((x) => x[1]), via: /models\.Model/.test(m[0]) ? 'Django model' : 'SQLAlchemy' });
      }
    }
    if (ext === '.php') {
      if (/^routes\/(api|web)\.php$/.test(f)) {
        const api = f.includes('api');
        for (const m of text.matchAll(/Route::(get|post|put|patch|delete|any|resource|apiResource|inertia|view)\(\s*['"]([^'"]+)['"]/g)) {
          const route = (api ? '/api' : '') + ('/' + m[2]).replace(/\/+/g, '/').replace(/\{(\w+)\??\}/g, ':$1');
          const line = lineAt(text, m.index);
          if (!api && /^(get|inertia|view)$/.test(m[1])) addScreen({ route, file: f, line, via: 'Laravel route' });
          else if (/resource/i.test(m[1])) { for (const [mt, sfx] of [['GET', ''], ['POST', ''], ['GET', '/:id'], ['PUT', '/:id'], ['DELETE', '/:id']]) addEndpoint({ method: mt, route: route + sfx, file: f, line, via: 'Laravel resource' }); }
          else addEndpoint({ method: m[1] === 'any' ? 'ANY' : m[1].toUpperCase(), route, file: f, line, via: 'Laravel route' });
        }
      }
      for (const m of text.matchAll(/Schema::create\(\s*['"](\w+)['"]([\s\S]*?)\}\);/g)) {
        addTable({ name: m[1], file: f, line: lineAt(text, m.index), columns: [...m[2].matchAll(/\$table->(\w+)\(\s*(?:['"](\w+)['"])?/g)].map((x) => x[2] || ({ id: 'id', timestamps: 'created_at, updated_at', rememberToken: 'remember_token' })[x[1]]).filter(Boolean), via: 'Laravel migration' });
      }
    }
    // SQL anywhere (migrations, schema.sql, strings in Python/JS)
    if (/\.(sql|py|m?[jt]s|cjs|php)$/.test(f) && /create\s+table/i.test(text)) {
      for (const m of text.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:[`"\[]?\w+[`"\]]?\.)?[`"\[]?(\w+)[`"\]]?\s*\(/gi)) {
        const cols = splitColumns(text, m.index + m[0].length);
        addTable({ name: m[1], file: f, line: lineAt(text, m.index), columns: cols, via: 'SQL' });
      }
    }
  }
  // Supabase / PostgREST: tables used even when the schema lives in the Supabase dashboard
  const supaUsed = new Map();
  for (const f of files) {
    const text = T(f);
    if (!/supabase|createClient|postgrest/i.test(text)) continue;
    for (const m of text.matchAll(/\.from\(\s*['"`](\w+)['"`]\s*\)/g)) if (!supaUsed.has(m[1])) supaUsed.set(m[1], { file: f, line: lineAt(text, m.index) });
  }
  for (const [name, at] of supaUsed) addTable({ name, file: at.file, line: at.line, columns: [], via: 'Supabase (used in code)' });

  // Single-page apps without a router: the app itself is one screen
  if (!screens.length) {
    const entry = ['src/App.tsx', 'src/App.jsx', 'src/App.vue', 'src/App.svelte', 'src/app.tsx', 'src/app.jsx', 'app/page.tsx', 'index.html', 'public/index.html', 'src/index.html', 'templates/index.html']
      .find((p) => has.has(p)) || files.find((p) => /(^|\/)index\.html?$/.test(p));
    if (entry) addScreen({ route: '/', name: 'Home', file: entry, line: 1, via: 'single-page app' });
    for (const f of files) if (/\.html?$/.test(f) && f !== entry && !has.has(path.posix.join(path.posix.dirname(f), 'package.json').replace(/^\.\//, '')) && !/(^|\/)(public|dist|build|static|docs|coverage|test|tests)\//.test(f) && !/^templates\//.test(f)) addScreen({ route: '/' + f.replace(/(^|\/)index\.html?$/, '').replace(/\.html?$/, ''), file: f, line: 1, via: 'HTML page' });
  }

  // ---------- ids + names ----------
  for (const s of screens) { s.name ||= nameFromRoute(s.route, s.file); s.id = 's:' + (s.route || s.file); }
  for (const e of endpoints) { e.name = `${e.method} ${e.route}`; e.id = `e:${e.method} ${e.route}`; }
  for (const t of tables) { t.id = 't:' + t.name.toLowerCase(); }

  // ---------- connections ----------
  const links = [];
  const link = (a, b, why) => { if (a !== b && !links.some((l) => l.from === a && l.to === b)) links.push({ from: a, to: b, why }); };
  const epMatchers = endpoints.map((e) => ({ e, re: routeRegex(e.route) }));
  const tableByLower = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
  const tableNames = tables.map((t) => t.name);
  const modelTable = new Map(); // Laravel/Eloquent model class -> table
  for (const f of files) if (/^app\/Models\/.+\.php$/.test(f)) {
    const cls = path.basename(f, '.php'), explicit = T(f).match(/\$table\s*=\s*['"](\w+)['"]/)?.[1];
    const snake = cls.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
    const t = [explicit, snake + 's', snake, snake.replace(/y$/, 'ies')].find((x) => x && tableByLower.has(x));
    if (t) modelTable.set(cls, tableByLower.get(t).id);
  }
  const findTables = (text, strict) => {
    const out = new Set();
    for (const m of text.matchAll(/\b([A-Z]\w+)::(?:where\w*|find\w*|create|query|all|first\w*|updateOrCreate|with|select|count|latest|paginate|destroy|insert)\b/g)) if (modelTable.has(m[1])) out.add(modelTable.get(m[1]));
    for (const t of tableNames) {
      const n = t.replace(/[^\w]/g, '');
      const lc = n[0].toLowerCase() + n.slice(1);
      if (strict) {
        if (new RegExp(`\\.from\\(\\s*['"\`]${n}['"\`]\\s*\\)|\\bprisma\\.${lc}\\.|\\bdb\\.(?:select\\(\\)\\.from|insert|update|delete)\\(\\s*${n}s?\\b`).test(text)) out.add(tableByLower.get(t.toLowerCase()).id);
        continue;
      }
      const re = new RegExp(`\\.from\\(\\s*['"\`]${n}['"\`]|prisma\\.${lc}\\b|\\b(?:from|into|update|join|table)\\s+[\`"\\[]?${n}\\b|\\b${n}\\.(?:find\\w*|create|update\\w*|delete\\w*|objects|query|where|all|get|insert\\w*|select|count|aggregate)\\b|Schema::table\\(\\s*['"]${n}['"]|db\\.${lc}\\b|\\b${n}(?:\\.query)?\\.filter|db\\.session\\.\\w+\\(${n}`, 'i');
      if (re.test(text)) out.add(tableByLower.get(t.toLowerCase()).id);
    }
    return out;
  };
  const urlsIn = (text) => {
    const out = new Set();
    for (const m of text.matchAll(/(?:fetch|axios(?:\.\w+)?|\$http\.\w+|api\.\w+|ky(?:\.\w+)?|useSWR|useFetch|\$fetch|request|get|post|put|patch|delete)\(\s*[`'"]([^`'"]+)[`'"]/g)) out.add(normUrl(m[1]));
    for (const m of text.matchAll(/[`'"](\/api\/[^`'"\s]*)[`'"]/g)) out.add(normUrl(m[1]));
    for (const m of text.matchAll(/action=["']([^"']+)["']/g)) out.add(normUrl(m[1]));
    for (const m of text.matchAll(/url_for\(\s*['"](\w+)['"]/g)) out.add('#fn:' + m[1]);
    for (const m of text.matchAll(/route\(\s*['"]([\w.]+)['"]/g)) out.add('#name:' + m[1]);
    return out;
  };
  const scope = (f) => {
    const out = [f, ...importsOf(f, T(f), has).slice(0, 25)];
    if (/\.py$/.test(f)) for (const m of T(f).matchAll(/render_template\(\s*['"]([^'"]+)['"]/g)) { const t = files.find((x) => x.endsWith('templates/' + m[1])); if (t && !out.includes(t)) out.push(t); }
    return out;
  };
  const JSISH = /\.(m?[jt]sx?|vue|svelte|astro)$/;
  for (const s of screens) {
    const fsx = scope(s.file);
    for (const file of fsx) {
      const text = /\.(py|php)$/.test(file) ? T(file).split('\n').filter((l) => !/^\s*@|Route::/.test(l)).join('\n') : T(file);
      for (const u of urlsIn(text)) for (const { e, re } of epMatchers) if (!e.remote && (re.test(u) || (u.startsWith('/') && re.test('/api' + u)))) link(s.id, e.id, file);
      if (JSISH.test(file)) for (const tid of findTables(text, true)) link(s.id, tid, file);
      for (const m of text.matchAll(/functions\.invoke\(\s*['"]([\w-]+)['"]/g)) { const e = endpoints.find((x) => x.route === `/functions/v1/${m[1]}`); if (e) link(s.id, e.id, file); }
    }
  }
  const epFiles = new Map();
  for (const e of endpoints) { if (!epFiles.has(e.file)) epFiles.set(e.file, []); epFiles.get(e.file).push(e); }
  for (const [file, eps] of epFiles) {
    const text = T(file);
    const lines = text.split('\n');
    const sorted = [...eps].sort((a, b) => a.line - b.line);
    if (/\.php$/.test(file)) {
      for (const e of eps) {
        const ln = lines[e.line - 1] || '';
        const cm = ln.match(/(\w+Controller)::class\s*,\s*['"](\w+)['"]/) || ln.match(/['"](\w+Controller)@(\w+)['"]/);
        if (!cm) continue;
        const cf = files.find((x) => x.endsWith('/' + cm[1] + '.php')); if (!cf) continue;
        const ct = T(cf), at = ct.search(new RegExp(`function\\s+${cm[2]}\\s*\\(`)); if (at < 0) continue;
        const nextFn = ct.slice(at + 10).search(/\n\s*(public|protected|private)\s+function\s/);
        e.handler = { file: cf, line: lineAt(ct, at) };
        const body = ct.slice(at, nextFn < 0 ? undefined : at + 10 + nextFn);
        e.fields = bodyFields(body);
        for (const tid of findTables(body)) link(e.id, tid, cf);
      }
      continue;
    }
    const fileLevel = new Set([...findTables(text), ...importsOf(file, text, has).slice(0, 15).flatMap((i) => [...findTables(T(i))])]);
    const starts = [...new Set(sorted.map((e) => e.line))];
    sorted.forEach((e) => {
      const next = starts.find((l) => l > e.line) || lines.length + 1;
      const chunk = lines.slice(e.line - 1, next - 1).join('\n');
      e.fields = bodyFields(chunk);
      const own = findTables(chunk);
      for (const tid of (own.size ? own : (starts.length === 1 ? fileLevel : new Set()))) link(e.id, tid, file);
    });
  }
  return { screens, endpoints, tables, links, counts: { screens: screens.length, endpoints: endpoints.length, tables: tables.length } };
}

// Field names the handler reads from the request body, to pre-fill "Try it".
function bodyFields(code) {
  const out = new Set();
  for (const m of code.matchAll(/const\s*\{([^}]+)\}\s*=\s*(?:await\s+)?(?:req\.body|request\.body|ctx\.request\.body|c\.req\.json\(\)|(?:req|request)\.json\(\)|body|data|payload)/g)) for (const f of m[1].split(',')) { const n = f.split(/[:=]/)[0].trim(); if (/^\w+$/.test(n)) out.add(n); }
  for (const m of code.matchAll(/(?:req|request)\.body\.(\w+)|\bbody\.(\w+)|\bdata\.(\w+)\b(?!\s*\()/g)) out.add(m[1] || m[2] || m[3]);
  for (const m of code.matchAll(/(?:data|payload|body|json)\s*\[\s*['"](\w+)['"]\s*\]|(?:data|payload|body|json|request\.form|request\.json)\.get\(\s*['"](\w+)['"]/g)) out.add(m[1] || m[2]);
  for (const m of code.matchAll(/\$request->(?:input|get|post|string|integer|boolean)\(\s*['"](\w+)['"]/g)) out.add(m[1]);
  for (const m of code.matchAll(/validate\(\s*\[([\s\S]*?)\]\s*\)/g)) for (const k of m[1].matchAll(/['"](\w+)['"]\s*=>/g)) out.add(k[1]);
  return [...out].filter((n) => !/^(length|map|filter|then|json|id|user|headers|query|params|status|ok|error|message)$/.test(n)).slice(0, 12);
}

function nameFromRoute(route, file) {
  if (route === '/' || route === '') return 'Home';
  if (!route) return path.basename(file).replace(/\.\w+$/, '');
  const segs = route.split('/').filter(Boolean);
  const last = segs[segs.length - 1];
  const words = (last.startsWith(':') ? `${segs[segs.length - 2] || ''} detail` : last).replace(/[-_]/g, ' ').trim();
  return words[0].toUpperCase() + words.slice(1);
}
function splitColumns(text, start) {
  let depth = 1, i = start, cur = '', out = [];
  for (; i < text.length && depth > 0 && i < start + 6000; i++) {
    const c = text[i];
    if (c === '(') depth++;
    if (c === ')') { depth--; if (!depth) break; }
    if (c === ',' && depth === 1) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim().replace(/^[`"\[]|[`"\]]$/g, '')).map((s) => s.split(/[\s`"\]]+/)[0])
    .filter((w) => w && /^\w+$/.test(w) && !/^(primary|foreign|unique|constraint|check|key|index)$/i.test(w));
}
function resolveImport(from, spec, has) {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  for (const c of [base, ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte'].map((e) => base + e), ...['index.ts', 'index.tsx', 'index.js', 'index.jsx'].map((e) => base + '/' + e)]) if (has.has(c)) return c;
  return null;
}
function resolveAlias(spec, has) {
  const m = spec.match(/^(?:@|~|@src|src)\/(.*)$/); if (!m) return null;
  for (const root of ['src/', '', 'app/', 'resources/js/']) { const r = resolveImport(root + '_', './' + m[1], has); if (r) return r; }
  return null;
}
function resolveComponent(from, text, comp, has) {
  if (!comp) return null;
  const m = text.match(new RegExp(`import\\s+(?:${comp}|\\{[^}]*\\b${comp}\\b[^}]*\\})\\s+from\\s+['"]([^'"]+)['"]`)) || text.match(new RegExp(`${comp}\\s*=\\s*(?:React\\.)?lazy\\(\\s*\\(\\)\\s*=>\\s*import\\(\\s*['"]([^'"]+)['"]`));
  if (!m) return null;
  return m[1].startsWith('.') ? resolveImport(from, m[1], has) : resolveAlias(m[1], has);
}
function importsOf(file, text, has) {
  const out = [];
  for (const m of text.matchAll(/(?:import\s[^'"]*?from\s*|import\s*\(\s*|require\(\s*|from\s+)['"]([^'"]+)['"]/g)) {
    const r = m[1].startsWith('.') ? resolveImport(file, m[1], has) : resolveAlias(m[1], has);
    if (r && !out.includes(r)) out.push(r);
  }
  return out;
}

// Progress: a part is built when the lesson(s) covering its code are done.
export function withStatus(parts, analysis, progress) {
  const lessons = analysis?.lessons || [];
  const statusOf = (file, line, wholeFile) => {
    const ls = lessons.filter((l) => l.path === file);
    if (!ls.length) return { status: 'none', lessons: [] };
    const cover = wholeFile ? ls : ls.filter((l) => l.startLine <= line && l.endLine >= line);
    const use = cover.length ? cover : ls;
    const done = use.filter((l) => progress[l.id]?.done).length;
    return { status: done === use.length ? 'built' : done || ls.some((l) => progress[l.id]?.done) ? 'started' : 'todo', lessons: use.map((l) => l.id) };
  };
  const mark = (p, whole) => ({ ...p, ...statusOf(p.file, p.line, whole) });
  const out = { ...parts, screens: parts.screens.map((s) => mark(s, true)), endpoints: parts.endpoints.map((e) => mark(e, false)), tables: parts.tables.map((t) => mark(t, false)) };
  const all = [...out.screens, ...out.endpoints, ...out.tables].filter((p) => p.status !== 'none');
  out.progress = { built: all.filter((p) => p.status === 'built').length, total: all.length };
  return out;
}
