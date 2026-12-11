#!/bin/bash
# Unvibe installer for macOS. No admin rights needed. Paste into Terminal:
#   curl -fsSL https://unvibeapp.vercel.app/install.sh | bash
# Run it again any time to update (your projects and settings are kept). To remove Unvibe:
#   curl -fsSL https://unvibeapp.vercel.app/install.sh | bash -s -- --uninstall
#
# Where things go:
#   ~/Library/Application Support/Unvibe   the app, a private Node.js if needed, the uninstaller
#   ~/Applications/Unvibe.app              what you open (Spotlight, Launchpad, Finder); also handles unvibe:// links
#   ~/.unvibe                              your projects, settings and keys (the same folder every other way of running Unvibe uses)
#
# Optional environment variables (mainly for testing):
#   UNVIBE_DIR         install folder                 UNVIBE_APPS   where Unvibe.app goes
#   UNVIBE_DATA        data folder                    UNVIBE_SOURCE app .tar.gz/.zip URL or file (default: latest from GitHub)
#   UNVIBE_NODE        "portable" = always use a private Node.js, or the path of a node to use
#   UNVIBE_NO_LAUNCH   1 = don't open Unvibe at the end
#   UNVIBE_NO_REGISTER 1 = don't tell macOS about the app (tests)
#
# Everything is inside main(), called on the last line, so a half-downloaded script can't run half of itself.

