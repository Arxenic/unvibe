# Connect an AI

Unvibe uses an AI to analyze your project and explain each part. You can use a subscription you already pay for, a free AI, or both. Open **Settings** to set them up.

## A subscription you already pay for

| AI | What you need |
|---|---|
| **Claude** | A Claude plan and Claude Code (`npm install -g @anthropic-ai/claude-code`) |
| **ChatGPT** | A ChatGPT plan and the Codex CLI (`npm install -g @openai/codex`) |

Press **Sign in**. A Terminal window opens with Claude's or OpenAI's own sign-in, so Unvibe never sees your password. Claude support is marked *experimental*.

## A free AI

Press **Connect a free AI** and pick one. Unvibe walks you through getting a key; you paste it and press **Connect**.

- **Google Gemini**, **Groq**, **NVIDIA**, **OpenRouter**: free keys from their websites.
- **Ollama** or **LM Studio**: AI that runs on your own computer, so your code isn't sent to an AI service. (Package names are still looked up online; see [Privacy and safety](?p=privacy).) For Ollama there's a one-click **Download model**.
- **NYO**, **Hugging Face**, or **any OpenAI-compatible server**.

> [!WARNING]
> Some free AIs may keep or train on what you send. For private code, choose **Keep my code on this computer** (only Ollama or LM Studio are used), or **Use only the one I pick** with a subscription.

## Several AIs at once

With **Use them together**, Unvibe gives each job to the AI that suits it: a big-context AI maps the app, the fastest one explains lessons. If one runs out, the next takes over. **Get lessons ready** uses them all at once so the free limits add up.

With **Use only the one I pick**, everything goes to the AI you choose.

## Other settings

- **Your level**: *Never written code*, *I can read some code* or *I write code*. It changes how much the explanations assume.
- **How much AI each part gets**: *Match how complex it is* (the default; simple parts get a light model, login or payment code gets your strongest) or *Same for every part*.
- **Safety stop for subscriptions**: Unvibe won't start AI work that its estimate says would push your weekly limit past this percentage. It works once Unvibe has read your usage. See [What it costs](?p=cost).
