# Unvibe: architecture

Decisions are in `docs/VISION.md` → *Decisions*. Earlier drafts (a cloud web app, then a cloud app plus a local "Unvibe Connect" helper) are in git history. Since 2026-12-07 Unvibe is a **free local web app**.

## Shape

```
Your computer
┌─────────────────────────────────────────────────────────────────┐
│ Browser  ──►  http://127.0.0.1:4317  (Unvibe, Node, no deps)     │
│                 ├─ scan.js       repo inventory, no AI           │
│                 ├─ analyze.js    app map + lesson plan, lessons  │
│                 ├─ providers.js  ──► Claude Code CLI (your plan) │
│                 │                ──► Codex CLI (your ChatGPT)    │
│                 ├─ usage.js      % of plan, calibration, ledger  │
│                 └─ data: ~/.unvibe (or --home)                   │
└─────────────────────────────────────────────────────────────────┘
```

- `bin/unvibe.js` starts the server and opens the browser. The server uses plain Node with zero npm dependencies. The UI (`web/`) is vanilla JS, so there's no build step.
- **Security:**
  - The server binds to 127.0.0.1 only.
  - Every `/api` call needs a random token that is generated on each launch and injected into the page. Other websites can't read the token, so they can't drive your AI.
  - The Host header must be `127.0.0.1:<port>` or `localhost:<port>`, which blocks DNS rebinding.
- **Data layout:**
  - `repos/`: cloned GitHub repos.
  - `projects/<id>/` holds `meta.json`, `inventory.json`, `analysis.json`, `lessons/L<n>.json` and `progress.json`.
  - `usage.json`: latest limits and calibration.
  - `ledger.jsonl`: one line per AI call.
  - `settings.json`.

## 1. Scan (no AI)

- **Input:** a local folder or a GitHub URL (`git clone --depth 1`).
- **Files:** read with `git ls-files`, or by walking the folder with an ignore list. Lockfiles, build output, minified files, binaries and files over 400 KB are skipped.
- **Per file:** language, line count, and whether it's a manifest. Code files also get an *outline*: line-numbered imports, declarations, routes and data calls (16 at most).
- **`.env` files** are flagged and never read or sent to the AI.
- **The digest** sent to the AI is the file list + manifests (each capped at 4 KB) + outlines, up to about 140k characters. Scope *core* drops tests, docs and styles.

## 2. Analyze (one AI call, JSON schema enforced)

`ANALYSIS_SCHEMA` → summary, stack (frontend/backend/database/auth/run commands), layers (setup, database, data, auth, server, logic, ui, styles, tests, deploy), flows (3–6 user actions traced through real files), findings, chapters → lessons.

- **Lesson order follows dependencies:** run it → data model → data access → auth → routes → logic → UI → deploy. This works for any stack.
- **Validation:** paths must exist in the inventory (unknown ones are dropped). A committed `.env` is always added as a finding. Lessons over 170 lines are split into even parts, cut at blank lines.
- **Tested:**
  - Astro + Vercel edge function repo (Claude Sonnet): 40 lessons, 5 flows.
  - Node scripts + GitHub Actions repo (Codex): 31 lessons, 4 flows.

## 3. Lessons (lazy, one AI call each)

`LESSON_SCHEMA` → overview, blocks (lines, title, what, why, ifRemoved, spec, typeIt, related), gapLines, quiz (2 questions).

- Runs only when the learner presses **Explain this part**, after seeing the estimate.
- `typeIt: false` marks long data, comments and big static markup. Those lines are filled in automatically.
- `gapLines` are hidden in **Fill gaps**. **Recall** hides everything and shows each block's `spec`.

## 4. AI through the learner's own subscription

