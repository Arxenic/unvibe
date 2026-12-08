// Plain-language explanations for the tools, commands and files that show up when a project is set up.
// Written for someone who has only ever vibe coded: no jargon without saying what it means.

// ---- tools: what is this thing? ----
export const TOOLS = {
  npm: { name: 'npm', what: 'The app store for JavaScript code. It downloads ready-made code (“packages”) that other people wrote, so you don’t write everything yourself. It comes with Node.js.' },
  npx: { name: 'npx', what: 'Runs a tool from npm once, without installing it for good. Handy for setup tools you only use at the start.' },
  node: { name: 'Node.js', what: 'Lets JavaScript run on your computer or a server, not only inside a browser. Most web tools (npm, Vite, Astro, Next.js) run on it.' },
  composer: { name: 'Composer', what: 'The app store for PHP code, like npm is for JavaScript. Laravel projects use it to download PHP packages.' },
  pip: { name: 'pip', what: 'The app store for Python code. It downloads Python packages.' },
  python: { name: 'Python', what: 'A programming language. Here it runs your back end (the part on the server).' },
  php: { name: 'PHP', what: 'A programming language that runs on the server. Laravel is written in it.' },
  artisan: { name: 'Artisan', what: 'Laravel’s helper robot. `php artisan …` commands create files for you (models, controllers, migrations), build the database and start the server.' },
  laravel: { name: 'Laravel', what: 'A PHP framework for the back end: the part that runs on the server, talks to the database, handles logins and answers the pages’ requests. A framework is a ready-made skeleton you build your app inside.' },
  astro: { name: 'Astro', what: 'A tool for building websites. You write each page as an .astro file (HTML with a bit of JavaScript on top), and Astro turns them into fast, plain web pages that load quickly.' },
  vite: { name: 'Vite', what: 'A dev server and build tool. While you code, it shows your site in the browser and refreshes it the moment you save. When you publish, it packs your code into small files browsers load fast.' },
  next: { name: 'Next.js', what: 'A React framework for full websites: pages, links between them, and server code (API routes) in one project.' },
  react: { name: 'React', what: 'A JavaScript library for building screens out of reusable pieces called components (a button, a card, a whole page).' },
  vue: { name: 'Vue', what: 'A JavaScript library for building screens out of components, like React.' },
  svelte: { name: 'Svelte', what: 'A JavaScript tool for building screens out of components, like React, with less code.' },
  nuxt: { name: 'Nuxt', what: 'A Vue framework for full websites: pages, routing and server code in one project.' },
  sveltekit: { name: 'SvelteKit', what: 'A Svelte framework for full websites: pages, routing and server code in one project.' },
  shadcn: { name: 'shadcn/ui', what: 'A collection of ready-made, good-looking UI pieces (buttons, dialogs, checkboxes). Instead of hiding them in a package, it copies their code into your project so you can change them.' },
  prisma: { name: 'Prisma', what: 'A database helper for JavaScript. You describe your tables in one file (schema.prisma) and Prisma creates them and gives you code to read and save rows.' },
  drizzle: { name: 'Drizzle', what: 'A database helper for TypeScript: you describe tables in code and it keeps the real database in step.' },
  supabase: { name: 'Supabase', what: 'A ready-made back end in the cloud: a Postgres database, logins and file storage, so you don’t run your own server.' },
  django: { name: 'Django', what: 'A Python framework for the back end: database, logins, admin pages and the server, all included.' },
  flask: { name: 'Flask', what: 'A small Python framework for the back end. You write functions that answer web addresses (routes).' },
  fastapi: { name: 'FastAPI', what: 'A Python framework for building APIs: addresses your front end calls to get or save data.' },
  inertia: { name: 'Inertia', what: 'A bridge between Laravel (back end) and React (front end). It lets Laravel hand data straight to React pages, so you don’t build a separate API.' },
  terminal: { name: 'the terminal', what: 'The text window where you type commands to your computer instead of clicking. Every command here is typed there.' },
};

