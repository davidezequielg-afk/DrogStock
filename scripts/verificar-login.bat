@echo off
rem Prueba si el login de un portal (por ejemplo Asoprofarma) se puede hacer solo o pide captcha.
rem Te pregunta la direccion del login, el usuario y la clave; abre una ventana y hace UN solo intento.
cd /d "%~dp0.."
node scripts\verificar-login.js
pause
