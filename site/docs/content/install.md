# Install

Unvibe installs in about a minute, needs no admin rights, and keeps your projects when you update or reinstall.

## Windows

1. Go to [unvibeapp.vercel.app](https://unvibeapp.vercel.app) and click **Download Unvibe for Windows**.
2. Open **Unvibe-Setup.cmd** from your downloads. If your browser asks, choose **Keep**.
3. If Windows shows **“Windows protected your PC”**, click **More info**, then **Run anyway**. This appears for new apps that aren't signed yet.
4. A black window shows the setup for about a minute. Unvibe then opens in your browser by itself.

Next time, double-click the **Unvibe** icon on your desktop, or press **Open Unvibe** on the website.

Prefer not to run a downloaded file? Open **PowerShell** and paste:

```powershell
irm unvibeapp.vercel.app/install | iex
```

## Mac

1. Open **Terminal**: press **Cmd + Space**, type **Terminal** and press **Return**.
2. Paste this line with **Cmd + V** and press **Return**:
   ```bash
   curl -fsSL https://unvibeapp.vercel.app/install.sh | bash
   ```
3. It takes about a minute. Unvibe then opens in your browser by itself. There is no password to type and no security warning.

Next time, press **Cmd + Space** and type **Unvibe**, open it from Launchpad, or press **Open Unvibe** on the website. To keep it in the Dock, drag **Unvibe** there from Applications.

Works on macOS 11 or newer, on Apple silicon and Intel Macs.

> [!NOTE]
> The installer downloads a private copy of Node.js (about 30 MB) unless your Mac already has Node.js 20 or newer from Homebrew or nodejs.org. It is kept inside Unvibe's own folder and doesn't change anything else on your Mac.

## Linux

Not tested yet. Install [Node.js](https://nodejs.org) 20 or newer, then run:

```bash
npx github:Arxenic/unvibe
```

## From source (any computer)

For developers who want to change Unvibe itself. You need Node.js 20 or newer and **Git** for the commands below. Without Git, download the code as a ZIP from [GitHub](https://github.com/Arxenic/unvibe) (**Code → Download ZIP**), unzip it, open a terminal in that folder and run `npm start`.

```bash
git clone https://github.com/Arxenic/unvibe.git
cd unvibe
npm start
```

Options: `--port 4317`, `--home <folder>` (where your data is kept, default `~/.unvibe`), `--no-open` (don't open the browser), `--log` (write output to a log file).

## Where things are kept

| | Windows | Mac |
|---|---|---|
| The app | `%LOCALAPPDATA%\Unvibe\app` | `~/Library/Application Support/Unvibe/app` |
| Your projects, settings and keys | `%LOCALAPPDATA%\Unvibe\data` | `~/.unvibe` |
| What you open | Desktop and Start menu icon | **Unvibe** in Applications |

Updating replaces only the app. Your projects, progress and settings are never touched. See [Updating Unvibe](?p=updates).
