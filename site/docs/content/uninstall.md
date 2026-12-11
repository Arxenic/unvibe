# Remove Unvibe

## Windows

**Settings → Apps → Installed apps → Unvibe → Uninstall.** This removes the app, its shortcuts, the `unvibe://` link **and the data folder**.

> [!WARNING]
> The data folder is usually `%LOCALAPPDATA%\Unvibe\data`. If your main drive was nearly full when you installed, Unvibe went on the drive with the most space instead, for example `F:\Unvibe\data`. To check: press **Windows key + R**, paste `%LOCALAPPDATA%\Unvibe` and press Enter; if that folder doesn't exist, look for an `Unvibe` folder at the top of your other drives. It holds your progress, settings, keys, the copies of projects Unvibe downloaded, and anything your app created while it ran in Live. Copy out anything you want to keep before you uninstall. Projects you added from your own folders are not touched.

## Mac

Open **Terminal** and paste:

```bash
curl -fsSL https://unvibeapp.vercel.app/install.sh | bash -s -- --uninstall
```

This stops Unvibe and removes the app from Applications and its folder in `~/Library/Application Support`. **Your projects and settings stay** in the `.unvibe` folder in your home folder, in case they hold work you want.

To delete those too, add `--all` at the end:

```bash
curl -fsSL https://unvibeapp.vercel.app/install.sh | bash -s -- --uninstall --all
```

Or in Finder choose **Go → Go to Folder**, type `~/.unvibe` and drag that folder to the Bin.

## From source

Stop Unvibe and delete the folder you cloned. Your data is in a separate folder; delete it too if you want it gone:

- Windows: `%USERPROFILE%\.unvibe` (paste that into File Explorer's address bar)
- Mac and Linux: `~/.unvibe`

If you started Unvibe with `--home <folder>` or set `UNVIBE_HOME`, your data is in that folder instead.
