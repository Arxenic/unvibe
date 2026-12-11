# Updating Unvibe

Unvibe tells you when a newer version exists and can update itself in one click. Your projects, progress, settings and keys are never touched.

## How you'll know

Once a day Unvibe asks GitHub whether a newer version is out. If there is one, **Update available** appears at the top of the app. Click it to see what's new.

- **Update now** downloads the update, swaps the app's files, restarts Unvibe on the same address and reloads the page. It takes about 20 seconds; there's nothing to stop or close.
- **Not now** hides the notice until the next version comes out.
- **Update by hand instead** shows the manual steps below.

Unvibe won't update while it's in the middle of AI work, so nothing you paid for is lost. A preview of your app running in **Live** stops during the update.

> [!NOTE]
> The check sends no personal data: it only asks GitHub for the newest version. If you're offline it stays quiet. To turn it off, open **Settings → Updates** and untick **Tell me when a newer Unvibe is available**, or start Unvibe with `UNVIBE_NO_UPDATE_CHECK=1`.

## Updating by hand

| How you installed | How to update |
|---|---|
| **Windows** installer | Open **Unvibe-Setup.cmd** again, or paste the PowerShell line from [Install](?p=install). If Unvibe is on another drive (for example `F:\Unvibe`, because your main drive was nearly full when you installed), use **Update now** in the app instead: it updates Unvibe where it is. Running the installer again could put a fresh copy on your main drive without your projects. |
| **Mac** installer | Paste the Terminal line from [Install](?p=install) again. |
| From source with Git | Stop Unvibe, run `git pull` in its folder, start it again. |

All of them keep your projects and settings.

## What changed in each version

See [What's new](?p=whats-new), which lists the latest changes straight from GitHub.