// ---- files and folders: what is this for? ----
const FILES = [
  [/^package\.json$/, 'The project’s ID card for JavaScript: its name, the list of packages it needs, and short commands like `npm run dev`. npm writes and updates it for you.'],
  [/^package-lock\.json$/, 'The exact versions of every package npm downloaded, so everyone gets the same ones. Fully automatic: never edit it.'],
  [/^node_modules\/?$/, 'Where npm puts the downloaded JavaScript packages. Huge and automatic: never edit it, never upload it to GitHub.'],
  [/^astro\.config\.m?[jt]s$/, 'Astro’s settings: which add-ons (“integrations”) are switched on, the site’s web address, and build options.'],
  [/^src\/pages\/?$/, 'Every file in here becomes a page of your website. src/pages/about.astro → yoursite.com/about. src/pages/index.astro is the home page.'],
  [/^src\/?$/, 'Short for “source”: the code you write lives here.'],
  [/^public\/?$/, 'Files served exactly as they are: images, icons, fonts, robots.txt. public/logo.png becomes yoursite.com/logo.png.'],
  [/^tsconfig\.json$/, 'Settings for TypeScript (JavaScript with types): how strict it is and where your code is.'],
  [/^vite\.config\.m?[jt]s$/, 'Vite’s settings: plugins (React, Tailwind, Laravel) and how the dev server and build behave.'],
  [/^index\.html$/, 'The single HTML page the browser opens first. Your JavaScript then draws the app inside it.'],
  [/^src\/main\.[jt]sx?$/, 'The starting point of the front end: it loads your app and puts it on the page.'],
  [/^next\.config\.m?[jt]s$/, 'Next.js settings.'],
  [/^composer\.json$/, 'The project’s ID card for PHP: the list of PHP packages it needs. Composer writes and updates it for you.'],
  [/^composer\.lock$/, 'The exact versions of every PHP package Composer downloaded. Automatic: never edit it.'],
  [/^vendor\/?$/, 'Where Composer puts the downloaded PHP packages. Automatic: never edit it, never upload it.'],
  [/^artisan$/, 'The file that runs Laravel’s helper commands (`php artisan …`).'],
  [/^\.env$/, 'Your private settings: database password, API keys, app address. Never shared or uploaded.'],
  [/^\.env\.example$/, 'A safe copy of .env with the secrets left blank, so others know which settings to fill in.'],
  [/^routes\/?$/, 'The list of web addresses your app answers (/login, /pitches…) and which code runs for each.'],
  [/^resources\/?$/, 'In Laravel: the front end. Your React pages, CSS and HTML templates live here.'],
  [/^database\/migrations\/?$/, 'Step-by-step instructions that build your database tables. Each file creates or changes one table.'],
  [/^database\/migrations\/.+\.php$/, 'One step in building the database: it creates or changes a table.'],
  [/^config\/?$/, 'Laravel’s settings files: database, mail, storage and more.'],
  [/^app\/Models\/.+\.php$/, 'A model: Laravel’s way to read and save rows of one database table.'],
  [/^app\/Http\/Controllers\/.+\.php$/, 'A controller: the code that runs when someone visits a route, and decides what to send back.'],
  [/^app\/Http\/Middleware\/.+\.php$/, 'Middleware: code that runs on every request before your controllers (for example, sharing the logged-in user with every page).'],
  [/^components\.json$/, 'shadcn/ui’s settings: where to copy components and which style to use.'],
  [/(^|\/)components\/ui\/.+\.[jt]sx$/, 'A ready-made UI piece copied in by shadcn/ui. You can change it like your own code.'],
  [/^prisma\/schema\.prisma$/, 'Where you describe your database tables and their columns, for Prisma.'],
  [/^prisma\/migrations\/.+$/, 'A saved step in how your database tables changed, written by Prisma.'],
  [/^manage\.py$/, 'The file that runs Django’s helper commands (`python manage.py …`).'],
  [/^requirements\.txt$/, 'The list of Python packages this project needs, so `pip install -r requirements.txt` can install them all.'],
  [/^\.venv\/?$/, 'A private Python just for this project, so its packages don’t mix with other projects.'],
  [/^supabase\/?$/, 'Supabase’s folder: database migrations and server functions, kept in your project.'],
  [/^supabase\/migrations\/.+\.sql$/, 'One step in building the database, written in SQL (the language databases understand).'],
  [/^supabase\/functions\/.+$/, 'A small piece of server code that runs on Supabase, not in the browser.'],
];
export function fileWhat(p, ctx) {
  if (/^app\/?$/.test(p)) return ctx === 'laravel' ? 'The back-end code: models (one per table), controllers (answer requests), middleware and more.' : ctx === 'next' ? 'Your pages and API routes. app/page.tsx is the home page; app/about/page.tsx is /about.' : 'The main code of the app.';
  const clean = String(p).replace(/^[\w.-]+\/(?=(package\.json|src|public|vite|index\.html|tsconfig))/, ''); // client/package.json → package.json
  for (const [re, what] of FILES) if (re.test(p) || re.test(clean)) return what;
  return null;
}

