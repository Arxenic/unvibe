@echo off
title Unvibe setup
echo.
echo   Setting up Unvibe. This takes about a minute.
echo   (It downloads Unvibe and, if needed, Node.js. No admin rights needed.)
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { [Net.ServicePointManager]::SecurityProtocol = 'Tls12' } catch {}; $ProgressPreference = 'SilentlyContinue'; iex (irm 'https://arxenic.github.io/unvibe/install.ps1' -UseBasicParsing)"
if errorlevel 1 (
  echo.
  echo   Something went wrong. Take a screenshot of this window and send it to us.
  pause
  exit /b 1
)
timeout /t 5 >nul
