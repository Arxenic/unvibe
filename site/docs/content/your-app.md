# Blueprint and Live

## Blueprint

The **Blueprint** tab is a map of your project: every screen, API route and database table, and the lines between them: **screen → route → table**. Each box lights up as you finish the lessons that build it.

The boxes and lines come from reading the code, so they're **free** and work before any AI analysis.

- **Click a box** (or press Tab to reach it, then Enter) to open its details on the right: the file and line, what it connects to, and the lesson that rebuilds it, with a button to start or review that lesson. Everything it connects to lights up on the map.
- **Map** or **List**: the list shows the same parts as three columns, with a filter for big projects. Unvibe remembers which one you picked.
- **Describe each part** adds one plain sentence to every box and a short summary of the whole app. It's one AI call per scan, and Unvibe shows what it will cost before you press it. The descriptions are saved, so opening the Blueprint again costs nothing. If you scan the project again, the old ones are dropped and you can describe it again.
- **Download SVG** or **Download PNG** saves the map as an image, for notes or to show someone.

Big projects: when a column has more than 12 parts, they're grouped by folder so the map stays readable. Scroll the map to see all of it.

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
