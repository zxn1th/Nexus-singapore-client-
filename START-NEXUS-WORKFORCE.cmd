@echo off
title NEXUS Workforce - dev server
cd /d "%~dp0"
echo Starting NEXUS Workforce on http://localhost:3000 ... leave this window open.
call npm.cmd run dev
echo.
echo Server stopped. Press any key to close.
pause >nul
