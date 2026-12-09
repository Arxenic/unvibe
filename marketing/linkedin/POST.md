# LinkedIn post: Unvibe

## 1. Post text (copy everything between the lines)

---
I'm an IT graduate. I can read code. But like a lot of developers right now, I build with AI, and when the AI writes most of a project I can read every file and still not know how it was put together: what was set up first, which command created what, why a package is there, and why the code is written that way.

So I built Unvibe.

You point it at your own project, and it turns it into a step-by-step course in the order a developer would build it: the setup commands, the database, the server, the API routes, then the screens.

Then you rebuild it yourself. Your real code shows faintly and you type over it, line by line, while each part is explained: what it does, why it's there, and what breaks if you delete it. Paste is turned off on purpose.

Some things I added because of how people actually remember what they learn:

• Fill gaps: key lines disappear and you write them from memory. Ask for a new random set whenever you want.
• Recall mode and checkpoint questions about your own code.
• In your own words: explain a part in plain language and the AI scores it out of 10 and tells you what you missed. My first try on one file got a 4. The second got a 7. It's optional, you can always skip it.
• Live: it runs your project on your computer, so you can watch the thing you're learning actually work.

It's free and open source, and it runs on your own computer. It works with AI you already have: a Claude or ChatGPT subscription, a free API like Gemini, Groq or NVIDIA, or a model running locally with Ollama. Before anything runs, it shows how much of your plan it will use.

The Windows installer is ready. Mac and Linux work through the terminal, but I haven't tested them much yet.

Try it: https://unvibeapp.vercel.app
Code: https://github.com/Arxenic/unvibe

If you try it on your own project, tell me where it confused you. That's the feedback I need most. And if it helps you, a star on GitHub helps other people find it.

#vibecoding #learntocode #opensource #webdevelopment #AI
---

## 2. Images

Two ways to post them. Pick one.

**A. Carousel (recommended).** People swipe through it like slides, and it usually gets more attention than a single image.
1. Start a post, click the **+** (More) button, then **Add a document**.
2. Upload `Unvibe-carousel.pdf`.
3. Document title: `Unvibe: learn the app your AI built`
4. Paste the post text and publish.

**B. Images.** Upload `01-cover.png` to `07-try-it.png` together (in that order) with **Add media**. LinkedIn shows the first one large and the rest as a small grid. For a single image, use only `01-cover.png`.

## 3. Alt text (for screen readers; LinkedIn asks when you add images)

- 01-cover: "Unvibe cover: 'Your AI built the app. Now learn how it works.' Below, a code editor where the first lines are typed in bright text and the rest of the code waits in faint text."
- 02-type-it: "A file being retyped in Unvibe, next to a panel explaining the current block: what it does, why it's here, and what breaks if you delete it."
- 03-fill-gaps: "Fill gaps mode: some lines are hidden as dashed blanks, with Previous, Next, New random gaps and Back buttons, and a 'Write this' description of the missing line."
- 04-own-words: "An explanation scored 4 out of 10 on the first try and 7 out of 10 on the second, with a list of what was right and what was missing."
- 05-live: "The Live tab showing the learner's own website running inside Unvibe."
- 06-commands: "A terminal lesson with the commands used to create the project, and a panel explaining what Astro does and what each created file is for."
- 07-try-it: "Free, runs on your computer, works with Claude, ChatGPT, Gemini, Groq, NVIDIA, OpenRouter, Ollama or LM Studio. unvibeapp.vercel.app"

## 4. Before you post

- Open https://unvibeapp.vercel.app once to check it loads.
- Switch on Vercel Analytics (one click at vercel.com/arxenics-projects/unvibeapp/analytics) so you can see the visits the post brings.
- Reply to the first comments in the first hour; LinkedIn shows posts with early replies to more people.
- Everything in the post is true as of 9 Dec 2026. The 4/10 and 7/10 scores are real (Claude, on BetterBauan's `src/lib/format.ts`).
