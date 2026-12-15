@echo off
chcp 65001 >nul
title 工作管理看板
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel%==0 (
  node serve.js --open
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Open
)
if errorlevel 1 pause