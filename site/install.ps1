# Unvibe installer for Windows. No admin rights needed; everything goes in one folder.
#   irm unvibeapp.vercel.app/install | iex
# Optional environment variables (mainly for testing):
#   UNVIBE_DIR        install folder            (default %LOCALAPPDATA%\Unvibe, or another drive if C: is nearly full)
#   UNVIBE_SOURCE     app .zip URL or file path  (default: latest from GitHub; also lets Unvibe tell you later when a newer one exists)
#   UNVIBE_TEMP       scratch folder             (default <install folder>\tmp)
#   UNVIBE_NO_LAUNCH  1 = don't open Unvibe at the end
#   UNVIBE_NODE       portable = always download a private copy of Node.js

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}

function PickDir {
  # Default: %LOCALAPPDATA%\Unvibe. If the system drive is nearly full (< 2 GB free),
  # use the local drive with the most free space instead (e.g. F:\Unvibe).
  $sysDrive = $env:SystemDrive.TrimEnd(':')
  $free = try { (Get-PSDrive $sysDrive).Free } catch { 1e12 }
  if ($free -ge 2GB) { return (Join-Path $env:LOCALAPPDATA 'Unvibe') }
  $best = Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' -ErrorAction SilentlyContinue | Where-Object { $_.DeviceID -ne $env:SystemDrive } | Sort-Object FreeSpace -Descending | Select-Object -First 1
  if ($best -and $best.FreeSpace -gt $free) { return "$($best.DeviceID)\Unvibe" }
  return (Join-Path $env:LOCALAPPDATA 'Unvibe')
}
$Dir    = if ($env:UNVIBE_DIR) { $env:UNVIBE_DIR } else { PickDir }
$Source = if ($env:UNVIBE_SOURCE) { $env:UNVIBE_SOURCE } else { 'https://github.com/Arxenic/unvibe/archive/refs/heads/main.zip' }
# Which exact version are we about to install? Remembering it lets Unvibe tell you later when a newer one exists.
# If GitHub doesn't answer, install the same as before, just without that note.
$Sha = $null
if (-not $env:UNVIBE_SOURCE) {
  try {
    $c = Invoke-RestMethod 'https://api.github.com/repos/Arxenic/unvibe/commits/main' -Headers @{ 'User-Agent' = 'unvibe-installer' } -TimeoutSec 8
    if ($c.sha -match '^[0-9a-f]{40}$') { $Sha = $c.sha; $Source = "https://github.com/Arxenic/unvibe/archive/$Sha.zip" }
  } catch {}
}
$Temp   = if ($env:UNVIBE_TEMP) { $env:UNVIBE_TEMP } else { Join-Path $Dir 'tmp' }   # downloads stay in the Unvibe folder
$Site   = 'https://unvibeapp.vercel.app'

function Say($m, $c = 'Gray') { Write-Host "  $m" -ForegroundColor $c }
function Unzip($zip, $dest) {
  New-Item -ItemType Directory -Force $dest | Out-Null
  $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
  if (Test-Path $tar) { & $tar -xf $zip -C $dest; if ($LASTEXITCODE -eq 0) { return } }
  Expand-Archive -Path $zip -DestinationPath $dest -Force
}

Write-Host ''
Say 'Installing Unvibe' 'Yellow'
Say "Folder: $Dir" 'DarkGray'
New-Item -ItemType Directory -Force $Dir, $Temp | Out-Null

# 1) Node.js: use the one on this PC if it's new enough, otherwise a private copy inside the Unvibe folder.
$node = $null
if ($env:UNVIBE_NODE -ne 'portable') {
  $sys = Get-Command node -ErrorAction SilentlyContinue
  if ($sys) {
    try { $v = [version]((& $sys.Source -v).TrimStart('v')); if ($v.Major -ge 20) { $node = $sys.Source } } catch {}
  }
}
$portable = Join-Path $Dir 'node\node.exe'
if (-not $node -and (Test-Path $portable)) { $node = $portable }
if (-not $node) {
  Say 'Downloading Node.js (about 30 MB)...'
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  $lts = (Invoke-RestMethod 'https://nodejs.org/dist/index.json') | Where-Object { $_.lts -and $_.files -contains "win-$arch-zip" } | Select-Object -First 1
  $name = "node-$($lts.version)-win-$arch"
  $zip = Join-Path $Temp "$name.zip"
  Invoke-WebRequest "https://nodejs.org/dist/$($lts.version)/$name.zip" -OutFile $zip -UseBasicParsing
  $unpack = Join-Path $Temp 'unvibe-node'
  if (Test-Path $unpack) { Remove-Item $unpack -Recurse -Force }
  Unzip $zip $unpack
  $nodeDir = Join-Path $Dir 'node'
  if (Test-Path $nodeDir) { Remove-Item $nodeDir -Recurse -Force }
  Move-Item (Join-Path $unpack $name) $nodeDir
  Remove-Item $zip, $unpack -Recurse -Force -ErrorAction SilentlyContinue
  $node = $portable
}
Say "Node.js: $node" 'DarkGray'

