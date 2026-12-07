# Unvibe

**Learn the app your AI built.** Point Unvibe at your repo. It turns your own code into a step-by-step course (setup → database → server → API routes → UI), in the order a developer would build it. Then you rebuild it by hand in a VS-Code-style workbench, with every block explained.

- **Works with any stack.** The AI reads your repo and decides what to teach: Next.js, Astro, Django, Laravel, Express, Go, plain scripts.
- **Runs on your computer.** It's a local web app at `http://127.0.0.1:4317`. Your code stays on your machine.
- **Uses your own AI subscription.** Claude (through Claude Code) or ChatGPT (through the Codex CLI). You sign in on Claude's or OpenAI's own page; Unvibe never sees your password.
- **Shows cost as a % of your plan, not tokens.** Before anything runs: "≈ 0.2% of your weekly Claude limit". The percentages come from the provider and get more accurate after each run.
- **Free.**

## Run it

Needs [Node.js 20+](https://nodejs.org) and at least one of:

```bash
npm install -g @anthropic-ai/claude-code   # Claude (Pro/Max)
npm install -g @openai/codex               # ChatGPT (Plus/Pro)
```

Then, from this folder:

```bash
npm start            # opens http://127.0.0.1:4317
```

Options: `--port 4317`, `--home <dir>` (where data is kept; default `~/.unvibe`), `--no-open`.

## How a lesson works

1. **Scan** (free, no AI): files, languages, manifests.
2. **Analyze** (one AI call): app map, user flows traced from the screen to the database, a lesson plan ordered by dependency, and "worth knowing" findings.
3. **Workbench:** your code is shown faintly and you type over it. Paste is off. **Explain this part** (one small AI call) adds a what / why / what-breaks note for every block, plus:
   - **Copy:** type over the faint code.
   - **Fill gaps:** the important lines are hidden and you write them from a spec.
   - **Recall:** the whole part is hidden and you write it from specs.
   - **Checkpoint:** two questions about *your* code.

## Status

Early. Working now: scan, analysis (Claude and ChatGPT), usage %, app map, learning path, ghost-typing workbench, explanations, checkpoints, progress.
Not yet: running your code, re-sync after new commits, private GitHub repos by URL (a local folder works), an npm package.

Docs: `docs/VISION.md` (the idea and decisions), `docs/ARCHITECTURE.md` (how it works). The first clickable mock-up is in `concept/prototype.html`.
