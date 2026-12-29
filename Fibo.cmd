@echo off
chcp 65001 >nul
title Fibo
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
node scripts\start.mjs %*
if errorlevel 1 pause
exit /b
:nonode
type scripts\no-node.txt
pause >nul
start "" https://nodejs.org/ko/download
