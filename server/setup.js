// How this project was set up: the real terminal commands a developer ran to create it
// (scaffold, install packages, generate files, database, run), worked out from the repo itself.
// Also: facts about every package in its manifests (front end / back end / tooling, where it's used,
// which command added it) so manifest lessons are explained line by line while the learner types.
import fs from 'node:fs';
import { plainPackage } from './glossary.js';
import path from 'node:path';
import { HOME, readJSON, writeJSON } from './config.js';

const read = (root, rel) => { try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return ''; } };
const json = (root, rel) => { try { return JSON.parse(read(root, rel)); } catch { return null; } };
const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
const studly = (s) => s.replace(/(^|_)(\w)/g, (_, a, b) => b.toUpperCase());

// Packages that come with each starter template (so they aren't "installed" again by hand)
const TEMPLATE = {
  next: ['next', 'react', 'react-dom', 'typescript', '@types/node', '@types/react', '@types/react-dom', 'eslint', 'eslint-config-next', '@eslint/eslintrc', 'tailwindcss', '@tailwindcss/postcss', 'postcss'],
  vite: ['vite', 'react', 'react-dom', '@vitejs/plugin-react', '@vitejs/plugin-react-swc', 'vue', '@vitejs/plugin-vue', 'svelte', '@sveltejs/vite-plugin-svelte', '@types/react', '@types/react-dom', 'eslint', '@eslint/js', 'eslint-plugin-react-hooks', 'eslint-plugin-react-refresh', 'globals', 'typescript', 'typescript-eslint', 'vue-tsc'],
  astro: ['astro', '@astrojs/check', 'typescript'],
  nuxt: ['nuxt', 'vue', 'vue-router'],
  sveltekit: ['@sveltejs/kit', '@sveltejs/adapter-auto', '@sveltejs/vite-plugin-svelte', 'svelte', 'svelte-check', 'typescript', 'vite'],
  laravelNpm: ['axios', 'concurrently', 'laravel-vite-plugin', 'vite', 'tailwindcss', '@tailwindcss/vite', 'postcss', 'autoprefixer'],
  laravel: ['php', 'laravel/framework', 'laravel/tinker', 'fakerphp/faker', 'laravel/pail', 'laravel/pint', 'laravel/sail', 'mockery/mockery', 'nunomaduro/collision', 'phpunit/phpunit'],
};
// Components that come from the shadcn/ui registry (anything else in components/ui was written by hand)
const SHADCN = new Set(['accordion', 'alert', 'alert-dialog', 'aspect-ratio', 'avatar', 'badge', 'breadcrumb', 'button', 'calendar', 'card', 'carousel', 'chart', 'checkbox', 'collapsible', 'combobox', 'command', 'context-menu', 'data-table', 'date-picker', 'dialog', 'drawer', 'dropdown-menu', 'form', 'hover-card', 'input', 'input-otp', 'label', 'menubar', 'navigation-menu', 'pagination', 'popover', 'progress', 'radio-group', 'resizable', 'scroll-area', 'select', 'separator', 'sheet', 'sidebar', 'skeleton', 'slider', 'sonner', 'switch', 'table', 'tabs', 'textarea', 'toast', 'toggle', 'toggle-group', 'tooltip']);
const SHADCN_RADIX = { 'alert-dialog': ['alert-dialog'], 'aspect-ratio': ['aspect-ratio'], sheet: ['dialog'], command: ['dialog'], sidebar: ['slot', 'separator', 'dialog', 'tooltip'], 'dropdown-menu': ['dropdown-menu'], 'context-menu': ['context-menu'], 'navigation-menu': ['navigation-menu'], 'hover-card': ['hover-card'], 'radio-group': ['radio-group'], 'scroll-area': ['scroll-area'], 'toggle-group': ['toggle-group'], form: ['label', 'slot'], label: ['label'], button: ['slot'], badge: ['slot'], breadcrumb: ['slot'] };
const TOOLING = /^(@types\/|eslint|@eslint|prettier|typescript$|vite$|@vitejs|vitest|jest|@testing-library|ts-node|tsx$|nodemon|concurrently|postcss|autoprefixer|tailwindcss|@tailwindcss|husky|lint-staged|rimraf|cross-env|dotenv-cli|webpack|babel|@babel|sass$|less$|vite-plugin|laravel-vite-plugin|prisma$|drizzle-kit|supabase$|vue-tsc|svelte-check|@astrojs\/check|globals$|typescript-eslint|playwright|@playwright|cypress)/;
const FRONT_HINT = /^(react|react-dom|vue|svelte|@radix-ui|@headlessui|lucide|@heroicons|react-icons|framer-motion|motion|gsap|three|@react-three|recharts|chart\.js|@tanstack\/react|react-router|@inertiajs\/react|@inertiajs\/vue|next-themes|sonner|vaul|cmdk|clsx|class-variance-authority|tailwind-merge|tailwindcss-animate|@fontsource|swiper|lenis|react-|@dnd-kit|zustand|jotai|pinia|@mui|@chakra|antd|bootstrap|shadcn)/;
const BACK_HINT = /^(express|fastify|hono|koa|@nestjs|cors|helmet|morgan|body-parser|cookie-parser|multer|bcrypt|bcryptjs|jsonwebtoken|passport|pg$|postgres$|mysql2|mongodb|mongoose|sequelize|better-sqlite3|sqlite3|ioredis|redis|nodemailer|socket\.io$|ws$|dotenv$|@prisma\/client|drizzle-orm|knex|stripe$|resend$)/;

