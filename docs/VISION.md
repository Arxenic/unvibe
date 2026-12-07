# Unvibe: vision (draft, 2026-12-07)

> Working name. Concept stage; nothing here is built except the clickable prototype in `concept/prototype.html`.

## The problem

People ship apps that an AI wrote. The app works, but they can't explain it, fix it, or safely change it. Generic courses teach a todo app they don't care about. Their own codebase is the curriculum they actually need.

## The idea

Paste a repo URL and Unvibe turns *that repo* into a step-by-step course. The user rebuilds their own app by hand inside an editor that looks like VS Code, in the order a developer would have built it, with every line explained.

## Core loop

1. **Import**: GitHub URL (or connect GitHub for private repos). Pick a starting level and a goal: understand it, rebuild it by hand, or change it without breaking it.
2. **Analyze**: detect the stack, map files into layers (database, server, frontend), trace user flows, find risky code.
3. **App map**: one picture of the whole app: what the user sees, what the server does, what's stored. Click a flow ("Add a habit") and watch the request travel button → fetch → route → auth → DB → back to the screen.
4. **Learning path**: lessons ordered by *dependency*, not by folder: setup → database schema → DB client → auth → API routes → pages → components → deploy. Each lesson covers one file or one slice of a file.
5. **Workbench**: the VS-Code-like editor where the learning happens (below).
6. **Checkpoint**: the file has to match the repo, there are 1–2 "why" questions from the user's own code, and then the code runs against real requests.

## Workbench features

- **Ghost typing**: the user's real code is shown faintly and they type over it. Paste is off. Mistakes show in red right away.
- **Three modes** that hide more each time:
  - *Copy*: all of the code is visible as ghost text.
  - *Fill gaps*: the important lines are hidden, and the user writes them from a plain-English spec.
  - *Recall*: everything is hidden, and the user rebuilds the file from the spec alone.
- **Line explanations**: for the current line, the panel shows *what it does*, *why it's here*, *what breaks if you delete it*, and *what it connects to*. The "Connected to" links jump to the other file or to the app map.
- **Run it**: a sandboxed terminal (WebContainers for JS stacks) sends real requests to the code the user just typed.
- **Break-it challenges** (later): Unvibe removes a line or adds a bug, and the user finds it.

## Things that make it more than a typing tutor

- **Worth knowing**: findings from the user's own repo (missing auth checks, committed `.env`, N+1 queries) each become a lesson where the user fixes them.
- **Concept glossary from their code**: lists only the concepts that actually appear in the repo, with every place each one is used.
- **Re-sync**: after the user vibe-codes more, Unvibe makes lessons only for the diff.
- **Flow tracing** as a first-class view: most vibe coders don't know how a click becomes a database row, and that is the main thing to understand.

## Decisions

- 2026-12-07: The name is **Unvibe**.
- 2026-12-07 (later): **Local web app, published free.** It runs on the learner's computer at 127.0.0.1 and drives the official Claude Code / Codex CLIs directly. No Unvibe cloud, no Connect helper. ~~Web app with a cloud sandbox~~
- ~~2026-12-07: It is a **web app**, and the learner's code runs in an isolated cloud sandbox.~~
- 2026-12-07: There is **no fixed first stack.** AI analyzes whatever stack the repo uses and builds the lessons from it.
- 2026-12-07: AI means hosted models (Claude, ChatGPT), not local models such as Ollama. Token management is required.
- 2026-12-07: The learner writes all the code. Unvibe prepares the lessons and never writes code for them.
- 2026-12-07: AI runs on the **learner's own Claude / ChatGPT subscription**. Sign-in works like Hestia (official CLIs, run by the local helper Unvibe Connect). Claude is labelled Experimental. ~~Who pays for AI: open question~~
- 2026-12-07: Usage is shown as **% of the learner's limit** (100% = their plan's limit), with an estimate before anything is spent. It is never shown as a token count.
- ~~First stack: Next.js + Prisma/Supabase~~ (replaced by "any stack", 2026-12-07)
- ~~Web + WebContainers~~ (WebContainers only runs Node, so it can't cover any stack; see ARCHITECTURE.md §2)

## Open questions

- **Unvibe Connect install**: a plain installer, or a one-line command? Beta users are vibe coders, so it has to be one click.
- **Private code**: where repos are cloned, how long they are kept, and whether they are used for training (answer: no).
- **Pricing**: per repo or per month.
