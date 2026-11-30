# Genera setup.exe (IExpress, incluido en Windows) en la raiz del proyecto.
# Uso:  powershell -ExecutionPolicy Bypass -File build-setup\build-setup.ps1
$ErrorActionPreference = 'Stop'
$raiz = Split-Path $PSScriptRoot -Parent
$tmp  = Join-Path $env:TEMP 'stock-setup-build'
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
$stage = Join-Path $tmp 'stage'; New-Item -ItemType Directory $stage | Out-Null

# Dependencias de produccion
Push-Location $raiz; npm install --omit=dev --no-audit --no-fund | Out-Null; Pop-Location

# Programa (sin secretos: el .env se crea desde .env.example en la instalacion)
foreach ($i in 'src','public','scripts','node_modules','instaladores') { Copy-Item (Join-Path $raiz $i) $stage -Recurse }
foreach ($f in 'package.json','package-lock.json','.env.example','LEEME.txt','README.md') {
  Copy-Item (Join-Path $raiz $f) $stage
}
Get-ChildItem (Join-Path $stage 'instaladores') -Filter *.msi -ErrorAction SilentlyContinue | Remove-Item

$pay = Join-Path $tmp 'payload.zip'
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $pay
Copy-Item (Join-Path $PSScriptRoot 'instalar.ps1') $tmp
# instalar.ps1 tiene que estar en UTF-8 CON marca (BOM): sin ella Windows PowerShell 5.1 lo lee como ANSI y deforma las tildes.
# Algunos editores la sacan al guardar; aca se vuelve a poner si falta.
$ins = Join-Path $tmp 'instalar.ps1'
$bytes = [IO.File]::ReadAllBytes($ins)
if (-not ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)) {
  [IO.File]::WriteAllText($ins, [IO.File]::ReadAllText($ins, [Text.Encoding]::UTF8), (New-Object Text.UTF8Encoding $true))
  Write-Host 'instalar.ps1 no tenia BOM: se agrego.'
}

$exe = Join-Path $raiz 'setup.exe'
if (Test-Path $exe) { Remove-Item $exe }
$sed = @"
[Version]
Class=IEXPRESS
SEDVersion=3
[Options]
PackagePurpose=InstallApp
ShowInstallProgramWindow=0
HideExtractAnimation=1
UseLongFileName=1
InsideCompressed=0
CAB_FixedSize=0
CAB_ResvCodeSigning=0
RebootMode=N
InstallPrompt=
DisplayLicense=
FinishMessage=
TargetName=$exe
FriendlyName=Stock Droguerias - Instalador
AppLaunched=powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File instalar.ps1
PostInstallCmd=<None>
AdminQuietInstCmd=
UserQuietInstCmd=
SourceFiles=SourceFiles
[Strings]
[SourceFiles]
SourceFiles0=$tmp\
[SourceFiles0]
%FILE0%=
%FILE1%=
[Strings]
FILE0="instalar.ps1"
FILE1="payload.zip"
"@
# El bloque [Strings] duplicado de arriba se descarta: IExpress usa el ultimo
$sed = $sed -replace "(?s)\[Strings\]\r?\n\[SourceFiles\]", "[SourceFiles]"
$sedPath = Join-Path $tmp 'setup.sed'
Set-Content $sedPath $sed -Encoding ASCII
Start-Process iexpress.exe -ArgumentList '/N','/Q',$sedPath -Wait
if (-not (Test-Path $exe)) { throw 'IExpress no genero setup.exe' }
Get-Item $exe | Select-Object FullName, @{n='MB';e={[math]::Round($_.Length/1MB,1)}}
