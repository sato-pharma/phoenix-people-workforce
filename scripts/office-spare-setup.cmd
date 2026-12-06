@echo off
rem Phoenix office spare - double-click this on the office PC (owner, 2026-12-06). Windows asks once for administrator
rem rights: press Yes. It runs phoenix\office-spare-setup.ps1 from this stick. Source: ~/.claude/scripts on the main laptop.
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
title Phoenix office spare setup
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0phoenix\office-spare-setup.ps1"
echo.
pause
