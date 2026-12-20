@echo off
setlocal
title GrapesJS AI Studio
cd /d "%~dp0" || goto failed
where node.exe >nul 2>&1 || (
    echo Node.js 20 or newer is required.
    goto failed
)
where pnpm.cmd >nul 2>&1 || (
    echo pnpm 9 or newer is required.
    goto failed
)
if not exist "packages\ai\node_modules\.bin\vite.cmd" (
    echo Dependencies are missing. Run pnpm install in this folder first.
    goto failed
)
if not exist "packages\core\dist\grapes.mjs" (
    call pnpm.cmd build:core
    if errorlevel 1 goto failed
)
call pnpm.cmd --filter @grapesjs/ai start --host 127.0.0.1 --open /combined.html
if errorlevel 1 goto failed
exit /b 0

:failed
echo.
echo GrapesJS stopped. See the message above.
pause
exit /b 1
