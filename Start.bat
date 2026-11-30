@echo off
setlocal
title Qualiflow QMS - Launcher
cd /d "%~dp0"

echo ==================================================
echo   Qualiflow QMS - Automatic Startup
echo ==================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not in PATH.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo [INFO] Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

if exist ".env" (
  findstr /C:"<db_username>" ".env" >nul 2>&1
  if not errorlevel 1 (
    echo [WARN] Replace ^<db_username^> in .env with your MongoDB Atlas username.
    echo.
  )
)

echo [INFO] Starting Express API ^(http://localhost:5000^) and React UI ^(http://localhost:5173^)...
echo [INFO] Press Ctrl+C in this window to stop both servers.
echo.

start "" /b cmd /c "ping -n 4 127.0.0.1 >nul & start http://localhost:5173"
call npm run dev

if errorlevel 1 (
  echo.
  echo [ERROR] Qualiflow exited with an error.
  pause
)