main() {
  set -euo pipefail
  local REPO='Arxenic/unvibe' SITE='https://unvibeapp.vercel.app'
  local DIR="${UNVIBE_DIR:-$HOME/Library/Application Support/Unvibe}"
  local APPS="${UNVIBE_APPS:-$HOME/Applications}"
  local DATA="${UNVIBE_DATA:-$HOME/.unvibe}"
  local APP_BUNDLE="$APPS/Unvibe.app"
  local LSREGISTER='/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister'

  say()  { printf '  %s\n' "$*"; }
  bold() { printf '  \033[1m%s\033[0m\n' "$*"; }
  fail() { printf '\n  \033[31m%s\033[0m\n\n' "$*" >&2; exit 1; }
  q()    { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }   # quote a path for a generated script
  fetch() { curl -fsSL --retry 2 --connect-timeout 15 "$@"; }

  if [ "${1:-}" = '--uninstall' ]; then
    if [ -f "$DIR/uninstall.sh" ]; then exec /bin/bash "$DIR/uninstall.sh" "${@:2}"; fi
    say "Unvibe isn't installed in $DIR."; exit 0
  fi

  [ "$(uname -s)" = 'Darwin' ] || fail "This installer is for macOS. On Linux, install Node.js 20+ and run: npx github:$REPO"

  echo
  bold 'Installing Unvibe'
  say "Folder: $DIR"
  mkdir -p "$DIR" "$APPS" "$DATA"
  case "$DATA/" in "$DIR/app/"*) fail "The data folder can't be inside the app folder ($DIR/app): updates replace that folder." ;; esac
  TMP="$(mktemp -d "$DIR/tmp.XXXXXX")"   # global on purpose: the EXIT trap runs after main() returns
  trap 'rm -rf "$TMP"' EXIT

  # 1) Node.js. A Homebrew or nodejs.org Node 20+ is used as is. Anything else (nvm, fnm, asdf…) can move or
  #    vanish when you switch versions, so Unvibe gets its own private copy instead (a 30 MB download, once).
  node_ok() { [ -x "$1" ] && [ "$("$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 20 ] 2>/dev/null; }
  local NODE=''
  case "${UNVIBE_NODE:-}" in
    portable) ;;
    '') for n in /opt/homebrew/bin/node /usr/local/bin/node; do if node_ok "$n"; then NODE="$n"; break; fi; done ;;
    *) node_ok "$UNVIBE_NODE" || fail "UNVIBE_NODE=$UNVIBE_NODE is not Node.js 20 or newer."; NODE="$UNVIBE_NODE" ;;
  esac
  if [ -z "$NODE" ] && node_ok "$DIR/node/bin/node"; then NODE="$DIR/node/bin/node"; fi
  if [ -z "$NODE" ]; then
    local ARCH='x64'
    if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = '1' ]; then ARCH='arm64'; fi   # uname -m says x86_64 under Rosetta
    say "Downloading Node.js for this Mac ($ARCH, about 30 MB)..."
    # Newest LTS first, then the one before it, for Macs too old for the newest.
    local versions; versions="$(fetch https://nodejs.org/dist/index.tab | awk -F'\t' -v f="osx-$ARCH-tar" 'NR>1 && $10 != "-" && index($3, f) { split($1, v, "."); if (!(v[1] in seen)) { seen[v[1]]=1; print $1 } }' | head -2 || true)"
    [ -n "$versions" ] || fail "Couldn't reach nodejs.org. Check your internet connection and try again."
    local v name ext file sums want got
    for v in $versions; do
      name="node-$v-darwin-$ARCH"; file=''
      for ext in tar.xz tar.gz; do   # .xz is half the size; .gz as a fallback
        if fetch -o "$TMP/$name.$ext" "https://nodejs.org/dist/$v/$name.$ext"; then file="$name.$ext"; break; fi
      done
      [ -n "$file" ] || continue
      # Check the download against nodejs.org's published checksum before using it.
      sums="$(fetch "https://nodejs.org/dist/$v/SHASUMS256.txt" || true)"
      want="$(printf '%s\n' "$sums" | awk -v f="$file" '$2 == f { print $1 }')"
      got="$(shasum -a 256 "$TMP/$file" | awk '{ print $1 }')"
      [ -n "$want" ] && [ "$want" = "$got" ] || fail "The Node.js download didn't match its checksum. Please try again."
      rm -rf "$TMP/node" && mkdir -p "$TMP/node"
      tar -xf "$TMP/$file" -C "$TMP/node" --strip-components 1
      rm -rf "$TMP/node/include" "$TMP/node/share/doc" "$TMP/$file"   # C headers and docs: 60+ MB Unvibe never uses
      if node_ok "$TMP/node/bin/node"; then
        rm -rf "$DIR/node" && mv "$TMP/node" "$DIR/node" && NODE="$DIR/node/bin/node"; break
      fi
      say "Node.js $v doesn't run on this macOS version; trying an older one..."
    done
    [ -n "$NODE" ] || fail "Couldn't get a Node.js that runs on this Mac (Unvibe needs macOS 11 or newer)."
  fi
  say "Node.js: $NODE ($("$NODE" -v))"

  # 2) The app. Pinned to the exact version GitHub reports, so Unvibe can tell you later when a newer one exists.
  say 'Downloading Unvibe...'
  local SHA='' SRC="${UNVIBE_SOURCE:-}"
  if [ -z "$SRC" ]; then
    SHA="$(fetch -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$REPO/commits/main" 2>/dev/null | grep -m1 -oE '"sha": *"[0-9a-f]{40}"' | grep -oE '[0-9a-f]{40}' || true)"
    if [ -n "$SHA" ]; then SRC="https://codeload.github.com/$REPO/tar.gz/$SHA"; else SRC="https://codeload.github.com/$REPO/tar.gz/refs/heads/main"; fi
  fi
  local ARCHIVE="$TMP/unvibe-app"
  case "$SRC" in
    http://*|https://*) fetch -o "$ARCHIVE" "$SRC" || fail "Couldn't download Unvibe. Check your internet connection and try again." ;;
    *) cp "$SRC" "$ARCHIVE" ;;
  esac
  mkdir -p "$TMP/unpack"
  tar -xf "$ARCHIVE" -C "$TMP/unpack"   # macOS tar reads .tar.gz and .zip alike
  local INNER; INNER="$(find "$TMP/unpack" -mindepth 1 -maxdepth 1 -type d | head -1)"
  [ -n "$INNER" ] && [ -f "$INNER/bin/unvibe.js" ] && grep -q '"name": *"unvibe"' "$INNER/package.json" 2>/dev/null \
    || fail "The download doesn't look like Unvibe. Nothing was changed."
  [ -z "$SHA" ] || printf '{"sha":"%s","channel":"installer"}\n' "$SHA" > "$INNER/.unvibe-build.json"

  # Stop a running copy (matched by its full path, so nothing else is touched), then swap the folders.
  stop_running() {
    local pids; pids="$(ps -axo pid=,command= | grep -F "$DIR/app/bin/unvibe.js" | grep -v grep | awk '{ print $1 }' || true)"
    [ -z "$pids" ] || { kill $pids 2>/dev/null || true; sleep 1; }
  }
  stop_running
  rm -rf "$DIR/app.old"
  if [ -d "$DIR/app" ]; then mv "$DIR/app" "$DIR/app.old"; fi
  if ! mv "$INNER" "$DIR/app"; then
    if [ -d "$DIR/app.old" ]; then mv "$DIR/app.old" "$DIR/app"; fi
    fail "Couldn't put the new version in place. Your previous copy was kept."
  fi
  rm -rf "$DIR/app.old"

  # 3) Unvibe.app: starts Unvibe in the background (or just opens it if it's already running), then quits.
  local B="$TMP/Unvibe.app" VER
  VER="$("$NODE" -p 'require(process.argv[1]).version' "$DIR/app/package.json" 2>/dev/null || echo 0.0.0)"
  mkdir -p "$B/Contents/MacOS" "$B/Contents/Resources"
  cat > "$B/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Unvibe</string>
  <key>CFBundleDisplayName</key><string>Unvibe</string>
  <key>CFBundleIdentifier</key><string>app.unvibe.launcher</string>
  <key>CFBundleExecutable</key><string>Unvibe</string>
  <key>CFBundleIconFile</key><string>unvibe</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VER</string>
  <key>CFBundleVersion</key><string>$VER</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
  <key>CFBundleURLTypes</key><array><dict>
    <key>CFBundleURLName</key><string>Unvibe</string>
    <key>CFBundleURLSchemes</key><array><string>unvibe</string></array>
  </dict></array>
