@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title Tavrimo Mobile
"runtime\bin\java.exe" -Dfile.encoding=UTF-8 -cp "lib\*;lib" TavrimoSigner
if errorlevel 1 goto done
explorer.exe /select,"%CD%\Tavrimo-Mobile.apk"
:done
pause