const isFrontFile = (p) => /(^|\/)(client|frontend|web|app\/(?!Http|Models|Console|Providers)|resources\/js|src\/(components|pages|app|views|lib|hooks|routes|layouts|ui|store)|components|pages|public)\b|\.(jsx|tsx|vue|svelte|astro)$/.test(p) && !/(^|\/)(server|backend|api)\//.test(p);

// ---------------- dependency facts ----------------
export function dependencyFacts(meta, inventory) {
  const root = meta.root;
  const files = inventory.files.map((f) => f.path);
  const code = files.filter((p) => /\.(m?[jt]sx?|cjs|vue|svelte|astro|php|py)$/.test(p));
  const texts = new Map(); const T = (p) => { if (!texts.has(p)) texts.set(p, read(root, p)); return texts.get(p); };
  const facts = {}; // key: `${manifest}:${name}` -> fact
  const hasShadcn = files.some((p) => /(^|\/)components\.json$/.test(p));
  const uiComps = files.filter((p) => /(^|\/)components\/ui\/[\w-]+\.(tsx|jsx|vue)$/.test(p)).map((p) => path.basename(p).replace(/\.\w+$/, '')).filter((n) => SHADCN.has(n));

  for (const mf of files.filter((p) => /(^|\/)package\.json$/.test(p) && !/node_modules/.test(p))) {
    const pkg = json(root, mf); if (!pkg) continue;
    const dir = path.posix.dirname(mf) === '.' ? '' : path.posix.dirname(mf) + '/';
    for (const [section, dev] of [['dependencies', false], ['devDependencies', true], ['peerDependencies', false]]) {
      for (const name of Object.keys(pkg[section] || {})) {
        const re = new RegExp(`(?:from\\s+|import\\s*\\(\\s*|require\\(\\s*|import\\s+)['"\`]${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?:/[^'"\`]*)?['"\`]`);
        const usedIn = code.filter((p) => p.startsWith(dir) && /\.(m?[jt]sx?|cjs|vue|svelte|astro)$/.test(p) && re.test(T(p))).slice(0, 6);
        let side;
        const configOnly = usedIn.length && usedIn.every((u) => /(^|\/)[\w.-]*\.config\.[cm]?[jt]s$|(^|\/)(vite|astro|tailwind|postcss|next|svelte|nuxt)\.config/.test(u));
        if (TOOLING.test(name) || (dev && !usedIn.length) || configOnly) side = 'tooling';
        else if (usedIn.length) side = usedIn.every(isFrontFile) ? 'front end' : usedIn.some(isFrontFile) ? 'front end and back end' : 'back end';
        else side = FRONT_HINT.test(name) ? 'front end' : BACK_HINT.test(name) ? 'back end' : 'unknown';
        const radix = name.match(/^@radix-ui\/react-([\w-]+)$/)?.[1];
        const viaComp = hasShadcn && radix && uiComps.find((u) => (SHADCN_RADIX[u] || [u]).includes(radix));
        const viaShadcn = !!viaComp;
        facts[`${mf}:${name}`] = { name, manager: 'npm', manifest: mf, section, dev, version: pkg[section][name], side, usedIn,
          addedBy: viaShadcn ? `npx shadcn@latest add ${viaComp}` : `npm install ${dev ? '-D ' : ''}${name}`,
          note: viaShadcn ? `Added automatically when the ${viaComp} component was added with shadcn (it wrote components/ui/${viaComp}.tsx).` : null };
      }
    }
  }
  for (const mf of files.filter((p) => /(^|\/)composer\.json$/.test(p))) {
    const c = json(root, mf); if (!c) continue;
    for (const [section, dev] of [['require', false], ['require-dev', true]]) {
      for (const name of Object.keys(c[section] || {})) {
        if (name === 'php' || name.startsWith('ext-')) { facts[`${mf}:${name}`] = { name, manager: 'composer', manifest: mf, section, dev, version: c[section][name], side: 'back end', usedIn: [], addedBy: null, note: name === 'php' ? 'The PHP version this project needs. Not a package: it tells Composer which PHP is required.' : 'A PHP extension that must be turned on.' }; continue; }
        const vendorGuess = studly(name.split('/')[0].replace(/-/g, '_')), pkgGuess = studly(name.split('/')[1].replace(/-/g, '_').replace(/_?laravel$/i, ''));
        const usedIn = code.filter((p) => p.endsWith('.php') && !p.startsWith('vendor/') && new RegExp(`\\buse\\s+\\\\?(${vendorGuess}|${pkgGuess})\\\\`, 'i').test(T(p))).slice(0, 6);
        const inTemplate = TEMPLATE.laravel.includes(name) && files.includes('artisan');
        facts[`${mf}:${name}`] = { name, manager: 'composer', manifest: mf, section, dev, version: c[section][name], side: dev ? 'tooling' : 'back end', usedIn,
          addedBy: inTemplate ? 'composer create-project laravel/laravel' : `composer require ${dev ? '--dev ' : ''}${name}`, note: null };
      }
    }
  }
  for (const mf of files.filter((p) => /(^|\/)requirements[\w-]*\.txt$/.test(p))) {
    for (const line of read(root, mf).split(/\r?\n/)) {
      const name = line.trim().split(/[=<>!~\[; ]/)[0]; if (!name || name.startsWith('#') || name.startsWith('-')) continue;
      const mod = name.toLowerCase().replace(/-/g, '_');
      const usedIn = code.filter((p) => p.endsWith('.py') && new RegExp(`^\\s*(from|import)\\s+${mod}\\b`, 'mi').test(T(p))).slice(0, 6);
      facts[`${mf}:${name}`] = { name, manager: 'pip', manifest: mf, section: 'requirements', dev: false, version: line.trim().slice(name.length) || null, side: 'back end', usedIn, addedBy: `pip install ${name}`, note: null };
    }
  }
  return facts;
}

// Registry descriptions (one line about what a package is), cached on disk.
const CACHE_FILE = path.join(HOME, 'cache', 'registry.json');
export async function describe(facts, limit = 150) {
  const cache = readJSON(CACHE_FILE, {});
  const todo = Object.values(facts).filter((f) => f.addedBy && cache[`${f.manager}:${f.name}`] === undefined).slice(0, limit);
  const one = async (f) => {
    const url = f.manager === 'npm' ? `https://registry.npmjs.org/${f.name}/latest` : f.manager === 'composer' ? `https://repo.packagist.org/p2/${f.name}.json` : `https://pypi.org/pypi/${f.name}/json`;
    try {
      const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 5000);
      const r = await fetch(url, { signal: ac.signal }); clearTimeout(t);
      if (!r.ok) { cache[`${f.manager}:${f.name}`] = null; return; }
      const j = await r.json();
      const d = f.manager === 'npm' ? j.description : f.manager === 'composer' ? j.packages?.[f.name]?.[0]?.description : j.info?.summary;
      cache[`${f.manager}:${f.name}`] = d ? String(d).slice(0, 220) : null;
    } catch {}
  };
  for (let i = 0; i < todo.length; i += 12) await Promise.all(todo.slice(i, i + 12).map(one));
  try { fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true }); writeJSON(CACHE_FILE, cache); } catch {}
  // plain-language text first (written for beginners), then the registry's own description
  for (const f of Object.values(facts)) f.description = plainPackage(f.name) || familyDescription(f.name) || cache[`${f.manager}:${f.name}`] || null;
  return facts;
}