// What each starter command creates (only files that really exist in the repo are shown)
export const CREATES = {
  astro: ['package.json', 'astro.config.mjs', 'astro.config.ts', 'src/pages/', 'public/', 'tsconfig.json'],
  vite: ['package.json', 'index.html', 'vite.config.js', 'vite.config.ts', 'src/main.jsx', 'src/main.tsx', 'src/main.js', 'src/main.ts', 'public/'],
  next: ['package.json', 'next.config.js', 'next.config.mjs', 'next.config.ts', 'app/', 'public/', 'tsconfig.json'],
  laravel: ['composer.json', 'artisan', 'app/', 'routes/', 'resources/', 'database/migrations/', 'config/', '.env.example', 'package.json', 'vite.config.js', 'vite.config.ts'],
  npminit: ['package.json'],
  prisma: ['prisma/schema.prisma', '.env'],
  shadcn: ['components.json'],
  django: ['manage.py'],
  venv: ['.venv/'],
};

// ---- word by word: what each piece of a command means ----
const W = (text, what) => ({ text, what });
const pkgList = (names, store) => W(names.join(' '), `The package${names.length > 1 ? 's' : ''} to download from ${store}, separated by spaces. Each is explained below.`);
export function breakdown(cmd) {
  const t = cmd.trim().split(/\s+/);
  const rest = (i) => t.slice(i);
  let m;
  if (t[0] === 'cd' && t[1] === '..') return [W('cd ..', '“Change directory” up one level: back to the folder that contains this one.')];
  if (t[0] === 'cd') return [W('cd', '“Change directory”: move the terminal into a folder. Commands always run in the folder you’re in.'), W(t[1], 'The folder to go into.')];
  if (t[0] === 'mkdir') return [W('mkdir', '“Make directory”: create a new, empty folder.'), W(t[1], 'The folder’s name.')];
  if (t[0] === 'cp') return [W('cp', '“Copy” a file.'), W(t[1], 'The file to copy.'), W(t[2], 'The name of the copy.')];
  if (t[0] === 'npm' && t[1] === 'create' && t[2]) {
    m = t[2].match(/^([\w-]+)@(.+)$/);
    const out = [W('npm create', 'Run a “project creator”: a small program that sets up a new project with a starter you can build on.'),
      W(t[2], m ? `Which creator: ${m[1]}’s, ${m[2] === 'latest' ? 'the newest version' : 'version ' + m[2]}.` : 'Which creator to run.')];
    if (t[3]) out.push(W(t[3], 'The name of the new folder it creates for your project.'));
    const tpl = cmd.match(/--template\s+(\S+)/);
    if (tpl) out.push(W(`-- --template ${tpl[1]}`, `Which starter to use: ${tpl[1].replace('-ts', ' with TypeScript')}. The first “--” passes the option on to the creator.`));
    return out;
  }
  if (t[0] === 'npx' && /^create-next-app/.test(t[1])) return [W('npx', TOOLS.npx.what), W(t[1], 'Next.js’s project creator, newest version.'), W(t[2], 'The name of the new folder for your project.')];
  if (t[0] === 'npm' && t[1] === 'init') return [W('npm init', 'Start a new JavaScript project here by writing a package.json.'), W('-y', '“Yes to everything”: use the default answers instead of asking questions.')];
  if (t[0] === 'npm' && (t[1] === 'install' || t[1] === 'i')) {
    if (t.length === 2) return [W('npm install', 'Download every package listed in package.json into node_modules/. You run this after getting someone’s project.')];
    const dev = t[2] === '-D' || t[2] === '--save-dev';
    return [W('npm install', 'Download packages and write them into package.json, so the project remembers it needs them.'),
      ...(dev ? [W(t[2], '“Developer only”: tools used while building (types, plugins), not part of the finished site.')] : []), pkgList(rest(dev ? 3 : 2), 'npm')];
  }
  if (t[0] === 'npm' && t[1] === 'run') return [W('npm run', 'Run one of the short commands listed under "scripts" in package.json.'), W(t[2], t[2] === 'dev' ? '“dev” usually starts the app on your computer while you build it.' : `The script called “${t[2]}”.`)];
  if (t[0] === 'composer' && t[1] === 'create-project') return [W('composer create-project', 'Download a starter project from Composer’s store into a new folder.'), W(t[2], t[2] === 'laravel/laravel' ? 'The official Laravel starter.' : 'Which starter.'), W(t[3], 'The name of the new folder.')];
  if (t[0] === 'composer' && t[1] === 'require') { const dev = t[2] === '--dev'; return [W('composer require', 'Download PHP packages and write them into composer.json.'), ...(dev ? [W('--dev', 'Developer only: tools for building and testing, not needed by the live app.')] : []), pkgList(rest(dev ? 3 : 2), 'Composer')]; }
  if (t[0] === 'composer' && t[1] === 'run') return [W('composer run', 'Run a short command listed under "scripts" in composer.json.'), W(t[2], `The script called “${t[2]}”.`)];
  if (t[0] === 'php' && t[1] === 'artisan') {
    const sub = t[2] || '';
    const SUB = { 'make:model': 'Create a model file (reads and saves one table).', 'make:controller': 'Create a controller file (answers a route).', 'make:migration': 'Create a migration file (builds or changes a table).', 'make:middleware': 'Create a middleware file (runs before every request).', 'make:request': 'Create a form-request file (checks what a form sent).', 'make:policy': 'Create a policy file (who is allowed to do what).', 'make:event': 'Create an event file (something that happened in the app).', 'make:listener': 'Create a listener file (reacts to an event).', 'make:job': 'Create a job file (slow work done in the background).', 'make:command': 'Create a command file (your own `php artisan` command).', 'make:observer': 'Create an observer file (reacts when a model is saved or deleted).', 'key:generate': 'Make a random secret key and save it in .env.', migrate: 'Run all migrations: build the database tables.', 'inertia:middleware': 'Create the middleware that connects Laravel to your React pages.' };
    return [W('php artisan', TOOLS.artisan.what), W(sub, SUB[sub] || 'The Artisan command to run.'), ...(t[3] ? [W(t.slice(3).join(' '), sub.startsWith('make:') ? 'The name of the new file (and class).' : 'Options for the command.')] : [])];
  }
  if (t[0] === 'npx' && t[1] && /^shadcn/.test(t[1])) return [W('npx', TOOLS.npx.what), W(t[1], 'shadcn/ui’s tool, newest version.'), ...(t[2] === 'init' ? [W('init', 'Set shadcn/ui up in this project.')] : t[2] === 'add' ? [W('add', 'Copy UI components into your project.'), W(t.slice(3).join(' '), 'Which components.')] : [])];
  if (t[0] === 'npx' && t[1] === 'prisma') return [W('npx prisma', 'Run Prisma’s tool.'), W(t.slice(2).join(' '), { init: 'Set Prisma up: create schema.prisma and .env.', 'db push': 'Make the database match schema.prisma.' }[t.slice(2).join(' ')] || (t[2] === 'migrate' ? 'Save a migration (a step in how your tables changed) and apply it.' : 'The Prisma command.'))];
  if (t[0] === 'python' && t[1] === '-m' && t[2] === 'venv') return [W('python -m venv', 'Create a private Python environment.'), W(t[3], 'The folder it goes in.')];
  if (t[0] === 'pip' && t[1] === 'install') return [W('pip install', 'Download Python packages.'), pkgList(rest(2), 'pip')];
  if (t[0] === 'pip' && t[1] === 'freeze') return [W('pip freeze', 'List every installed package with its version.'), W('> requirements.txt', 'Save that list into requirements.txt instead of showing it.')];
  if (t[0] === 'npx' && t[1]) return [W('npx', TOOLS.npx.what), W(t.slice(1).join(' '), 'The tool and what it should do.')];
  return [];
}

