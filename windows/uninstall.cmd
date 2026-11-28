@echo off
rem Removes the Discord status helper: the browser registrations and the installed files.
rem   uninstall.cmd /quiet   does the same without waiting for a key press.
setlocal
title SCP: Legacy Laboratory - Discord Status
set "NAME=net.scplegacylab.discord_status"
set "FOLDER=%LOCALAPPDATA%\SCP Legacy Laboratory"
set "TARGET=%FOLDER%\Discord Status"

for %%K in ("Google\Chrome" "Microsoft\Edge" "BraveSoftware\Brave-Browser" "Chromium" "Mozilla") do (
 reg delete "HKCU\Software\%%~K\NativeMessagingHosts\%NAME%" /f >nul 2>nul
)
if exist "%TARGET%\scpll-discord-helper.exe" del /q "%TARGET%\scpll-discord-helper.exe" 2>nul
if exist "%TARGET%\scpll-discord-helper.exe" goto inuse
if exist "%TARGET%\%NAME%.json" del /q "%TARGET%\%NAME%.json"
if exist "%TARGET%\%NAME%.firefox.json" del /q "%TARGET%\%NAME%.firefox.json"
rem Only removes the folders when they are empty.
rmdir "%TARGET%" 2>nul
rmdir "%FOLDER%" 2>nul
echo.
echo  The Discord status helper was removed. You can also remove the extension from your browser.
if /i not "%~1"=="/quiet" pause
exit /b 0

:inuse
echo.
echo  The helper is still running. Close the game tab (or the browser) and run uninstall.cmd again.
if /i not "%~1"=="/quiet" pause
exit /b 1