// Plain-language fallback for package families whose registry entry has no description
function familyDescription(n) {
  let m;
  if ((m = n.match(/^@radix-ui\/react-([\w-]+)$/))) return `Radix UI's ${m[1].replace(/-/g, ' ')}: an accessible, unstyled building block for that part of a screen (keyboard and screen-reader support included). shadcn/ui components are built on top of it.`;
  if ((m = n.match(/^@types\/(.+)$/))) return `Type definitions for ${m[1].replace('__', '/')}, so TypeScript knows what its functions take and return. Only used while coding.`;
  if ((m = n.match(/^@fontsource(?:-variable)?\/(.+)$/))) return `The ${m[1].replace(/-/g, ' ')} font, bundled with the app instead of loaded from Google Fonts.`;
  if ((m = n.match(/^(?:@[\w-]+\/)?eslint-plugin-(.+)$/))) return `Extra lint rules for ${m[1]}: warnings about likely mistakes while you code.`;
  if ((m = n.match(/^(?:@[\w-]+\/)?vite-plugin-(.+)$/))) return `A plugin for Vite (the dev server and build tool) that adds ${m[1].replace(/-/g, ' ')} support.`;
  if ((m = n.match(/^@tailwindcss\/(.+)$/))) return `Tailwind CSS ${m[1]} integration.`;
  if ((m = n.match(/^@dnd-kit\/(.+)$/))) return `dnd kit ${m[1]}: drag-and-drop for React.`;
  if ((m = n.match(/^ext-(.+)$/))) return `The ${m[1]} PHP extension must be enabled.`;
  return null;
}

