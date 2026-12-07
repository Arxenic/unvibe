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
- Private GitHub repos by URL (a local folder works today), and an `npx unvibe` package.