- **Claude:** `claude -p --model sonnet --output-format stream-json --verbose --tools "" --strict-mcp-config --setting-sources "" --no-session-persistence --system-prompt … --json-schema …`, with the prompt on stdin and an empty working folder. Tools are off, so a repo can't make the model run anything.
- **ChatGPT:** `codex exec --json --sandbox read-only --skip-git-repo-check --output-schema schema.json -o answer.txt -` in an empty folder.
- **Sign-in:** Unvibe opens `claude auth login` / `codex login` in a terminal window. Sign-in happens on the provider's own page, and Unvibe never touches passwords or tokens.
- **Claude is labelled *experimental* in the UI.** Anthropic forbids third-party apps from routing requests through consumer plans. Unvibe runs the official Claude Code on the user's own machine (the same model as Hestia), but that may change. For ChatGPT, the Sign in with ChatGPT terms allow requests from "the user's local runtime", and Unvibe is free, which those terms require.

## 4b. Free AI without a subscription (`server/freeai.js`)

- **Catalog:** Gemini (OpenAI-compatible endpoint), Groq, NVIDIA NIM, OpenRouter (`:free` models), NYO, Hugging Face router, Ollama (native `/api/chat` with `format: <schema>` and `num_ctx`), LM Studio, custom OpenAI-compatible.
- **Connect:** the key is checked with a real tiny request. The model is picked from the provider's `/models` list (preferred list first; embeddings, speech and guard models are filtered out). The key is saved in `<home>/keys.json` and sent only to that provider. The UI only sees a masked key.
- **Calls:**
  - The schema goes in the system prompt, plus `response_format: json_object` where supported.
  - Unsupported optional parameters are dropped on a 400 (e.g. Groq `reasoning_effort`).
  - On a 429 it waits `retry-after` (≤65 s) and retries once.
  - `<think>` blocks are stripped, JSON is parsed loosely, and there's one retry.
- **Context budget per provider:** Groq 16k characters (8k tokens/min free limit), local models 24k, others 60–140k. Bigger repos get a shortened overview, and the estimate says so.
- **Usage:** free providers show "Free · 1 request" in place of a %. Groq-style `x-ratelimit-*-requests` headers become "today X% of 1,000 requests".
- **Ollama one-click model download:** streams `/api/pull` progress into a job.

## 4b-2. Using several AIs together (`server/router.js`)

- **Team:** every signed-in subscription and connected free AI, unless the learner unticks it. The "Keep my code on this computer" setting limits the team to Ollama / LM Studio. Modes: `aiMode: 'auto'` (default) or `'one'` (only `settings.provider`).
- **Each job gets the AI that suits it:**
  - **Map + plan** (one big request): AIs whose context fits the repo overview go first. Preference: Claude › ChatGPT › Gemini › NVIDIA › … › Groq › local.
  - **Explain lessons** (many small requests): Groq (fast, 1k/day) › Gemini › NVIDIA › subscriptions › … › OpenRouter (50/day, kept as a backup).
  - The learner can pin an AI per job.
- **Automatic takeover:** if an AI errors, runs out or gives an unusable answer, the next one in the order takes over. The job shows "OpenRouter (after NVIDIA couldn't)". A 429 with a short `retry-after` (≤30 s) waits once; daily-limit 429s hand over straight away.
- **"Get lessons ready"** (`POST /api/projects/:id/prepare`) runs one worker per AI (up to 4) over a shared queue, so free limits add up. An AI that runs out is skipped by every worker from then on.
- **Tested against a fake provider server** (`mock2.mjs`): Groq set to run out after 3 calls, NVIDIA set to fail the first analysis, OpenRouter slow.
  - Analysis was taken over by OpenRouter.
  - 11 lessons were explained in ~5 s across 3 AIs (Groq 3, NVIDIA 6, OpenRouter 2). Groq hit its limit once, then every worker skipped it.
  - Pinning, unticking, one-AI mode and keep-on-this-computer all changed the order as expected.

## 4d. Blueprint + Live (`server/parts.js`, `server/blueprint.js`, `server/runner.js`, `server/dbview.js`, `web/live.js`, `web/blueprint.js`)

