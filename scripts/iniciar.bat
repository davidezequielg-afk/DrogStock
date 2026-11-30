@echo off
rem Uso local (sin instalar como servidor): inicia el servidor y abre la pagina.
cd /d "%~dp0.."
wscript //nologo scripts\servidor-oculto.vbs
timeout /t 2 /nobreak >nul
start "" http://localhost:3000
