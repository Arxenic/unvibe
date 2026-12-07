# Unvibe: architecture (draft, 2026-12-07)

Decisions so far are in `docs/VISION.md` → *Decisions*. This file covers how the product could work. Nothing in it is built yet.

## Shape

The web app does the teaching. The AI runs on the learner's own computer, through a small helper called **Unvibe Connect**. Connect uses the learner's own Claude and ChatGPT subscriptions through the official CLIs, which is the same approach as Hestia. The learner's code runs in an isolated cloud sandbox.

```
Learner's computer                                 Unvibe cloud
┌───────────────────────────────┐                  ┌──────────────────────────────────┐
│ Browser: Unvibe web app       │◄── HTTPS ───────►│ Web app + API                    │
│   (workbench, map, lessons)   │                  │ Postgres: users, repos, lessons, │
│                               │                  │   progress, usage ledger         │
│ Unvibe Connect (local helper) │◄── pairing ─────►│ Job queue                        │
│   ├─ Claude Code CLI  (Claude │   (sends tasks,  │                                  │
│   │   subscription sign-in)   │    gets results) │ Sandbox service (E2B microVMs)    │
│   ├─ Codex CLI (Sign in with  │                  │   runs the learner's code        │
│   │   ChatGPT)                │                  └──────────────────────────────────┘
│   └─ reads the repo locally   │
└───────────────────────────────┘
```

## 1. Stack-agnostic analysis (no fixed "first stack")

The repo decides the stack. Analysis runs in passes, and each pass is cached by file hash:

1. **Inventory (no AI).** Clone the repo. Read the manifests (`package.json`, `requirements.txt`/`pyproject.toml`, `composer.json`, `go.mod`, `Gemfile`, `pom.xml`, `Cargo.toml`, `*.csproj`, Dockerfiles, migrations). Parse every source file with tree-sitter (it supports most languages) to get imports, exports, functions and routes.
2. **Stack profile (AI, small).** From the inventory, the model names the language, framework, database, ORM, auth, and how to run the app. Output is strict JSON.
3. **Layer map (AI + code graph).** Each file is assigned a layer (config, schema/migrations, data access, auth, routes/controllers, business logic, UI pages, components, styles, tests, deploy) and the edges between files are recorded. This produces the App map.
4. **Flow tracing (AI).** Pick the 3–8 most important user actions and trace each one from UI to DB and back.
5. **Lesson plan (AI).** Order lessons by dependency (things are built before what uses them), group them into chapters, and mark which lines are "gap" lines.
6. **Line explanations (AI, lazy).** Generated when the learner opens a lesson, not up front. This is the biggest token saver.
7. **Findings (AI + rules).** Security, performance and correctness issues become "Worth knowing" lessons.

The lesson order is generic, so it works for Next.js, Django, Laravel, Rails, Express, FastAPI, Go, and so on: **run it → data model → data access → auth → server routes → logic → UI → ship**. The stack profile decides which files fill each step.

## 2. Running the learner's code (sandbox)

Because any stack is allowed, browser-only runtimes (WebContainers runs Node only) aren't enough. Each session needs a real Linux sandbox:

- **Primary: E2B.** Firecracker microVM per sandbox, a real kernel boundary, which fits untrusted code. About $0.17/hr for 2 vCPU / 4 GiB, billed per second. Free tier is a one-time $100 credit; Pro is $150/mo. Sandboxes can be paused and resumed.
- **Alternative: Daytona.** Same rates, no plan fee, $200 free compute. Its default isolation is containers (weaker), with VM sandboxes as an option.
- The AI writes the run recipe from the stack profile (install command, services like Postgres or Redis, env vars with fake values, start command, a health URL).
- **Checking** compares behaviour, not characters: the same requests are sent to the learner's version and the original version, and the responses must match. This allows a learner to write it differently and still pass.
- Network egress is locked down. Real secrets never enter the sandbox.

## 3. AI: the learner's own subscriptions (Unvibe Connect)