# 2) The app itself. Your data (projects, settings, keys) lives in \data and is kept on updates.
Say 'Downloading Unvibe...'
$appZip = Join-Path $Temp 'unvibe-app.zip'
if (Test-Path $appZip) { Remove-Item $appZip -Recurse -Force }   # leftovers from an interrupted run
if ($Source -match '^https?://') {
  try { Invoke-WebRequest $Source -OutFile $appZip -UseBasicParsing }
  catch {
    if (-not $Sha) { throw }
    $Sha = $null   # the pinned download failed: fall back to the newest version, without the version note
    Invoke-WebRequest 'https://github.com/Arxenic/unvibe/archive/refs/heads/main.zip' -OutFile $appZip -UseBasicParsing
  }
} else { Copy-Item $Source $appZip -Force }
$unpack = Join-Path $Temp 'unvibe-app'
if (Test-Path $unpack) { Remove-Item $unpack -Recurse -Force }
Unzip $appZip $unpack
$inner = Get-ChildItem $unpack | Select-Object -First 1
$app = Join-Path $Dir 'app'
# stop a running copy so its files can be replaced
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like "*$app*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
if (Test-Path $app) { Remove-Item $app -Recurse -Force }
Move-Item $inner.FullName $app
if ($Sha) { try { Set-Content -Path (Join-Path $app '.unvibe-build.json') -Value ('{"sha":"' + $Sha + '","channel":"installer"}') -Encoding ASCII } catch {} }
Remove-Item $appZip, $unpack -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force (Join-Path $Dir 'data') | Out-Null
$icon = Join-Path $app 'site\assets\unvibe.ico'
Copy-Item $icon (Join-Path $Dir 'unvibe.ico') -Force -ErrorAction SilentlyContinue
$icon = Join-Path $Dir 'unvibe.ico'

# 3) Launcher: starts Unvibe with no console window (or just opens the browser if it's already running).
$vbs = Join-Path $Dir 'Unvibe.vbs'
@"
Set sh = CreateObject("WScript.Shell")
sh.Run """$node"" ""$app\bin\unvibe.js"" --home ""$Dir\data"" --log", 0, False
"@ | Set-Content -Path $vbs -Encoding ASCII

# 4) Shortcuts on the desktop and in the Start menu.
$ws = New-Object -ComObject WScript.Shell
foreach ($folder in @([Environment]::GetFolderPath('Desktop'), (Join-Path ([Environment]::GetFolderPath('Programs')) ''))) {
  $lnk = $ws.CreateShortcut((Join-Path $folder 'Unvibe.lnk'))
  $lnk.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
  $lnk.Arguments = "`"$vbs`""
  $lnk.WorkingDirectory = $Dir
  $lnk.IconLocation = $icon
  $lnk.Description = 'Learn the app your AI built'
  $lnk.Save()
}

# 5) unvibe:// links, so the website's "Open Unvibe" button can start it.
$k = 'HKCU:\Software\Classes\unvibe'
New-Item -Path "$k\shell\open\command" -Force | Out-Null
New-Item -Path "$k\DefaultIcon" -Force | Out-Null
Set-ItemProperty -Path $k -Name '(default)' -Value 'URL:Unvibe'
New-ItemProperty -Path $k -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
Set-ItemProperty -Path "$k\DefaultIcon" -Name '(default)' -Value $icon
Set-ItemProperty -Path "$k\shell\open\command" -Name '(default)' -Value "`"$env:SystemRoot\System32\wscript.exe`" `"$vbs`""

# 6) Uninstaller + an entry in Windows "Installed apps".
$un = Join-Path $Dir 'uninstall.ps1'
@"
`$ErrorActionPreference = 'SilentlyContinue'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { `$_.CommandLine -like '*$app*' } | ForEach-Object { Stop-Process -Id `$_.ProcessId -Force }
Remove-Item (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Unvibe.lnk'), (Join-Path ([Environment]::GetFolderPath('Programs')) 'Unvibe.lnk') -Force
Remove-Item 'HKCU:\Software\Classes\unvibe', 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Unvibe' -Recurse -Force
Start-Sleep 1
Remove-Item '$Dir' -Recurse -Force
"@ | Set-Content -Path $un -Encoding UTF8
$u = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Unvibe'
New-Item -Path $u -Force | Out-Null
$ver = try { (Get-Content (Join-Path $app 'package.json') -Raw | ConvertFrom-Json).version } catch { '0' }
@{ DisplayName = 'Unvibe'; DisplayVersion = $ver; Publisher = 'Unvibe'; DisplayIcon = $icon; InstallLocation = $Dir; URLInfoAbout = $Site
   UninstallString = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$un`"" }.GetEnumerator() | ForEach-Object {
  New-ItemProperty -Path $u -Name $_.Key -Value $_.Value -PropertyType String -Force | Out-Null }
New-ItemProperty -Path $u -Name 'NoModify' -Value 1 -PropertyType DWord -Force | Out-Null
New-ItemProperty -Path $u -Name 'NoRepair' -Value 1 -PropertyType DWord -Force | Out-Null

Write-Host ''
Say 'Done. Unvibe is installed.' 'Green'
Say 'Open it any time from the Unvibe icon on your desktop.'
if ($env:UNVIBE_NO_LAUNCH -ne '1') {
  Say 'Opening Unvibe in your browser...'
  Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\wscript.exe') -ArgumentList "`"$vbs`""
}
Write-Host ''
