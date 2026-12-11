# Your app and Live

## Your app

Every screen, API route and database table in your project, and how they connect: **screen → route → table**. Each part lights up as you finish the lessons that build it.

It is found by reading the code, so it's **free** and works before any AI analysis.

## Live

Unvibe can run your project on your computer and show it in a tab:

1. It installs the packages, creates the local database and starts the website and the API server.
2. You open the app in a tab, try each API route with a pre-filled request, and watch the rows change in your database.
3. The **Output** tab shows what your app prints, and Unvibe asks for any keys it needs (in a form, never by editing your files).

Works with Node (Next.js, Vite, Astro, Express…), Python (Flask, FastAPI, Django) and Laravel. Databases: SQLite, Supabase, and Postgres, MySQL or MongoDB through your project's own driver.

> [!NOTE]
> The database viewer only reads. But Live runs your real app: its setup steps can create or migrate a local database, and requests you send to your app can change its data, as they would anywhere. Packages and caches go into Unvibe's own data folder, not your system.

## If something is missing

If your project needs something that isn't installed (Python, PHP, a database), Unvibe says what and links to it. Install it, then press **Check again**.