// Facts for the lines of one manifest file: { lineNumber: fact }
export function lineFacts(meta, inventory, relPath, lines, firstLine) {
  if (!/(^|\/)(package\.json|composer\.json|requirements[\w-]*\.txt)$/.test(relPath)) return null;
  const all = dependencyFacts(meta, inventory);
  const out = {};
  lines.forEach((l, i) => {
    const m = relPath.endsWith('.txt') ? [null, l.trim().split(/[=<>!~\[; ]/)[0]] : l.match(/^\s*"([^"]+)"\s*:\s*"[^"]*"\s*,?\s*$/);
    if (!m || !m[1]) return;
    const f = all[`${relPath}:${m[1]}`];
    if (f) out[firstLine + i] = f;
  });
  return Object.keys(out).length ? out : null;
}

// ---------------- commands ----------------
// Returns [{ title, commands: [{ cmd, title, what, why, writes }] }] grouped into lessons.
export function projectCommands(meta, inventory, attached = new Set(), opts = {}) {
  const root = meta.root;
  const files = inventory.files.map((f) => f.path);
  const manifestName = (json(root, 'composer.json')?.name || json(root, 'package.json')?.name || '').split('/').pop();
  const name = (manifestName || meta.name.split('__').pop() || 'my-app').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'my-app';
  const has = (p) => files.includes(p);
  const create = [], install = [], generate = [], database = [], run = [];
  const add = (list, cmd, title, what, why, writes = [], gen = false) => list.push({ cmd, title, what, why, writes, gen });
  const isLaravel = has('artisan') && has('composer.json');

  // ---- PHP / Laravel ----
  if (isLaravel) {
    const c = json(root, 'composer.json') || {};
    add(create, `composer create-project laravel/laravel ${name}`, 'Create the Laravel project', `Downloads Laravel’s starter project into a new folder called ${name}. It already works: a home page, the folders every Laravel app uses, and its setup files filled in. The main files are listed below.`, 'Nobody writes a Laravel project from an empty folder. Every Laravel app starts from this starter.', ['composer.json', 'artisan', 'app/', 'config/', 'routes/']);
    add(create, `cd ${name}`, 'Go into the project folder', 'Moves your terminal into the new project folder, so the next commands run inside it.', 'Commands like php artisan and composer require only work inside the project.');
    const extra = Object.keys(c.require || {}).filter((p) => p !== 'php' && !p.startsWith('ext-') && !TEMPLATE.laravel.includes(p));
    for (const group of chunk(extra, 3)) add(create, `composer require ${group.join(' ')}`, 'Add PHP packages', `Downloads ${group.join(', ')} into vendor/ and adds ${group.length > 1 ? 'them' : 'it'} to the "require" list in composer.json.`, 'The back end uses these. Composer writes composer.json for you; you never type package lines by hand.', ['composer.json', 'composer.lock', 'vendor/']);
    const extraDev = Object.keys(c['require-dev'] || {}).filter((p) => !TEMPLATE.laravel.includes(p));
    for (const group of chunk(extraDev, 3)) add(create, `composer require --dev ${group.join(' ')}`, 'Add PHP developer tools', `Adds ${group.join(', ')} to "require-dev": tools for developing and testing, not needed when the app is live.`, 'Kept separate so the live server doesn’t install them.', ['composer.json']);
    if (has('app/Http/Middleware/HandleInertiaRequests.php')) add(create, 'php artisan inertia:middleware', 'Connect Inertia', 'Creates app/Http/Middleware/HandleInertiaRequests.php, which lets Laravel send pages to your React front end.', 'Inertia is what puts React screens inside this Laravel app.', ['app/Http/Middleware/HandleInertiaRequests.php']);
  }
  // ---- Node (each package.json) ----
  const pkgs = files.filter((p) => /(^|\/)package\.json$/.test(p) && p.split('/').length <= 3).sort((x, y) => x.split('/').length - y.split('/').length || x.localeCompare(y));
  const multi = pkgs.length > 1 && !pkgs.includes('package.json');
  if (multi && !isLaravel) { add(create, `mkdir ${name}`, 'Make the project folder', 'Creates one folder that will hold every part of the app.', `This app has separate parts (${pkgs.map((p) => path.posix.dirname(p)).join(', ')}) that live side by side in one folder.`); add(create, `cd ${name}`, 'Go into it', 'Moves your terminal into the project folder.', 'The parts are created inside it.'); }
  for (const mf of pkgs) {
    const pkg = json(root, mf); if (!pkg) continue;
    const dir = path.posix.dirname(mf) === '.' ? '' : path.posix.dirname(mf);
    const seq = []; // this package's commands, in order
    const deps = { ...pkg.dependencies }, dev = { ...pkg.devDependencies };
    const all = { ...deps, ...dev };
    const target = dir || name;
    let template = [];
    const ts = !!all.typescript || files.some((p) => p.startsWith(dir) && /\.tsx?$/.test(p));
    const enter = () => add(seq, `cd ${target}`, 'Go into the new folder', 'Moves your terminal into the folder that was just created.', 'npm install and npm run only work inside the folder that has package.json.');
    if (isLaravel && !dir) template = TEMPLATE.laravelNpm;
    else if (all.next) { template = TEMPLATE.next; add(seq, `npx create-next-app@latest ${target}`, 'Create the Next.js app', `Downloads Next.js’s starter project into a new folder called ${target}: a working website with its setup files filled in. It asks a few questions first (TypeScript? Tailwind? App Router?); the defaults are fine.`, 'Next.js apps start from this starter, not from an empty folder.', [`${dir ? dir + '/' : ''}package.json`]); enter(); }
    else if (all.astro) { template = TEMPLATE.astro; add(seq, `npm create astro@latest ${target}`, 'Create the Astro site', `Downloads Astro’s starter project into a new folder called ${target}. It’s a small working website you can open right away, with its setup files already filled in. It asks a few questions first (which template, TypeScript or not); the defaults are fine.`, 'Astro sites start from this starter.', [`${dir ? dir + '/' : ''}package.json`]); enter(); }
    else if (all.nuxt) { template = TEMPLATE.nuxt; add(seq, `npx nuxi@latest init ${target}`, 'Create the Nuxt app', 'Creates a Nuxt starter project.', 'Nuxt apps start from this starter.'); enter(); }
    else if (all['@sveltejs/kit']) { template = TEMPLATE.sveltekit; add(seq, `npx sv create ${target}`, 'Create the SvelteKit app', 'Creates a SvelteKit starter project.', 'SvelteKit apps start from this starter.'); enter(); }
    else if (all.vite) {
      template = TEMPLATE.vite;
      const fw = all.vue ? 'vue' : all.svelte ? 'svelte' : all.react ? 'react' : 'vanilla';
      add(seq, `npm create vite@latest ${target} -- --template ${fw}${ts && fw !== 'vanilla' ? '-ts' : ''}`, `Create the ${fw === 'vanilla' ? '' : fw[0].toUpperCase() + fw.slice(1) + ' '}app with Vite`, `Downloads a small working ${fw !== 'vanilla' ? fw[0].toUpperCase() + fw.slice(1) + ' ' : ''}app set up with Vite into a new folder called ${target}, with its setup files already filled in.`, 'Vite gives you a dev server that reloads the page the moment you save a file.', [`${dir ? dir + '/' : ''}package.json`, `${dir ? dir + '/' : ''}index.html`]);
      enter();
    } else {
      add(seq, `mkdir ${target}`, 'Make the folder', `Creates an empty folder for ${dir ? 'this part of the app' : 'the project'}.`, 'A plain Node.js project starts from an empty folder.');
      enter();
      add(seq, 'npm init -y', 'Create package.json', 'Writes a starter package.json: the file that lists this project’s packages and scripts.', 'npm needs it before you can install anything.', [`${dir ? dir + '/' : ''}package.json`]);
    }
    const shadcn = has(dir ? `${dir}/components.json` : 'components.json');
    const uiNames = files.filter((p) => (dir ? p.startsWith(dir + '/') : true) && /(^|\/)components\/ui\/[\w-]+\.(tsx|jsx)$/.test(p)).map((p) => path.basename(p).replace(/\.\w+$/, '')).filter((n) => SHADCN.has(n));
    const byShadcn = (n) => shadcn && /^@radix-ui\/react-/.test(n) && uiNames.some((u) => (SHADCN_RADIX[u] || [u]).includes(n.replace('@radix-ui/react-', '')));
    const shadcnBase = shadcn ? ['class-variance-authority', 'clsx', 'tailwind-merge', 'lucide-react', 'tailwindcss-animate', 'tw-animate-css', '@radix-ui/react-slot'] : [];
    const mine = (o) => Object.keys(o).filter((n) => !template.includes(n) && !byShadcn(n) && !shadcnBase.includes(n));
    const where = dir ? ` in ${dir}/` : '';
    for (const group of chunk(mine(deps), 4)) add(seq, `npm install ${group.join(' ')}`, `Add packages${where}`, `Downloads ${group.join(', ')} into node_modules/ and adds ${group.length > 1 ? 'them' : 'it'} to "dependencies" in package.json.`, 'Your code imports these. npm writes package.json for you.', [`${dir ? dir + '/' : ''}package.json`]);
    for (const group of chunk(mine(dev), 4)) add(seq, `npm install -D ${group.join(' ')}`, `Add developer tools${where}`, `Adds ${group.join(', ')} to "devDependencies": tools used while building (types, linters, build plugins), not shipped to users.`, '-D keeps them out of the live app.', [`${dir ? dir + '/' : ''}package.json`]);
    if (shadcn) {
      add(seq, 'npx shadcn@latest init', 'Set up shadcn/ui', 'Writes components.json and a small utils file, and installs the helpers shadcn needs (clsx, tailwind-merge, class-variance-authority, lucide-react).', 'shadcn/ui copies ready-made UI components into your project as editable files, instead of hiding them inside a package.', ['components.json']);
      for (const group of chunk(uiNames, 5)) add(seq, `npx shadcn@latest add ${group.join(' ')}`, 'Add UI components', `Copies ${group.join(', ')} into components/ui/ and installs the Radix packages they’re built on (for example @radix-ui/react-${(SHADCN_RADIX[group[0]] || [group[0]])[0]}).`, 'This is why @radix-ui/… lines appear in package.json: shadcn added them. Nobody typed them.', group.map((g) => `components/ui/${g}.tsx`));
    }
    const prismaSchema = files.find((p) => (dir ? p.startsWith(dir + '/') : true) && /(^|\/)prisma\/schema\.prisma$/.test(p));
    if (prismaSchema) {
      add(seq, 'npx prisma init', 'Set up Prisma', 'Creates prisma/schema.prisma (where you describe your tables) and a .env with DATABASE_URL.', 'Prisma turns the models in schema.prisma into real database tables and code to read and save them.', ['prisma/schema.prisma', '.env']);
      const migs = [...new Set(files.filter((p) => /prisma\/migrations\/[^/]+\/migration\.sql$/.test(p)).map((p) => p.split('/').slice(-2)[0]))];
      if (migs.length) for (const m of migs) add(database, `npx prisma migrate dev --name ${m.replace(/^\d+_/, '')}`, 'Create a database migration', `Compares schema.prisma with the database and writes prisma/migrations/${m}/migration.sql, then applies it.`, 'Each migration is one saved step in how your tables changed.', [`prisma/migrations/${m}/migration.sql`]);
      else add(database, 'npx prisma db push', 'Create the tables', 'Makes the database match schema.prisma, creating the tables.', 'Run it again whenever you change a model.');
    }
    if (files.some((p) => /(^|\/)drizzle\.config\.(ts|js)$/.test(p))) { add(database, 'npx drizzle-kit generate', 'Write the SQL for your schema', 'Reads your Drizzle tables and writes SQL migration files.', 'Keeps the database in step with the code.'); add(database, 'npx drizzle-kit migrate', 'Apply it', 'Runs the migrations against your database.', 'Creates or updates the tables.'); }
    if (multi && !isLaravel) add(seq, 'cd ..', 'Back to the project folder', 'Moves your terminal up one folder.', 'So the next part is created next to this one, not inside it.');
    create.push(...seq);
    if (!isLaravel && (pkg.scripts?.dev || pkg.scripts?.start)) {
      const sc = pkg.scripts.dev ? 'dev' : 'start';
      add(run, `${dir ? `cd ${dir} && ` : ''}npm run ${sc}`, `Start it${where}`, `Runs the "${sc}" script from package.json: ${pkg.scripts[sc]}.`, multi ? 'Each part runs in its own terminal window, side by side.' : 'This is how you open the app on your own computer while building it.');
    }
  }
  // ---- Laravel generators ----
  if (isLaravel) {
    for (const p of files.filter((x) => /^app\/Models\/[\w/]+\.php$/.test(x))) { const n = p.slice('app/Models/'.length, -4); add(generate, `php artisan make:model ${n}`, `Create the ${path.basename(n)} model`, `Writes ${p}: a class that represents one row of a table and lets you read and save it.`, 'Models are how Laravel code talks to the database.', [p], true); }
    for (const p of files.filter((x) => /^app\/Http\/Controllers\/[\w/]+Controller\.php$/.test(x) && !/\/Controller\.php$/.test(x))) { const n = p.slice('app/Http/Controllers/'.length, -4); add(generate, `php artisan make:controller ${n}`, `Create ${path.basename(n)}`, `Writes ${p}: the class whose methods answer requests to your routes.`, 'Routes point at controller methods.', [p], true); }
    for (const [re, cmd, what] of [[/^app\/Http\/Requests\/[\w/]+\.php$/, 'make:request', 'a class that checks the data a form or API call sends'], [/^app\/Http\/Middleware\/(?!HandleInertiaRequests)[\w/]+\.php$/, 'make:middleware', 'code that runs before a request reaches the controller (for example a login check)'], [/^app\/(Mail)\/[\w/]+\.php$/, 'make:mail', 'an email'], [/^app\/(Notifications)\/[\w/]+\.php$/, 'make:notification', 'a notification'], [/^app\/(Events)\/[\w/]+\.php$/, 'make:event', 'an event'], [/^app\/(Jobs)\/[\w/]+\.php$/, 'make:job', 'a background job'], [/^app\/(Policies)\/[\w/]+\.php$/, 'make:policy', 'rules for who may do what'], [/^database\/seeders\/(?!DatabaseSeeder)[\w/]+\.php$/, 'make:seeder', 'code that fills tables with starting data'], [/^database\/factories\/(?!UserFactory)[\w/]+\.php$/, 'make:factory', 'a recipe for fake rows used in tests and seeding']]) {
      for (const p of files.filter((x) => re.test(x))) add(generate, `php artisan ${cmd} ${path.basename(p, '.php')}`, `Create ${path.basename(p, '.php')}`, `Writes ${p}: ${what}.`, 'Artisan writes the empty class; you fill in the logic.', [p], true);
    }
    const migs = files.filter((x) => /^database\/migrations\/\d{4}_\d{2}_\d{2}_\d{6}_[\w]+\.php$/.test(x) && !/^database\/migrations\/0001_01_01_/.test(x)).sort();
    for (const p of migs) { const n = path.basename(p, '.php').replace(/^\d{4}_\d{2}_\d{2}_\d{6}_/, ''); add(database, `php artisan make:migration ${n}`, n.startsWith('create_') ? `New table: ${n.replace(/^create_|_table$/g, '')}` : `Change: ${n.replace(/_/g, ' ')}`, `Writes ${p} with an empty up() and down(). You then describe the table or change inside it.`, 'Migrations are the saved history of your database tables, so everyone builds the same database.', [p], true); }
    add(run, 'cp .env.example .env', 'Make your settings file', 'Copies the example settings into .env, the file your app reads its database, mail and API settings from.', '.env is never committed: it holds passwords and keys.', ['.env']);
    add(run, 'php artisan key:generate', 'Create the app key', 'Writes a random APP_KEY into .env. Laravel uses it to encrypt sessions and cookies.', 'Without it, Laravel refuses to start.');
    add(run, 'php artisan migrate', 'Build the database', 'Runs every migration in database/migrations in order, creating all the tables.', 'Run it again after adding a new migration.');
    add(run, 'npm install', 'Install the front-end packages', 'Downloads everything in package.json (React, Inertia, the UI packages…).', 'The React screens need these.');
    add(run, 'composer run dev', 'Start everything', 'Starts the Laravel server and the Vite front-end server together (see "dev" in composer.json).', 'Open the address it prints to use your app.');
  }
  // ---- Python ----
  const req = files.find((p) => /(^|\/)requirements\.txt$/.test(p));
  if (req && !isLaravel) {
    const dir = path.posix.dirname(req) === '.' ? '' : path.posix.dirname(req);
    const pyFiles = files.filter((p) => p.endsWith('.py'));
    const django = files.find((p) => /(^|\/)manage\.py$/.test(p));
    if (!create.length) { add(create, `mkdir ${name}`, 'Make the project folder', 'Creates an empty folder for the project.', 'Python projects start from an empty folder.'); add(create, `cd ${name}`, 'Go into it', 'Moves your terminal into the folder.', 'Everything else runs inside it.'); }
    add(create, 'python -m venv .venv', 'Make a private Python environment', 'Creates .venv/: a private copy of Python just for this project.', 'Packages you install go in here instead of being shared by every project on your computer.', ['.venv/']);
    add(create, process.platform === 'win32' ? '.venv\\Scripts\\activate' : 'source .venv/bin/activate', 'Turn it on', 'Makes this terminal use the private Python, so pip installs into .venv.', 'Do this every time you open a new terminal for this project.');
    const names = read(root, req).split(/\r?\n/).map((l) => l.trim().split(/[=<>!~\[; ]/)[0]).filter((n) => n && !n.startsWith('#') && !n.startsWith('-'));
    for (const group of chunk(names, 4)) add(install, `pip install ${group.join(' ')}`, 'Add Python packages', `Downloads ${group.join(', ')} into .venv.`, 'Your code imports these.');
    add(install, 'pip freeze > requirements.txt', 'Save the package list', 'Writes every installed package and its version into requirements.txt.', 'So anyone (and Unvibe) can install the same packages later.', [req]);
    if (django) {
      add(generate, `django-admin startproject ${name} .`, 'Create the Django project', 'Writes manage.py and the settings/urls files.', 'Django projects start from this.', ['manage.py']);
      for (const a of [...new Set(files.filter((p) => /(^|\/)apps\.py$/.test(p)).map((p) => path.posix.dirname(p)))]) add(generate, `python manage.py startapp ${path.posix.basename(a)}`, `Create the ${path.posix.basename(a)} app`, `Writes ${a}/ with models.py, views.py and the rest of a Django app.`, 'Django splits a project into apps, one per area.', [a + '/']);
      add(database, 'python manage.py makemigrations', 'Write migrations from your models', 'Compares models.py with the database and writes migration files.', 'Migrations are the saved history of your tables.');
      add(database, 'python manage.py migrate', 'Build the database', 'Applies all migrations, creating the tables (db.sqlite3 by default).', 'Run it after every makemigrations.');
      add(run, 'python manage.py runserver', 'Start it', 'Starts the Django development server.', 'Open the address it prints.');
    } else {
      const entry = pyFiles.find((p) => /FastAPI\(/.test(read(root, p))) || pyFiles.find((p) => /Flask\(/.test(read(root, p)));
      if (entry) {
        const fast = /FastAPI\(/.test(read(root, entry));
        add(run, fast ? `uvicorn ${entry.replace(/\.py$/, '').replace(/\//g, '.')}:app --reload` : /__main__/.test(read(root, entry)) ? `python ${entry}` : `flask --app ${entry.replace(/\.py$/, '')} run --debug`, 'Start it', `Starts the ${fast ? 'FastAPI' : 'Flask'} server from ${entry}.`, 'Open the address it prints.');
      }
    }
  }
  // ---- Supabase ----
  if (files.some((p) => /^supabase\//.test(p))) {
    add(generate, 'npx supabase init', 'Set up Supabase locally', 'Creates the supabase/ folder for migrations and functions.', 'Keeps your database changes in the repo.', ['supabase/']);
    for (const p of files.filter((x) => /^supabase\/migrations\/\d+_[\w]+\.sql$/.test(x)).sort()) add(database, `npx supabase migration new ${path.basename(p, '.sql').replace(/^\d+_/, '')}`, 'New database migration', `Creates an empty ${p}; you write the SQL in it.`, 'Each file is one step in building your tables.', [p], true);
    for (const f of [...new Set(files.filter((x) => /^supabase\/functions\/[^/]+\/index\.ts$/.test(x)).map((x) => x.split('/')[2]))]) add(generate, `npx supabase functions new ${f}`, `New server function: ${f}`, `Creates supabase/functions/${f}/index.ts.`, 'Code that runs on Supabase’s servers, not in the browser.', [`supabase/functions/${f}/index.ts`], true);
  }

  // Generator commands for files that have their own lesson are taught inside that lesson instead.
  // For the rest, keep a few examples of each kind so it doesn't become 100 near-identical lines.
  const gens = [...generate, ...database].filter((c) => c.gen);
  if (opts.gensOnly) return { gens };
  const thin = (list) => {
    const out = [], seen = {};
    for (const c of list) {
      if (!c.gen) { out.push(c); continue; }
      if (c.writes.some((w) => attached.has(w))) continue;
      const kind = c.cmd.split(' ').slice(0, 3).join(' ');
      seen[kind] = (seen[kind] || 0) + 1;
      if (seen[kind] <= 3) out.push(c);
    }
    for (const [kind, n] of Object.entries(seen)) if (n > 3) { const last = [...out].reverse().find((c) => c.cmd.startsWith(kind)); if (last) last.why += ` (${n - 3} more files were created the same way with ${kind}.)`; }
    return out;
  };
  generate.splice(0, generate.length, ...thin(generate)); database.splice(0, database.length, ...thin(database));
  const lessons = [];
  const push = (title, list, concepts) => {
    const n = Math.ceil(list.length / 24), size = Math.ceil(list.length / n);
    for (const [k, part] of chunk(list, size).entries()) lessons.push({ title: n > 1 ? `${title} (part ${k + 1})` : title, commands: part, concepts });
  };
  if (create.length + install.length) push('Create the project and add its packages', [...create, ...install], ['terminal', 'package manager']);
  if (generate.length) push('Generate the files you’ll fill in', generate, ['code generator', 'scaffolding']);
  if (database.length) push('Database commands', database, ['migration', 'database schema']);
  if (run.length) push('Run it', run, ['environment file', 'dev server']);
  return lessons;
}

// The generator command that created a file (php artisan make:…, supabase migration new…), if any.
export function generators(meta, inventory) { return projectCommands(meta, inventory, new Set(), { gensOnly: true }).gens; }
