# Unvibe: architecture (draft, 2026-12-07)

Decisions so far are in `docs/VISION.md` → *Decisions*. This file covers how the product could work. Nothing in it is built yet.

## Shape

A web app. The user's code runs in an isolated cloud sandbox, never on our servers and never on the user's machine.

```
Browser (workbench UI)
   │
   ▼
Unvibe web app + API ──► Job queue ──► Analysis workers ──► AI provider layer ──► Claude / OpenAI
   │                                       │
   │                                       └─► Repo cache (clone, file hashes, parsed structure)
   ▼
Postgres (users, repos, lessons, progress, token ledger)
   │
   ▼
Sandbox service (one microVM per learner session) ◄── runs the learner's code + tests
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

## 3. AI provider layer

All model calls go through one internal interface: `complete(task, input, budget)`. Behind it are adapters:

| Adapter | Who pays | Status / rules |
|---|---|---|
| **Sign in with ChatGPT (plan usage)** | The user's own ChatGPT Go/Plus/Pro/Business plan | Exists since Sep 2026. Hosted commercial apps need OpenAI approval (waitlist). Under its terms, a user's plan can serve only that user's own requests, and the user must be able to use it without paying Unvibe. |
| **User's own API key (BYOK)** | The user, per token | Allowed for both Anthropic and OpenAI. Keys are stored encrypted. |
| **Unvibe's API keys (credits)** | Unvibe, recovered via pricing | Normal API usage. Needs metering and caps. |
| ~~Claude Pro/Max subscription~~ | n/a | **Not allowed.** Anthropic does not let third-party apps offer Claude.ai login or route requests through Free/Pro/Max/Ultra plan credentials. Claude is API-key only. |

Each task can use a different model: cheap/fast models for inventory, classification and quizzes, and strong models for flow tracing, lesson plans and explanations.

## 4. Token management

- **Estimate before spending.** After inventory (free), show "Analyzing this repo will use about N tokens (≈ $X or ≈ Y% of your plan)". The user confirms or picks a smaller scope.
- **Ledger.** Every AI call writes a row: user, repo, task, provider, model, input/output/cached tokens, cost. Usage pages are built from this, so nothing is guessed.
- **Budgets and caps.** Per user per month, per repo, and per job. Jobs stop cleanly at the cap and can be resumed.
- **Caching.** Results are keyed by `(file hash, task, model, prompt version)`. Re-sync after new commits re-analyzes only changed files. Provider prompt caching is used for the shared repo context.
- **Lazy generation.** Line explanations, quizzes and checkpoint tests are generated only when a lesson is opened.
- **Trimming.** Send the model the code graph neighbourhood of a file, not the whole repo.

## 5. Proposed stack for Unvibe itself

TypeScript end to end: Next.js (UI + API), Postgres, a job queue (e.g. pg-boss) with analysis workers, Monaco editor (the editor VS Code is built on) for the workbench, tree-sitter for parsing, and the E2B SDK for sandboxes.