// Which tool a command is about (for "What is …?")
export function toolOf(cmd) {
  const c = cmd.trim();
  if (/^npm create astro/.test(c)) return 'astro';
  if (/^npm create vite/.test(c)) return 'vite';
  if (/create-next-app/.test(c)) return 'next';
  if (/nuxi/.test(c)) return 'nuxt';
  if (/^npx sv create/.test(c)) return 'sveltekit';
  if (/laravel\/laravel/.test(c)) return 'laravel';
  if (/inertia/.test(c)) return 'inertia';
  if (/^php artisan/.test(c)) return 'artisan';
  if (/^composer/.test(c)) return 'composer';
  if (/shadcn/.test(c)) return 'shadcn';
  if (/prisma/.test(c)) return 'prisma';
  if (/drizzle/.test(c)) return 'drizzle';
  if (/supabase/.test(c)) return 'supabase';
  if (/django-admin|manage\.py/.test(c)) return 'django';
  if (/^flask/.test(c)) return 'flask';
  if (/^uvicorn/.test(c)) return 'fastapi';
  if (/^(pip|python)/.test(c)) return /venv/.test(c) ? 'python' : 'pip';
  if (/^npx/.test(c)) return 'npx';
  if (/^npm/.test(c)) return 'npm';
  if (/^(cd|mkdir|cp)\b/.test(c)) return 'terminal';
  return null;
}
export function createsOf(cmd) {
  const c = cmd.trim(), k = toolOf(c);
  if (/^npm init/.test(c)) return CREATES.npminit;
  if (/^npx prisma init/.test(c)) return CREATES.prisma;
  if (/shadcn@?\S* init/.test(c)) return CREATES.shadcn;
  if (/django-admin startproject/.test(c)) return CREATES.django;
  if (/venv/.test(c)) return CREATES.venv;
  if (/^(npm create|npx create-next-app|composer create-project)/.test(c)) return CREATES[k] || [];
  return [];
}
// Package names in an install command
export function packagesOf(cmd) {
  const t = cmd.trim().split(/\s+/);
  if (t[0] === 'npm' && /^(install|i)$/.test(t[1])) return { manager: 'npm', names: t.slice(2).filter((x) => !x.startsWith('-')) };
  if (t[0] === 'composer' && t[1] === 'require') return { manager: 'composer', names: t.slice(2).filter((x) => !x.startsWith('-')) };
  if (t[0] === 'pip' && t[1] === 'install') return { manager: 'pip', names: t.slice(2).filter((x) => !x.startsWith('-')) };
  return null;
}

