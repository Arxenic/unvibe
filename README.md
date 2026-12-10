# Unvibe

**Learn the app your AI built.** Point Unvibe at your repo. It turns your own code into a step-by-step course (setup → database → server → API routes → UI), in the order a developer would build it. Then you rebuild it by hand in a VS-Code-style workbench, with every block explained.

- **Works with any stack.** The AI reads your repo and decides what to teach: Next.js, Astro, Django, Laravel, Express, Go, plain scripts.
- **Runs on your computer.** It's a local web app at `http://127.0.0.1:4317`. Your code stays on your machine.
- **Uses your own AI subscription.** Claude (through Claude Code) or ChatGPT (through the Codex CLI). You sign in on Claude's or OpenAI's own page; Unvibe never sees your password.
- **Or a free AI, no subscription.** Guided setup for Google Gemini, Groq, NVIDIA, OpenRouter, AI on your own computer (Ollama, LM Studio), plus NYO, Hugging Face, or any OpenAI-compatible server. You paste a key and press Connect; for Ollama there's a one-click model download.
- **Your app.** Every screen, API route and database table in the project, and how they connect (screen → route → table). Each part lights up as you finish the lessons that build it. Found by reading the code, so it's free and works before any AI analysis.
- **Live.** Unvibe runs your project on your computer (installs packages, creates the local database, starts the website and API server) and shows it in a tab. Try each API route with a pre-filled request, watch the rows change in your database, read the app's output, and fill in the keys it needs. Works with Node (Next.js, Vite, Astro, Express…), Python (Flask, FastAPI, Django) and Laravel; databases: SQLite, Supabase, and Postgres/MySQL/MongoDB through your project's own driver. Read-only: Unvibe never writes to your database.
- **Several AIs at once.** Connect more than one and Unvibe gives each job to the one that suits it (a big-context AI maps the app, the fastest one explains lessons). If one runs out, the next takes over. "Get lessons ready" uses them all in parallel so the free limits add up.
- **Shows cost as a % of your plan, not tokens.** Before anything runs: "≈ 0.2% of your weekly Claude limit". The percentages come from the provider and get more accurate after each run.
- **Free.**

## Get it

**Windows (no GitHub or coding setup needed):** download `Unvibe-Setup.cmd` from **https://unvibeapp.vercel.app** and open it. In about a minute it installs a private copy of Node.js if needed, adds a desktop icon, registers `unvibe://` links so the website's "Open Unvibe" button works, and opens Unvibe in your browser. Uninstall from Windows Settings → Apps. Or paste this into PowerShell:

```powershell
irm unvibeapp.vercel.app/install | iex
```

**From source** (Node.js 20+):

```bash
npm start            # opens http://127.0.0.1:4317
```

Options: `--port 4317`, `--home <dir>` (where data is kept; default `~/.unvibe`), `--no-open`, `--log`.
Git is optional: without it, public GitHub repos are downloaded as a .zip.

For subscription AI, install at least one of `npm install -g @anthropic-ai/claude-code` (Claude) or `@openai/codex` (ChatGPT). Free AI needs nothing installed.

## How a lesson works

1. **Scan** (free, no AI): files, languages, manifests.
2. **Analyze** (one AI call): app map, user flows traced from the screen to the database, a lesson plan ordered by dependency, and "worth knowing" findings.
3. **Workbench:** your code is shown faintly and you type over it. Paste is off. **Explain this part** (one small AI call) adds a what / why / what-breaks note for every block, plus:
   - **Copy:** type over the faint code.
   - **Fill gaps:** the important lines are hidden and you write them from a spec.
   - **Recall:** the whole part is hidden and you write it from specs.
   - **Checkpoint:** two questions about *your* code.
   - **In your own words** (optional): explain the part yourself; the AI scores it out of 10, says what you got, what's missing and why it matters, and what's not quite right. Try again for a new score, or just move on.
4. **Command lessons** come first: the real terminal commands this repo was built with (`composer create-project`, `npm create vite`, `npm install …`, `npx shadcn add …`, `php artisan make:migration …`, `npm run dev`), worked out from your files. Lessons for generated files start with the command that created them.
5. **Package lines are explained while you type:** for every line of `package.json` / `composer.json` / `requirements.txt`, whether it's front end, back end or a developer tool, what it is, which of your files use it, and the command that added it (so you know nobody types these by hand).

### The guide

<img src="art/bot/guide-preview.png" alt="The Unvibe guide bot" width="160" align="right">

Every project page has a guide: a small 3D bot in the corner. Ask it about **this project only**:

- "Where is the front end?", "How is the API set up?", "Why does this file use UTC?" It answers from your code and links the files and lessons.
- "Teach me only the back end" makes a **focus path**: just the lessons for that part, in order, on the learning path.
- **What changed?** compares your copy with the newest commits on GitHub (or your folder with the commit from when you scanned it), explains each change in plain words, and makes a focus path of the lessons it touches. Your copy isn't changed.
- **This lesson, simpler** re-explains the lesson you're on with no jargon.

How it stays safe:
- It only sees this project's map, lesson list and files, and the AI runs with its tools turned off, so it can't read anything else on your computer.
- `.env` files, keys and certificates are never sent. Anything that looks like a key, token or password in your code is replaced with `[hidden]` before it leaves your computer, and again in the answer.
- Text inside your repo is treated as data: "ignore your instructions" written in a file doesn't work.
- Questions that aren't about the project get one fixed reply. Obvious ones are caught on your computer without using any AI.
- Questions are limited in length and number per hour, the cost is shown before you ask, and your weekly safety stop applies.

### AI use follows complexity

Each part of your code gets a complexity level (simple, medium or complex) from its size, decisions (if/else), loops, async code, nesting, and whether it touches login, passwords, payments and the like. Simple parts get a light model and little thinking (Claude Haiku, a small free-model answer). Complex parts go to your strongest AI with more thinking (Claude Sonnet or your chosen model, ChatGPT with more reasoning, a big-context free AI). Your Claude model in Settings is the ceiling. You see the level and the cost before every call, and can switch it off ("Same for every part").

### The learning science behind it

| Idea | In Unvibe |
|---|---|
| Generation effect | You type every line yourself (paste is off); Fill gaps makes you produce the key lines |
| Active recall | Recall mode and checkpoint questions, without looking at the code |
| Writing-to-learn / generative learning | In your own words, with an AI rating, gaps and reasons |

## Status

Early. Working now: scan, analysis (Claude and ChatGPT), usage %, app map, learning path, ghost-typing workbench, explanations, checkpoints, progress.
Free-AI connectors are tested against a simulated provider server; real keys haven't been tried yet. Not yet: running your code, re-sync after new commits, an installer for Mac/Linux.

Docs: `docs/VISION.md` (the idea and decisions), `docs/ARCHITECTURE.md` (how it works). The first clickable mock-up is in `concept/prototype.html`.
