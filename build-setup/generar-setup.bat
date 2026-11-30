@echo off
rem Genera setup.exe (instalador) en la carpeta del proyecto. Doble clic. Necesita Node.js instalado.
cd /d "%~dp0.."
echo Generando setup.exe, puede tardar un par de minutos...
powershell -NoProfile -ExecutionPolicy Bypass -File "build-setup\build-setup.ps1"
if errorlevel 1 (
  echo.
  echo NO SE PUDO GENERAR setup.exe. Revisa el mensaje de arriba.
) else (
  echo.
  echo Listo: setup.exe quedo en la carpeta del proyecto.
)
pause