// ---- packages: plain words for the common ones (the package store's own text is often jargon) ----
const PLAIN = {
  react: 'Builds the screens out of reusable pieces (components).', 'react-dom': 'Puts React’s screens into the web page.',
  next: 'The Next.js framework itself.', astro: 'The Astro framework itself.', vite: 'The Vite dev server and build tool.', vue: 'The Vue library itself.', svelte: 'The Svelte compiler itself.',
  typescript: 'TypeScript: JavaScript with types, so mistakes show up while you type instead of when the app runs.',
  tailwindcss: 'Tailwind CSS: style things by adding short class names (like `text-xl` or `p-4`) right in your HTML, instead of writing separate CSS files.',
  '@tailwindcss/vite': 'Connects Tailwind CSS to Vite, so your Tailwind classes turn into real CSS while you build.',
  '@tailwindcss/postcss': 'Connects Tailwind CSS to PostCSS (a tool that processes CSS).', postcss: 'Processes your CSS files (adds browser prefixes, runs Tailwind).', autoprefixer: 'Adds the extra CSS some browsers need, automatically.',
  three: 'Three.js: draws 3D graphics (shapes, models, scenes) in the browser.',
  axios: 'Sends requests from your code to a server or API and gets the answer back.',
  express: 'Express: a small framework for writing a back end in JavaScript. You tell it which web addresses to answer and what to send back.',
  cors: 'Lets your front end (on one address) call your back end (on another). Browsers block that unless the server allows it.',
  dotenv: 'Reads your .env file so your code can use the passwords and keys in it.',
  zod: 'Checks that data has the right shape (for example, a form really sent an email address) before you use it.',
  prisma: 'Prisma’s command-line tool (creates tables from schema.prisma).', '@prisma/client': 'The code your app uses to read and save rows through Prisma.',
  'lucide-react': 'A set of icons (arrows, trash cans, menus) as React components.', clsx: 'Joins CSS class names together, adding some only when a condition is true.',
  'tailwind-merge': 'Merges Tailwind classes so later ones win (for example `p-2` and `p-4` → `p-4`).', 'class-variance-authority': 'Defines versions of a component (big/small, primary/secondary) with their Tailwind classes.',
  'date-fns': 'Helpers for dates: formatting (“3 days ago”), adding days, comparing.', dayjs: 'Helpers for dates: formatting, adding days, comparing.',
  'react-router-dom': 'Switches between pages in a React app without reloading (/home, /profile).',
  recharts: 'Draws charts (bars, lines, pies) in React.', 'framer-motion': 'Adds animations to React components.', motion: 'Adds animations to your components.',
  '@supabase/supabase-js': 'Talks to your Supabase project: read and save data, log users in, upload files.',
  bcrypt: 'Scrambles passwords before they’re saved, so a stolen database doesn’t reveal them.', bcryptjs: 'Scrambles passwords before they’re saved, so a stolen database doesn’t reveal them.',
  jsonwebtoken: 'Creates and checks login tokens (JWTs): proof that a user is logged in.', mongoose: 'Reads and saves data in a MongoDB database.',
  pg: 'Connects to a PostgreSQL database.', mysql2: 'Connects to a MySQL database.', 'better-sqlite3': 'Reads and writes a SQLite database (a single file on disk).', sqlite3: 'Reads and writes a SQLite database (a single file on disk).',
  nodemon: 'Restarts your server automatically every time you save a file.', eslint: 'Points out likely mistakes in your code while you write it.', prettier: 'Formats your code automatically so it looks consistent.',
  '@astrojs/sitemap': 'Writes a sitemap (a list of all your pages) when the site is built, so Google can find every page.',
  '@astrojs/react': 'Lets you use React components inside Astro pages.', '@astrojs/vercel': 'Prepares your Astro site to run on Vercel.',
  '@inertiajs/react': 'The React side of Inertia: receives pages and data straight from Laravel.', 'laravel-vite-plugin': 'Connects Vite to Laravel, so Laravel pages load your built CSS and JavaScript.',
  '@vitejs/plugin-react': 'Lets Vite understand React code (JSX).',
  'laravel/framework': 'Laravel itself.', 'inertiajs/inertia-laravel': 'The Laravel side of Inertia: sends pages and data straight to your React screens.',
  'laravel/sanctum': 'Handles logins with tokens or cookies for your API and app.', 'laravel/reverb': 'Live updates (WebSockets): the server can push new messages to the browser instantly.',
  'laravel/tinker': 'A command line where you can run Laravel code to try things out.', 'laravel/nightwatch': 'Monitors your live Laravel app (errors, slow pages).', 'laravel/ui': 'Ready-made login and register screens for Laravel.',
  'predis/predis': 'Connects PHP to Redis, a very fast store used for caching and queues.', 'aws/aws-sdk-php': 'Talks to Amazon Web Services (for example, S3 file storage) from PHP.',
  'league/flysystem-aws-s3-v3': 'Lets Laravel save uploaded files to Amazon S3 instead of your own disk.', 'php-ffmpeg/php-ffmpeg': 'Edits and converts videos from PHP (uses the ffmpeg program).',
  'resend/resend-laravel': 'Sends emails from Laravel through Resend.', 'doctrine/dbal': 'Lets Laravel inspect and change existing database columns.',
  'pusher-js': 'Receives live updates in the browser (new messages, notifications).', 'laravel-echo': 'Listens for Laravel’s live updates in your JavaScript.',
  'react-markdown': 'Shows Markdown text (like **bold** and lists) as formatted content.', 'remark-gfm': 'Adds GitHub-style Markdown (tables, checkboxes) to react-markdown.',
  '@tanstack/react-table': 'Builds tables with sorting, filtering and pages.', '@tanstack/react-query': 'Fetches data from your API and keeps it cached and up to date.', swr: 'Fetches data from your API and keeps it cached and up to date.',
  'next-themes': 'Adds a dark/light mode switch.', sonner: 'Small pop-up notifications (“Saved!”).', 'react-hook-form': 'Handles forms: values, checking them, and errors.',
  'socket.io': 'Live two-way connection between browser and server (chat, live updates).', 'socket.io-client': 'The browser side of a Socket.IO live connection.',
  stripe: 'Takes payments through Stripe.', openai: 'Calls OpenAI’s AI models (ChatGPT) from your code.', '@anthropic-ai/sdk': 'Calls Anthropic’s AI models (Claude) from your code.',
  'react-icons': 'Thousands of icons from popular icon sets, as React components.', 'react-pdf': 'Shows PDF files inside your React app.', 'pdfjs-dist': 'Reads and draws PDF files in the browser.',
  'react-webcam': 'Uses the computer’s camera from a React screen.', 'react-video-seek-slider': 'A video progress bar you can drag.', 'react-calendar-heatmap': 'A GitHub-style calendar of colored squares.',
  cmdk: 'A quick-search command menu (the kind that opens with Ctrl+K).', lenis: 'Makes scrolling smooth.', bootstrap: 'Bootstrap: ready-made CSS styles and components.',
  flask: 'The Flask framework itself.', django: 'The Django framework itself.', fastapi: 'The FastAPI framework itself.', uvicorn: 'Runs your FastAPI app as a web server.',
  requests: 'Sends web requests from Python (calls APIs, downloads pages).', sqlalchemy: 'Reads and saves database rows from Python code.', gunicorn: 'Runs your Python web app on a real server.',
};
export function plainPackage(n) {
  if (PLAIN[n]) return PLAIN[n];
  let m;
  if ((m = n.match(/^@fontsource(?:-variable)?\/(.+)$/))) return `The ${m[1].split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')} font, stored inside your project so it loads fast and doesn’t depend on Google Fonts.`;
  if ((m = n.match(/^@types\/(.+)$/))) return `Tells TypeScript what ${m[1].replace('__', '/')}’s code looks like, so your editor can autocomplete it and catch mistakes. Only used while coding.`;
  if ((m = n.match(/^@dnd-kit\/(.+)$/))) return `Drag and drop for React (${m[1]} part): lets users drag items to reorder them.`;
  if ((m = n.match(/^@radix-ui\/react-([\w-]+)$/))) return `A ready-made ${m[1].replace(/-/g, ' ')} that works with keyboard and screen readers, without styling. shadcn/ui builds its pretty version on top of it.`;
  if ((m = n.match(/^@heroicons\/(.+)$/))) return 'A set of icons from the makers of Tailwind, as components.';
  return null;
}
