# Working on Unvibe

Instructions for anyone changing this repo, human or AI agent. `CLAUDE.md` points here, so Claude Code,
Codex and other agents all read the same rules. The design itself is in `docs/ARCHITECTURE.md`.

## Basics

- Node 20+, ES modules, **no npm dependencies**. Use what Node ships.
- One exception, in the browser only: `web/vendor/pele` (the map renderer for the Blueprint, MIT, copied unchanged from the `pele` npm package). It's loaded only when the Blueprint opens and makes no network calls. Update it by hand as `web/vendor/pele/README.md` says; never edit the files in place. Don't add others without asking.
- The server listens on `127.0.0.1` only. Every `/api` call needs the per-launch token, and the Host header is checked. Keep it that way.
- User data lives in the data folder (`--home`, `UNVIBE_HOME`, default `~/.unvibe`). It must never be inside the app folder, because **Update now** replaces the app folder.
- Run `npm test` before every commit. Tests are listed **one by one** in `package.json` `scripts.test`. A new test file that isn't added there never runs.
- Learners are not developers. Anything they see (UI text, installer output, errors) is plain words, with no jargon and no stack traces.

## Platforms: Windows and macOS are both first class

Every change must work on **Windows and macOS**. Linux should not break. GitHub Actions runs the tests on all three, plus a real install on a fresh Windows and a fresh Mac (`.github/workflows/test.yml`). A red Mac or Windows job blocks merging just like a failing test.

### Rules

1. **Never assume PATH.** On a Mac, Unvibe opened from Finder, the Dock or a `unvibe://` link starts with `/usr/bin:/bin:/usr/sbin:/sbin`. `fixMacPath()` in `server/platform.js` repairs that at start-up. If you find a tool in a new place, add the folder to `macExtraDirs()` rather than special-casing one call.
2. **Find npm with `npmCli()`** (`server/platform.js`), and run it with Unvibe's own Node. Its place differs per platform: next to `node.exe` on Windows, `../lib/node_modules/npm` on macOS and Linux.
3. **Don't call Apple's developer-tool stand-ins blindly.** On a Mac without the Command Line Tools, `/usr/bin/git`, `python3`, `make` and similar open an "install developer tools" window. Check `blockedByMacShim(name)` first and treat the tool as missing. There is always a fallback: the .zip download instead of Git, and a message instead of Python.
4. **Spawn programs with `execFile`/`spawn` and an argument array**, not a shell string. Pass `windowsHide: true`. Use `shell: true` only for Windows `.cmd` shims, as `runner.js` does.
5. **Build paths with `path.join`**. Don't hard-code `/` or `\`. Compare paths ignoring case on Windows and macOS but not on Linux (`server/localfmt.js`).
6. **Platform differences belong in small pure helpers that take `platform` as an argument** (see `server/platform.js` and `howTo()` in `server/updatefmt.js`). Then a test can ask "what happens on a Mac?" from any computer. Test every branch, `win32` and `darwin` alike.
7. **Native dialogs and terminals:** Windows uses PowerShell or `cmd`. macOS uses `osascript`, which can show Finder's folder picker or open Terminal. Linux uses `zenity`, `kdialog` or `x-terminal-emulator`. A new feature that opens a window needs all three, or a clear message where one is missing.
8. **Archives:** use `C:\Windows\System32\tar.exe` on Windows (Git's tar misreads `C:\`) and `/usr/bin/tar` on macOS, which reads `.zip` too. Linux uses `unzip`.

### Installers and updates come in pairs

- `site/install.ps1` (Windows) and `site/install.sh` (macOS) do the same job. When you change one, change the other in the same pull request:
  - where the app, Node and data go;
  - the `.unvibe-build.json` version stamp;
  - the `unvibe://` handler;
  - the uninstaller;
  - the `UNVIBE_*` test switches.
- `install.sh` must run on **bash 3.2**: no `mapfile`, no `${x,,}`, no associative arrays. Use no tools a fresh Mac lacks (no `python3`, `jq` or `brew`), and keep everything inside `main()`.
- How-to-update text per install type and platform lives in `howTo()` (`server/updatefmt.js`). The self-update (`server/selfupdate.js`) must keep working on both installed layouts.
- Website (`site/index.html`): the main button follows the visitor's computer and always offers the other one. Install steps exist for Windows and Mac. Keep both up to date when install steps change.

## Docs (`site/docs`)

- The docs at unvibeapp.vercel.app/docs are Markdown files in `site/docs/content`; the menu is `site/docs/nav.json`. There is no build step: a merged change is live when the site is next deployed.
- **A change people can see updates its docs page in the same pull request**: a new or renamed button or setting, a new install step, a changed limit or default. `test/docs.test.js` fails if a page is missing from the menu, a link is broken, the install lines differ between the docs, the website and the README, or the app drops one of the button names listed in that test (`uiLabels`). When the docs start naming a new button, add it to that list.
- Write for learners: plain words, the exact on-screen names in **bold**, steps for Windows and Mac where they differ.
- "Last updated" on each page and the "What's new" page come live from GitHub; nothing to edit by hand.

### Before you say a change is done

- `npm test` passes on your machine, and the GitHub Actions jobs pass on Windows, macOS and Linux.
- If it touches start-up, spawning programs, paths, installers or anything that opens a window, try it on a real Mac **opened from Finder, not from Terminal** (Terminal hides PATH problems). Try it on Windows from the desktop icon too.
- In the pull request, say which platforms you tried by hand and which only CI covered.
