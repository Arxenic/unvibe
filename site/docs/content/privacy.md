# Privacy and safety

## Your code stays on your computer

Unvibe runs on your computer at `http://127.0.0.1:4317`. Your code is only sent to an AI when you ask for AI help, and only to the AI you chose:

- **Analyze** sends an outline of the project: file and folder names, your package files (such as `package.json`) and a short outline of each source file.
- **A lesson explanation** sends that lesson's code, plus some context about your app and the names of related files.
- **A question to the guide** sends your question and short pieces of the files that match it, which can be outside the current lesson.

With **Ollama** or **LM Studio** the AI runs on your computer, so none of this leaves it. Tick **Keep my code on this computer** to make sure only those are used.

When you pick a **private** repo with **Pick from your GitHub**, Unvibe tells you which AIs will see it and whether any of them may keep what you send. A folder you add with **Browse…** or **Find it on this computer** gets no such warning, because Unvibe can't tell whether it is private: if it is, choose your AI settings in **Settings** before you press Analyze.

## Your accounts

- Claude and ChatGPT: you sign in on their own pages. Unvibe never sees your password.
- Free AI keys and your GitHub token are stored only in Unvibe's data folder on your computer.

## Only you can use it

Unvibe only listens on your own computer (`127.0.0.1`), never on your network. Each time it starts it creates a secret that the page must send with every request, so other websites you visit can't talk to it.

## Running your project

**Live** runs your project's own code on your computer, the same as if you ran it yourself. That means:

- Setup steps can create or update a local database (for example `prisma db push`, `python manage.py migrate` or `php artisan migrate`). Live lists these steps before it runs them.
- Your running app can change its own database, as it would anywhere else.
- The database viewer in Live only reads. It never changes your data.

Unvibe also tells you when your app needs keys it does not have yet.

## What goes over the internet

| What | When |
|---|---|
| What the AI needs (see above) | When you ask an AI to analyze, explain or answer (cost shown first). Not with Ollama or LM Studio |
| Package names, such as `react` | When a lesson explains a package, Unvibe looks up its one-line description on npm, Packagist or PyPI. This happens even with Ollama or LM Studio, and sends only the package name |
| Your project download | When you scan a GitHub link |
| "Is there a newer Unvibe?" | Once a day, if update checks are on (no personal data) |

That's all. There is no tracking inside the app. (Your own project can of course make its own internet requests while it runs in Live.)