- **Blueprint map:** `web/blueprint.js` turns the parts into flowchart text (three column groups, folder groups past 12 parts, generated ids `n0…` so names never reach the syntax, labels cleaned to a safe character set). `web/vendor/pele` draws it in the browser, loaded on first use. The List view is the old three-column view.
- **Descriptions:** `server/blueprint.js` sends one AI request per scan (parts plus a short code snippet around each, secrets redacted, capped at 80 parts and 30,000 characters) through the usual job, cost estimate and safety stop. The answer is saved as `blueprint.json` in the project folder with the scan time, and ignored after a rescan.

- **Parts** (no AI, so they're free and work before analysis). Found by reading the code:
  - **Screens:** Next.js app/pages, Astro, SvelteKit, Nuxt, React/Vue Router tables (resolving imports to page files), Inertia pages actually rendered by Laravel, Flask `render_template` routes, plain HTML, or a single-page app fallback.
  - **Endpoints:** Next route handlers + pages/api, Express-style routers (with `app.use('/prefix', router)` resolved), Flask/FastAPI (blueprint/router prefixes), Django urls, Laravel routes (resource routes expanded; controller method resolved), SvelteKit/Astro endpoints, plus Vercel `api/` and Supabase functions, marked "remote".
  - **Tables:** Prisma, SQL `CREATE TABLE` anywhere, Drizzle, Mongoose, Sequelize, Django, SQLAlchemy, Laravel migrations, and Supabase `.from('x')` usage.
  - **Links:** screen → endpoint (fetch/axios/form URLs matched against route patterns, through the screen's imports) → table (per-handler chunk; Eloquent models mapped to tables).
  - **Status:** built / in progress / to do, from the lessons covering the part's file and line.
- **Runner:**
  - **Detects the services:** root/nested package.json (client/, server/, apps/*), Python apps (venv in `<home>/runs/<id>`), Laravel (Composer downloaded to `<home>/tools`; a generated php.ini via `PHPRC` when PHP has none; `.env` from `.env.example` with SQLite instead of MySQL), or static HTML served by Unvibe on its own port.
  - **Setup:** steps are shown before running: npm install (cache in `<home>/cache`), `prisma db push`/`migrate deploy` for SQLite, `manage.py migrate`.
  - **Finding the address:** URLs printed by the app first, then the ports its process tree listens on (`Get-NetTCPConnection`/`lsof`). IPv6-only servers use `localhost`.
  - **Stopping:** Stop kills the whole process tree (`taskkill /T`). Leftovers from a force-closed Unvibe are killed on the next start (`runs/pids.json`).
  - **Preview:** the app shows in an iframe on its own origin, so it can't read Unvibe's token.
- **Keys:** names come from `.env.example`-style files and code (`process.env.X`, `import.meta.env.X`, `os.getenv`, `env()`).
  - Example values are used only when they point at local things (`file:`, localhost, …).
  - Values the learner enters live in `projects/<id>/run-env.json` and are passed only to their app's processes.
- **Try it:** requests are proxied by Unvibe's server, only to the app's own running origins. Body fields are pre-filled from what the handler reads (`req.body.x`, `const { a } = await request.json()`, `data["x"]`, `$request->input('x')`).
- **Database (read-only, SELECT … LIMIT only):**
  - SQLite through built-in `node:sqlite` (readOnly).
  - Supabase through PostgREST, using the project's URL + anon/service key; it notes when Row Level Security may hide rows.
  - Postgres/MySQL/MongoDB through a small bridge script run with the project's own `pg`/`postgres`/`mysql2`/`mongodb` driver.
- **Tested on this PC:**
  - Fixtures in `test/fixtures`:
    - Next.js+Prisma+SQLite: 93 s first run; try-it create/update; rows visible.
    - React+Express+better-sqlite3 in client/ + server/: 39 s; proxy, try-it, rows.
    - Flask+sqlite3: 18 s.
    - Vite+Supabase: against a fake PostgREST, including the RLS/service-role case and the app preview loading data with keys from Unvibe.
  - Real repos:
    - Portfolio (Vite; port clash 5173 → 5174 handled).
    - betterbauan (Astro; its Vercel `api/chat` is marked remote).
  - Not tested: Postgres/MySQL/MongoDB bridges (no server on this PC), Django, FastAPI, Nuxt, SvelteKit, Linux. macOS: see §4c.

## 4c. Installers and website (`site/`)

- `site/index.html` is the download page (GitHub Pages workflow in `.github/workflows/pages.yml`; it needs a public repo).
- `Unvibe-Setup.cmd` → `install.ps1` (no admin rights):
  1. Uses Node ≥20 if it's on the PC, otherwise downloads the latest LTS zip into `%LOCALAPPDATA%\Unvibe\node`.
  2. Downloads the app zip from GitHub into `\app`. Data lives in `\data` and survives updates.
  3. Writes a hidden-window `Unvibe.vbs` launcher, desktop and Start-menu shortcuts, and an `unvibe://` URL handler (HKCU) so the website's "Open Unvibe" button starts it.
  4. Adds an uninstaller with an "Installed apps" entry.
- `bin/unvibe.js` is single-instance: if Unvibe already answers `/api/ping`, it just opens the browser. Launched from the shortcut, it logs to `data/unvibe.log`. The "Stop Unvibe" link calls `/api/quit`.
- **Tested end to end on this PC:** install with a portable Node download (7 s), the `unvibe://` launch, the single-instance check, the no-Git zip download, Stop, and uninstall leaving nothing behind.

### macOS (`site/install.sh`)

- One line in Terminal: `curl -fsSL https://unvibeapp.vercel.app/install.sh | bash`. Bash 3.2 (what every Mac ships); the whole script is inside `main()`, called on the last line, so a cut-off download can't run half of it. No admin rights.
  1. Node ≥20 from Homebrew or nodejs.org (`/opt/homebrew/bin`, `/usr/local/bin`) is used as is. nvm/fnm/asdf paths can move or vanish when the user switches versions, so otherwise it downloads the newest LTS `.tar.xz` (≈30 MB, checksum checked against `SHASUMS256.txt`, headers removed) into `~/Library/Application Support/Unvibe/node`. If that Node won't run on an older macOS, it tries the previous LTS.
  2. Downloads the app pinned to the commit GitHub reports (codeload tarball), checks it is Unvibe, swaps it into `…/Unvibe/app` (old copy kept until the new one is in place) and writes `.unvibe-build.json` so the update notice and **Update now** work.
  3. Builds `~/Applications/Unvibe.app`: a shell-script bundle that starts Node detached with `--home ~/.unvibe --log` and quits (or just opens the browser if Unvibe already answers). `Info.plist` claims `unvibe://`, so the website's "Open Unvibe" button works; the icon is made from `site/assets/unvibe-512.png` with `sips`/`iconutil`. Registered with `lsregister -f`.
  4. Writes `…/Unvibe/uninstall.sh` (also `install.sh --uninstall`): stops Unvibe by its path, unregisters and removes the app and install folder, keeps `~/.unvibe` unless `--all`.
- Data lives in `~/.unvibe`, the same folder as every other way of running Unvibe on a Mac, so switching from `npm start`/`npx` keeps your projects. It is outside the app folder, which the self-update requires.
- Files made by a script with curl carry no quarantine flag, so Gatekeeper shows no warning (checked with `xattr`). That is why there is no downloadable `.command`/`.app`: those would be quarantined, need "Open Anyway" in System Settings, and lose the executable bit.
- **What a Mac does differently (handled in `server/platform.js`):**
  - Apps opened from Finder, the Dock or a link get a bare PATH (`/usr/bin:/bin:/usr/sbin:/sbin`). `fixMacPath()` (called first thing in `bin/unvibe.js`) adds Unvibe's own Node folder, Homebrew, `/usr/local/bin`, `~/.local/bin`… and, when PATH looks bare, the PATH a login shell reports (4 s limit). Without it Claude, ChatGPT, `gh`, Homebrew git and the `node` that npm scripts call were all "not installed".
  - npm lives in `<node>/../lib/node_modules/npm` on macOS/Linux, not next to `node` as on Windows (`npmCli()`).
  - Without the Command Line Tools, `/usr/bin/git` and `/usr/bin/python3` open an "install developer tools" window instead of failing. `blockedByMacShim()` treats them as missing (Git falls back to the .zip download).
- **Tested on this Mac (Apple silicon):** install with a real private-Node download (≈1 min), into a folder with a space; opening it with a Finder-style bare PATH (Claude and ChatGPT found; they weren't before); the `unvibe://` link; **Update now** on the installed layout (restart keeps the PATH); re-install over an existing copy; uninstall leaving nothing registered. Not tried by hand: Intel Macs, macOS older than 26, a Mac without the Command Line Tools.

### User docs (`site/docs`)

- `site/docs/index.html` is a single page: the menu comes from `nav.json`, each page is a Markdown file in `content/`, rendered in the browser by `md.js` (no dependencies; escapes all HTML, only http(s)/in-site links). No build step, so the published docs are always the Markdown in the repo.
- Pages are `/docs?p=<name>`, with Back/Forward (`history.pushState`). Assets are loaded from `/docs/...` at the site root, so the docs work on Vercel and any static server that serves `site/` at its root. Hosted under a sub-path (like a GitHub Pages project site), they would not load; the GitHub Pages copy sends visitors to Vercel instead. Search loads every page on first use. "On this page" follows the `##`/`###` headings.
- Live from GitHub, cached in `localStorage` and never blocking the page: "Last updated" per page (latest commit touching that file) and the "What's new" page (latest commits on `main`). Rate-limited or offline, those lines are simply left out.
- `test/docs.test.js` keeps them honest (menu ↔ files, links and anchors, install lines identical in docs/site/README, UI labels the docs mention still exist in the app, renderer safety).

### Checks on every pull request (`.github/workflows/test.yml`)

- `npm test` on Windows, macOS and Linux, Node 20 and 22. `test/install-sh.test.js` runs the real Mac installer against a stand-in download (skipped off macOS).
- A fresh Mac runner installs with `install.sh`, starts the app with a bare PATH, waits for `/api/ping` and uninstalls; a fresh Windows runner does the same with `install.ps1`, the `.vbs` launcher and `uninstall.ps1`.


## 5. Usage as a % of the plan

- **Claude:** read from the `rate_limit_event` in the stream (`unifiedWindows.five_hour/seven_day.utilization`). "Check usage" sends a tiny Haiku call to read it.
- **Codex:** read from `rate_limits.primary/secondary.used_percent` in `~/.codex/sessions/**/<thread>.jsonl`, with no extra call.
- **Units:**
  - Claude: list-price dollars (`total_cost_usd`).
  - Codex: weighted tokens, where fresh input counts 1×, cached input 0.1×, and output 4×.
- **Calibration:** each analysis records the % before and after. Once 3 or more percentage points have been observed, `% per unit` comes from this user's real data. Until then, defaults are used and labelled "rough".
- **Guard:** AI work won't start if it would cross the weekly cap (default 80%). The learner can choose "Run anyway".

## Not built yet

- Running the learner's code. Locally is the natural fit (it's their own code). Plan: an AI-written run recipe that the user confirms, executed in a copy of the project, plus behaviour checks (same requests, same responses).
- Re-sync after new commits (re-analyze changed files only, cached by file hash).
- Linux installer (only an untested `npx github:Arxenic/unvibe` route for now). Real-key tests of each free provider.
