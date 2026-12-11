# How a lesson works

Lessons follow the order a developer would build your app: setup, then the database, the server, the API routes and finally the screens. Each lesson is one part of **your** code.

## The workbench

Your real code is shown faintly and you type over it. Paste is off: typing it yourself is what makes it stick. Press **Explain this part** (one small AI call) to get a note for every block: what it does, why it's there, and what breaks without it.

Each lesson has four ways to practise:

| Mode | What you do |
|---|---|
| **Copy** | Type over the faint code. |
| **Fill gaps** | The important lines are hidden; you write them from a short description. |
| **Recall** | The whole part is hidden; you write it from the descriptions. |
| **Checkpoint** | Two questions about *your* code. |

**Explain it in your own words** (optional): write what the part does; the AI scores it out of 10, says what you got, what's missing and why it matters. Try again for a new score, or just move on.

## Commands come first

Your project was built with real terminal commands (`npm create vite`, `npm install …`, `php artisan make:migration …`). Unvibe works them out from your files and teaches them first, so you know which files were generated and which were written by hand.

## Package lines are explained while you type

For every line of `package.json`, `composer.json` or `requirements.txt`, Unvibe says whether it's front end, back end or a developer tool, what it does, which of your files use it, and the command that added it.

## Why it works

| Idea | In Unvibe |
|---|---|
| Generation effect | You type every line yourself; **Fill gaps** makes you produce the key lines. |
| Active recall | **Recall** mode and checkpoint questions, without looking at the code. |
| Self-explanation | **Explain it in your own words**, with feedback. |
| Learning in context | Every example is from your own app, not a made-up one. |
