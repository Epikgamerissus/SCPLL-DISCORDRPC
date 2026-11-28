@echo off
rem Installs the Discord status helper for the current Windows user. No administrator rights needed.
rem It copies three files into your local app data folder and tells Chrome, Edge, Brave, Chromium
rem and Firefox where the helper is. Nothing else is changed. Run uninstall.cmd to remove it again.
rem   install.cmd /quiet   does the same without waiting for a key press.
setlocal
title SCP: Legacy Laboratory - Discord Status
set "NAME=net.scplegacylab.discord_status"
set "SOURCE=%~dp0helper"
set "TARGET=%LOCALAPPDATA%\SCP Legacy Laboratory\Discord Status"

if not exist "%SOURCE%\scpll-discord-helper.exe" goto missing
if not exist "%SOURCE%\%NAME%.json" goto missing
if not exist "%SOURCE%\%NAME%.firefox.json" goto missing
if not exist "%TARGET%" mkdir "%TARGET%"
if not exist "%TARGET%" goto failed
copy /y "%SOURCE%\scpll-discord-helper.exe" "%TARGET%\" >nul || goto inuse
copy /y "%SOURCE%\%NAME%.json" "%TARGET%\" >nul || goto failed
copy /y "%SOURCE%\%NAME%.firefox.json" "%TARGET%\" >nul || goto failed
rem Files from a downloaded zip are marked as "from the internet"; the installed copy does not need the mark.
powershell -NoProfile -Command "Unblock-File -LiteralPath (Join-Path $env:TARGET 'scpll-discord-helper.exe')" >nul 2>nul

rem Only browsers that are installed are told about the helper. Run install.cmd again after adding a browser.
set "FOUND="
set "FAILED="
call :register "Google\Chrome" Chrome
call :register "Microsoft\Edge" Edge
call :register "BraveSoftware\Brave-Browser" Brave
call :register "Chromium" Chromium
call :firefox
if defined FAILED goto failed
if not defined FOUND goto nobrowser
echo.
echo  The Discord status helper is installed for:%FOUND%
echo.
echo  Next: add the browser extension, open the game, and keep the Discord desktop app running.
goto done

:register
reg query "HKCU\Software\%~1" >nul 2>nul || exit /b 0
reg add "HKCU\Software\%~1\NativeMessagingHosts\%NAME%" /ve /t REG_SZ /d "%TARGET%\%NAME%.json" /f >nul 2>nul || set "FAILED=1"
if not defined FAILED set "FOUND=%FOUND% %~2"
exit /b 0

rem Firefox reads its own copy of the registration, which names the add-on instead of an extension ID.
:firefox
set "HAS_FIREFOX="
reg query "HKCU\Software\Mozilla" >nul 2>nul && set "HAS_FIREFOX=1"
reg query "HKLM\Software\Mozilla\Mozilla Firefox" >nul 2>nul && set "HAS_FIREFOX=1"
if not defined HAS_FIREFOX exit /b 0
reg add "HKCU\Software\Mozilla\NativeMessagingHosts\%NAME%" /ve /t REG_SZ /d "%TARGET%\%NAME%.firefox.json" /f >nul 2>nul || set "FAILED=1"
if not defined FAILED set "FOUND=%FOUND% Firefox"
exit /b 0

:nobrowser
echo.
echo  No supported browser was found (Chrome, Edge, Brave, Chromium or Firefox).
goto problem

:missing
echo.
echo  The helper files are missing. Unzip the whole download first, then run install.cmd from that folder.
goto problem
:inuse
echo.
echo  The helper could not be replaced. Close the game tab (or the browser) and run install.cmd again.
goto problem
:failed
echo.
echo  The helper could not be installed.
:problem
if /i not "%~1"=="/quiet" pause
exit /b 1
:done
if /i not "%~1"=="/quiet" pause
exit /b 0
