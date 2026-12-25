@echo off
title Agri Shop ERP
cd /d "%~dp0"
start "" /min cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:4780"
node server\index.js
if errorlevel 1 timeout /t 5
