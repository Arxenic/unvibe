# Troubleshooting

## Installing

### Windows says “Windows protected your PC”

Click **More info**, then **Run anyway**. This appears for new apps that aren't signed yet.

### The Mac installer says it couldn't reach nodejs.org or GitHub

Check your internet connection and paste the line again. Your existing Unvibe (if you had one) is kept as it was. The installer may already have downloaded or replaced its private copy of Node.js before the failure; that's harmless and is reused next time.

### Mac: “Unvibe can't start. Part of Unvibe is missing”

Something was moved or deleted (for example the private Node.js). Paste the install line from [Install](?p=install) into Terminal again. Your projects are kept.

## Opening Unvibe

### Nothing happens when I press “Open Unvibe” on the website

That button only works once Unvibe is installed with the Windows or Mac installer. Open it from the desktop icon (Windows) or Spotlight (Mac) instead, or reinstall.

### The page says it can't connect to 127.0.0.1:4317

Unvibe isn't running. Start it again from the desktop icon (Windows), Spotlight or Launchpad (Mac), or `npm start` (from source). If you stopped it with **Stop Unvibe**, that's expected.

## AI

### Claude or ChatGPT shows as not installed

Install the command-line tool for it (see [Connect an AI](?p=connect-ai)), then reopen Settings. On a Mac, Unvibe looks in the usual places (Homebrew, `/usr/local/bin`, `~/.local/bin`) and in your Terminal's settings, even when it's opened from Spotlight. If it still isn't found, type `which claude` (or `which codex`) in Terminal and [open an issue](https://github.com/Arxenic/unvibe/issues) with what it prints.

### A free AI says the key is wrong or the limit is reached

Paste the key again in Settings. Free keys have daily limits: connect a second free AI and choose **Use them together** so the work is shared.

## Projects

### Scanning a GitHub link fails

Check the link opens in your browser. Private repos need **Pick from your GitHub** with a token. Without Git installed, Unvibe downloads public repos as a .zip, which works too.

### Mac: a window asks to install “command line developer tools”

Unvibe itself won't ask for this; it uses the .zip download when Git isn't set up. If a project you run in **Live** needs Git or Python, you can install them from that window, or choose **Not Now**.

### Live can't start my project

Read the **Output** tab: it shows the error from your project. If a tool is missing (Python, PHP, a database), Unvibe names it; install it and press **Check again**.

## Still stuck?

[Open an issue on GitHub](https://github.com/Arxenic/unvibe/issues) with a screenshot. Installed Unvibe writes a log: on Windows in `%LOCALAPPDATA%\Unvibe\data\unvibe.log`, on a Mac in `~/.unvibe/unvibe.log`. Started from source, it only writes one if you add `--log` (`npm start -- --log`); the log then goes in your data folder (`~/.unvibe`, or the folder you gave with `--home`).