</dict></plist>
PLIST
  {
    echo '#!/bin/bash'
    echo '# Made by the Unvibe installer. Starts Unvibe in the background, or opens it in the browser if it is already running.'
    echo "DIR=$(q "$DIR")"
    echo "DATA=$(q "$DATA")"
    echo "NODE=$(q "$NODE")"
    cat <<'LAUNCH'
if [ ! -x "$NODE" ]; then
  for n in "$DIR/node/bin/node" /opt/homebrew/bin/node /usr/local/bin/node; do if [ -x "$n" ]; then NODE="$n"; break; fi; done
fi
if [ ! -x "$NODE" ] || [ ! -f "$DIR/app/bin/unvibe.js" ]; then
  /usr/bin/osascript -e 'display alert "Unvibe can’t start" message "Part of Unvibe is missing. Open Terminal and paste the install line from unvibeapp.vercel.app to repair it. Your projects are kept."' >/dev/null 2>&1
  exit 1
fi
mkdir -p "$DATA"
cd "$DATA" || exit 1
nohup "$NODE" "$DIR/app/bin/unvibe.js" --home "$DATA" --log >/dev/null 2>&1 &
LAUNCH
  } > "$B/Contents/MacOS/Unvibe"
  chmod 755 "$B/Contents/MacOS/Unvibe"
  # The icon, made from the app's own logo with tools every Mac has. No icon is not worth failing over.
  local PNG="$DIR/app/site/assets/unvibe-512.png" SET="$TMP/unvibe.iconset"
  if [ -f "$PNG" ] && mkdir -p "$SET"; then
    for s in 16 32 128 256 512; do
      sips -z $s $s "$PNG" --out "$SET/icon_${s}x${s}.png" >/dev/null 2>&1 || true
      d=$((s * 2)); [ $d -le 512 ] && sips -z $d $d "$PNG" --out "$SET/icon_${s}x${s}@2x.png" >/dev/null 2>&1 || true
    done
    iconutil -c icns "$SET" -o "$B/Contents/Resources/unvibe.icns" >/dev/null 2>&1 || true
  fi
  rm -rf "$APP_BUNDLE" && mv "$B" "$APP_BUNDLE"
  # Tell macOS about the app now, so Spotlight finds it and the website's "Open Unvibe" button (unvibe://) works.
  if [ "${UNVIBE_NO_REGISTER:-}" != '1' ] && [ -x "$LSREGISTER" ]; then "$LSREGISTER" -f "$APP_BUNDLE" >/dev/null 2>&1 || true; fi

  # 4) Uninstaller. Keeps your projects unless you ask (--all), because they may hold work you want.
  {
    echo '#!/bin/bash'
    echo '# Removes Unvibe. Add --all to also delete your projects, settings and keys.'
    echo "DIR=$(q "$DIR")"
    echo "DATA=$(q "$DATA")"
    echo "APP_BUNDLE=$(q "$APP_BUNDLE")"
    echo "LSREGISTER=$(q "$LSREGISTER")"
    cat <<'UNINSTALL'
main() {
  pids="$(ps -axo pid=,command= | grep -F "$DIR/app/bin/unvibe.js" | grep -v grep | awk '{ print $1 }')"
  [ -z "$pids" ] || { kill $pids 2>/dev/null; sleep 1; }
  [ -x "$LSREGISTER" ] && "$LSREGISTER" -u "$APP_BUNDLE" >/dev/null 2>&1
  rm -rf "$APP_BUNDLE" "$DIR"
  echo
  echo '  Unvibe is removed.'
  if [ "${1:-}" = '--all' ]; then
    rm -rf "$DATA"; echo "  Your projects and settings ($DATA) were deleted too."
  elif [ -d "$DATA" ]; then
    echo "  Your projects and settings are still in $DATA."
    echo "  To delete them as well, drag that folder to the Bin (in Finder: Go > Go to Folder, then type $DATA)."
  fi
  echo
}
main "$@"
UNINSTALL
  } > "$DIR/uninstall.sh"
  chmod 755 "$DIR/uninstall.sh"

  echo
  printf '  \033[32m%s\033[0m\n' 'Done. Unvibe is installed.'
  say 'Open it any time: press Cmd+Space, type Unvibe, press Return. (It is also in Launchpad and in Finder under Applications.)'
  say 'To keep it in the Dock, open it once, then drag Unvibe from Applications onto the Dock.'
  if [ "${UNVIBE_NO_LAUNCH:-}" != '1' ]; then
    say 'Opening Unvibe in your browser...'
    open "$APP_BUNDLE" 2>/dev/null || "$APP_BUNDLE/Contents/MacOS/Unvibe"
  fi
  echo
}

main "$@"
