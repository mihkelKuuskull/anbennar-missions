@echo off
title EU4 Mission Tree Viewer
powershell -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0server.ps1" %*
if errorlevel 1 pause