**Decision (2026-12-07):** the learner signs in to Claude or ChatGPT the same way as in Hestia, so AI runs on their own plan.

How it works:
- **Unvibe Connect** is a small helper the learner installs once (Windows/macOS/Linux). It is paired to their Unvibe account with a one-time code.
- It drives the **official CLIs** on the learner's machine:
  - **Claude:** Claude Code (`claude auth login`, then `claude -p … --output-format json` with tools disabled).
  - **ChatGPT:** Codex (`codex login` = Sign in with ChatGPT, then `codex exec --sandbox read-only`).
- Sign-in always happens on Anthropic's or OpenAI's own page. **Unvibe never sees, stores, or forwards passwords or session tokens.** Only task results (JSON: stack profile, map, lessons, explanations) go up to the web app.
- Connect can read the repo straight from disk. A private repo then never needs to be cloned to Unvibe's servers for analysis; only the files a lesson needs get uploaded, and the sandbox gets a copy to run.
- AI calls run in an empty folder with tools off or read-only, so instructions hidden in a repo can't make the model run commands (the same hardening as Hestia's `server/ai.py`).

Why a local helper instead of signing in on the website:
- **Anthropic** doesn't allow a hosted app to offer Claude.ai login or send requests through Free/Pro/Max plans on users' behalf (code.claude.com/docs/en/legal-and-compliance). Running the official Claude Code on the user's own machine is the Hestia model. It is still a grey area, so **Claude is labelled Experimental and has a kill switch**, as in Hestia.
- **OpenAI**'s Sign in with ChatGPT terms require requests to "originate from the user's local runtime or a remote runtime only that user controls". Connect is exactly that. The terms also forbid charging users to use their own plan, so Unvibe charges for the product (lessons, sandbox time), never for AI.
- Possible later addition: the web-only Sign in with ChatGPT for hosted apps (needs OpenAI approval).
- Fallback for users without a subscription: their own API key, through the same interface.

All AI work goes through one interface: `complete(task, input)` → Connect → whichever provider the learner picked. Cheaper models are used for simple tasks (inventory, classification, quizzes), and stronger ones for flow tracing, lesson plans and explanations.

## 4. Usage shown as % of the learner's limit (not tokens)

Learners see **"≈ 11% of your weekly Claude limit"**, never token counts. 100% = their plan's limit.

- **Real percentages exist.** Codex logs `rate_limits.primary/secondary.used_percent` (5-hour and weekly windows; seen in `~/.codex/sessions/*.jsonl`). Claude Code 2.1.334 has `rate_limits.five_hour.used_percentage` and `seven_day.used_percentage` fields. The fields are confirmed in the binary, but not yet read from a real `-p` run.
- **Calibration.** Connect records the used % before and after each job, along with the tokens the job used. From that, it learns the cost of 1% per model and plan for this user.
- **Estimate before spending.** The scan (no AI) counts files and lines and plans the jobs. The estimate is tokens planned ÷ tokens per 1%. It's shown on a bar: *used now → after analysis*. Before any calibration exists, a default per plan is used and labelled as an estimate.
- **Scope choices** to make it cheaper: whole app / core flows only / one folder.
- **Lazy work.** Line explanations (~0.3% each in the prototype example) are only made when a lesson is opened, so the upfront analysis stays small.
- **Guards.** Analysis won't start if it would cross a cap the learner sets (default: stop at 80% of the weekly limit). Jobs pause cleanly when a limit is reached and resume after it resets.
- **Caching.** Results are keyed by `(file hash, task, model, prompt version)`. Re-sync only analyzes changed files.
- **Ledger.** Each call records user, repo, task, provider, model, tokens, and % before/after. The usage page reads from this.

## 5. Proposed stack for Unvibe itself

TypeScript end to end: Next.js (UI + API), Postgres, Unvibe Connect as a small Node helper that bundles the Claude Code and Codex CLIs, a job queue (e.g. pg-boss) with analysis workers, Monaco editor (the editor VS Code is built on) for the workbench, tree-sitter for parsing, and the E2B SDK for sandboxes.
