# Privacy and safety

## Your code stays on your computer

Unvibe runs on your computer at `http://127.0.0.1:4317`. Only the part being explained is sent to the AI you chose. With **Ollama** or **LM Studio**, nothing leaves your computer at all; tick **Keep my code on this computer** to make sure only those are used.

Before sending a **private** repo anywhere, Unvibe tells you which AIs will see it and whether any of them may keep what you send.

## Your accounts

- Claude and ChatGPT: you sign in on their own pages. Unvibe never sees your password.
- Free AI keys and your GitHub token are stored only in Unvibe's data folder on your computer.

## Only you can use it

Unvibe only listens on your own computer (`127.0.0.1`), never on your network. Each time it starts it creates a secret that the page must send with every request, so other websites you visit can't talk to it.

## Running your project

**Live** runs your project's own code on your computer, the same as if you ran it yourself. Unvibe never writes to your database, and tells you when your app needs keys it does not have yet.

## What goes over the internet

| What | When |
|---|---|
| The part being explained | When you ask an AI to analyze or explain (cost shown first) |
| Your project download | When you scan a GitHub link |
| "Is there a newer Unvibe?" | Once a day, if update checks are on (no personal data) |

That's all. There is no tracking inside the app.
