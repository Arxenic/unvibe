# Help build Unvibe

Unvibe is open source under the MIT licence. Bug reports, ideas and pull requests are welcome on [GitHub](https://github.com/Arxenic/unvibe).

## Run it from source

```bash
git clone https://github.com/Arxenic/unvibe.git
cd unvibe
npm start      # http://127.0.0.1:4317
npm test       # runs every test
```

Node 20 or newer, no dependencies to install.

## Before you change anything, read

- [AGENTS.md](https://github.com/Arxenic/unvibe/blob/main/AGENTS.md): the rules for every change, for people and AI agents alike. Above all: **Windows and macOS are both first class**, and the two installers change together.
- [docs/ARCHITECTURE.md](https://github.com/Arxenic/unvibe/blob/main/docs/ARCHITECTURE.md): how Unvibe works inside (scan, analyze, lessons, Live, installers).

## Checks on every pull request

GitHub runs the tests on Windows, macOS and Linux, then installs Unvibe with the real installers on a fresh Windows and a fresh Mac, opens it and removes it again. A red check means something broke on one of them.

## Changing these docs

Each page is a Markdown file in [`site/docs/content`](https://github.com/Arxenic/unvibe/tree/main/site/docs/content); the menu is `site/docs/nav.json`. Edit a file and the page updates when the site is next published. Every page has an **Edit this page** link at the bottom.

If your change is something people will see (a new button, a renamed setting, a new install step), update the page that describes it **in the same pull request**. A test checks that every page is in the menu, every link points somewhere real, and the install lines match the website.
