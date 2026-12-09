# LinkedIn post: Unvibe

## 1. Post text (copy everything between the lines)

---
Quick question for anyone building with AI:

If someone opened your project right now and asked "why is this package here?" or "which command created this file?", could you answer straight away?

Reading the code is usually the easy part. The harder part is knowing how it was put together: what got set up first, what each tool did, and why the AI wrote it this way and not another.

That's the gap I built Unvibe for.

Point it at your own project and it becomes a step-by-step course, in the order a developer would build it: setup commands, database, server, API routes, then the screens.

Then you rebuild it yourself. Your code shows faintly and you type over it while every part is explained: what it does, why it's there, and what breaks without it. Paste is off on purpose.

What makes it stick:
• Fill gaps: lines disappear and you write them from memory. Shuffle for a new set any time.
• Checkpoint questions about your own code. Pick the wrong one and it tells you why it's wrong.
• In your own words: explain a part and the AI scores it out of 10. On one file, the first try got a 4 and the second got a 7.
• Live: it runs your project, so you can watch what you're learning actually work.

It's free, open source, and runs on your computer. Bring your own AI: Claude or ChatGPT, a free API like Gemini or Groq, or a local model with Ollama. Before a step runs, it shows how much of your plan it will use.

The Windows installer is ready. Mac and Linux work from the terminal but haven't had much testing yet.

Try it: https://unvibeapp.vercel.app
Code: https://github.com/Arxenic/unvibe

Your turn: which part of an AI-built project is hardest for you to explain? The setup, the database, or the code itself? Tell me in the comments. I'm deciding what Unvibe should teach better next.

And if it helps you, a star on GitHub helps other people find it.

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
- Reply to the first comments in the first hour; LinkedIn shows posts with early replies to more people. The closing question is there to start those replies.
- Everything in the post is true as of 9 Dec 2026. The 4/10 and 7/10 scores are real (Claude, on BetterBauan's `src/lib/format.ts`).
