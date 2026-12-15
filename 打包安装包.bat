@echo off
chcp 65001 >nul
title 打包一键安装包
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-package.ps1"
pause