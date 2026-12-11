# Remove Unvibe

## Windows

**Settings → Apps → Installed apps → Unvibe → Uninstall.** This removes the app, its shortcuts, the `unvibe://` link and the data folder.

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

Stop Unvibe, delete the folder you cloned, and delete `~/.unvibe` if you want your data gone too.
