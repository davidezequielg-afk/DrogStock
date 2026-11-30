@echo off
rem Abre la ventana de Asoprofarma para iniciar sesion a mano (con su captcha).
rem Dejala abierta: la pantalla de Stock Droguerias busca en esa sesion. Repetir si la sesion vence.
cd /d "%~dp0.."
node src\index.js --abrir asoprofarma
timeout /t 4 /nobreak >nul
