# Instalador grafico de Stock Droguerias (lo lanza setup.exe).
#   Servidor: copia el programa, instala Node.js si falta, carga las claves en el .env,
#             abre el firewall y deja el arranque automatico con Windows.
#   Cliente : busca el servidor en la red y deja el icono en el escritorio.
param([string]$Modo = '', [string]$Captura = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class DpiAw { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
[void][DpiAw]::SetProcessDPIAware()
[System.Windows.Forms.Application]::EnableVisualStyles()

$DESTINO_DEFECTO = 'C:\StockDrogueria'
$PUERTO = 3000
$NODE_URL = 'https://nodejs.org/dist/v24.21.0/node-v24.21.0-x64.msi'
$NODE_SHA = 'BB0EAEE134F9357F22AEA915EE793343E627AEFC1E66488164BAC6915BCE2CAC'

# ---------- estilo ----------
$cHeader = [Drawing.Color]::FromArgb(15, 23, 42)       # slate-900
$cAccent = [Drawing.Color]::FromArgb(79, 70, 229)        # indigo-600
$cSuave  = [Drawing.Color]::FromArgb(238, 242, 255)      # indigo-50
$cBorde  = [Drawing.Color]::FromArgb(203, 213, 225)      # slate-300
$cTexto  = [Drawing.Color]::FromArgb(15, 23, 42)         # slate-900
$cGris   = [Drawing.Color]::FromArgb(100, 116, 139)      # slate-500
$cFondo  = [Drawing.Color]::FromArgb(248, 250, 252)      # slate-50
$fNormal = New-Object Drawing.Font('Segoe UI', 10)
$fChica  = New-Object Drawing.Font('Segoe UI', 9)
$fTitulo = New-Object Drawing.Font('Segoe UI Semibold', 16)
$fGrande = New-Object Drawing.Font('Segoe UI Semibold', 11)

function Nuevo-Label($texto, $x, $y, $w, $h, $fuente = $fNormal, $color = $cTexto) {
  $l = New-Object Windows.Forms.Label
  $l.Text = $texto; $l.Location = New-Object Drawing.Point($x, $y); $l.Size = New-Object Drawing.Size($w, $h)
  $l.Font = $fuente; $l.ForeColor = $color; $l.BackColor = [Drawing.Color]::Transparent
  $l
}
function Nuevo-Texto($x, $y, $w, [switch]$Clave) {
  $t = New-Object Windows.Forms.TextBox
  $t.Location = New-Object Drawing.Point($x, $y); $t.Size = New-Object Drawing.Size($w, 28)
  $t.Font = $fNormal; $t.UseSystemPasswordChar = [bool]$Clave
  $t
}
function Nuevo-Boton($texto, $x, $y, $w, [switch]$Principal) {
  $b = New-Object Windows.Forms.Button
  $b.Text = $texto; $b.Location = New-Object Drawing.Point($x, $y); $b.Size = New-Object Drawing.Size($w, 34)
  $b.Font = $fNormal; $b.FlatStyle = 'Flat'; $b.Cursor = 'Hand'
  if ($Principal) { $b.BackColor = $cAccent; $b.ForeColor = [Drawing.Color]::White; $b.FlatAppearance.BorderSize = 0 }
  else { $b.BackColor = [Drawing.Color]::FromArgb(255,255,255); $b.ForeColor = $cTexto; $b.FlatAppearance.BorderColor = $cBorde }
  $b
}
function Es-Admin {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}
function Pump { [Windows.Forms.Application]::DoEvents() }

# ---------- ventana ----------
$form = New-Object Windows.Forms.Form
$form.Text = 'Stock Droguerías - Instalador'
$form.ClientSize = New-Object Drawing.Size(760, 560)
$form.StartPosition = 'CenterScreen'; $form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false; $form.BackColor = $cFondo; $form.Font = $fNormal
$form.AutoScaleDimensions = New-Object Drawing.SizeF(96, 96); $form.AutoScaleMode = 'Dpi'

$cab = New-Object Windows.Forms.Panel
$cab.Dock = 'Top'; $cab.Height = 84; $cab.BackColor = $cHeader
$cab.Controls.Add((Nuevo-Label 'Stock Droguerías' 32 14 500 36 (New-Object Drawing.Font('Segoe UI Semibold', 20)) ([Drawing.Color]::White)))
$cab.Controls.Add((Nuevo-Label 'Consulta de stock en los portales de las droguerías' 34 52 600 22 $fChica ([Drawing.Color]::FromArgb(165, 180, 252))))
$franja = New-Object Windows.Forms.Panel
$franja.Dock = 'Top'; $franja.Height = 4; $franja.BackColor = $cAccent

$pie = New-Object Windows.Forms.Panel
$pie.Dock = 'Bottom'; $pie.Height = 64; $pie.BackColor = [Drawing.Color]::FromArgb(241, 245, 249)
$bAtras = Nuevo-Boton 'Atrás' 380 15 110
$bSig   = Nuevo-Boton 'Siguiente' 500 15 130 -Principal
$bCanc  = Nuevo-Boton 'Cancelar' 640 15 100
$pie.Controls.AddRange(@($bAtras, $bSig, $bCanc))

$cont = New-Object Windows.Forms.Panel
$cont.Dock = 'Fill'
$form.Controls.Add($cont); $form.Controls.Add($pie); $form.Controls.Add($franja); $form.Controls.Add($cab)
$cont.BringToFront()

function Nueva-Pagina { $p = New-Object Windows.Forms.Panel; $p.Dock = 'Fill'; $p.Visible = $false; $p.BackColor = $cFondo; $cont.Controls.Add($p); $p }

# ---- pagina: modo ----
$pModo = Nueva-Pagina
$pModo.Controls.Add((Nuevo-Label '¿Para qué es esta PC?' 36 22 600 36 $fTitulo $cHeader))
function Nueva-Tarjeta($texto, $x, $marcado) {
  $r = New-Object Windows.Forms.RadioButton
  $r.Appearance = 'Button'; $r.FlatStyle = 'Flat'; $r.TextAlign = 'MiddleCenter'; $r.Cursor = 'Hand'
  $r.Location = New-Object Drawing.Point($x, 84); $r.Size = New-Object Drawing.Size(324, 190)
  $r.Font = $fNormal; $r.Text = $texto; $r.Checked = $marcado; $r.ForeColor = $cTexto
  $r.FlatAppearance.BorderSize = 2
  $r.FlatAppearance.BorderColor = $cBorde
  $r.FlatAppearance.CheckedBackColor = $cSuave
  $r.FlatAppearance.MouseOverBackColor = [Drawing.Color]::FromArgb(224, 231, 255)
  $r.Add_CheckedChanged({ param($s) $s.FlatAppearance.BorderColor = $(if ($s.Checked) { $cAccent } else { $cBorde }) })
  if ($marcado) { $r.FlatAppearance.BorderColor = $cAccent }
  $r
}
$rServidor = Nueva-Tarjeta "SERVIDOR`r`n`r`nLa PC que corre el programa.`r`nUna sola por empresa.`r`n`r`nInstala todo y arranca con Windows." 36 $true
$rCliente  = Nueva-Tarjeta "CLIENTE`r`n`r`nCualquier otra PC de la empresa.`r`n`r`nNo instala nada: busca el servidor`r`ny deja el icono en el escritorio." 380 $false
$pModo.Controls.AddRange(@($rServidor, $rCliente))
$pModo.Controls.Add((Nuevo-Label 'Si ya instalaste el servidor en otra PC, elegí Cliente.' 36 296 600 22 $fChica $cGris))

# ---- pagina: carpeta ----
$pCarpeta = Nueva-Pagina
$pCarpeta.Controls.Add((Nuevo-Label 'Carpeta de instalación' 36 22 600 36 $fTitulo $cHeader))
$pCarpeta.Controls.Add((Nuevo-Label 'Elegí dónde se instala el servidor. Puede ser otro disco, por ejemplo D:\StockDrogueria.' 36 68 690 24 $fNormal $cTexto))
$tCarpeta = Nuevo-Texto 36 112 560; $tCarpeta.Text = $DESTINO_DEFECTO
$bExaminar = Nuevo-Boton 'Examinar...' 608 110 116
$pCarpeta.Controls.AddRange(@($tCarpeta, $bExaminar))
$pCarpeta.Controls.Add((Nuevo-Label 'Si ya había una instalación en esa carpeta, se actualiza sin tocar tu configuración (.env), tus sesiones guardadas ni los perfiles.' 36 160 690 48 $fChica $cGris))
$bExaminar.Add_Click({
  $d = New-Object Windows.Forms.FolderBrowserDialog
  $d.Description = 'Elegí la carpeta donde instalar'
  if ($d.ShowDialog() -eq 'OK') { $tCarpeta.Text = Join-Path $d.SelectedPath 'StockDrogueria' }
})

# ---- pagina: claves ----
$pClaves = Nueva-Pagina
$pClaves.Controls.Add((Nuevo-Label 'Usuarios y claves' 36 22 600 36 $fTitulo $cHeader))
$pClaves.Controls.Add((Nuevo-Label 'Cargá las credenciales de tu empresa en cada droguería. Se guardan solo en el archivo .env de esta PC.' 36 64 690 24 $fChica $cGris))
$pClaves.Controls.Add((Nuevo-Label 'Usuario' 214 98 200 20 $fChica $cGris))
$pClaves.Controls.Add((Nuevo-Label 'Clave' 450 98 200 20 $fChica $cGris))
$campos = @{}
$y = 122
foreach ($d in @(@('suizo', 'Suizo Argentina'), @('asoprofarma', 'Asoprofarma'), @('delsud', 'Droguería del Sud'))) {
  $pClaves.Controls.Add((Nuevo-Label $d[1] 36 ($y + 3) 170 24 $fGrande $cTexto))
  $u = Nuevo-Texto 212 $y 220; $c = Nuevo-Texto 448 $y 240 -Clave
  $pClaves.Controls.AddRange(@($u, $c)); $campos[$d[0]] = @($u, $c); $y += 42
}
$pClaves.Controls.Add((Nuevo-Label 'Del Sud: número de cliente y clave de la API (sin @). Asoprofarma: opcional, se inicia sesión a mano.' 212 ($y - 20) 520 18 $fChica $cGris))
$sep = New-Object Windows.Forms.Panel; $sep.Location = New-Object Drawing.Point(36, ($y + 6)); $sep.Size = New-Object Drawing.Size(688, 1); $sep.BackColor = [Drawing.Color]::FromArgb(203, 213, 225)
$pClaves.Controls.Add($sep)
$y += 20
$pClaves.Controls.Add((Nuevo-Label 'Clave compartida' 36 ($y + 3) 170 24 $fGrande $cTexto))
$tAccUser = Nuevo-Texto 212 $y 220; $tAccUser.Text = 'stock'
$tAccClave = Nuevo-Texto 448 $y 240 -Clave
$pClaves.Controls.AddRange(@($tAccUser, $tAccClave))
$pClaves.Controls.Add((Nuevo-Label 'Opcional: si la completás, todas las PCs deben escribirla para abrir la página (incluso para ver el stock). Dejala vacía para que el stock se vea libre.' 36 ($y + 36) 690 36 $fChica $cGris))
$cMostrar = New-Object Windows.Forms.CheckBox
$cMostrar.Text = 'Mostrar las claves'; $cMostrar.Location = New-Object Drawing.Point(36, ($y + 70)); $cMostrar.Size = New-Object Drawing.Size(240, 26); $cMostrar.Font = $fChica
$cMostrar.Add_CheckedChanged({
  foreach ($k in $campos.Keys) { $campos[$k][1].UseSystemPasswordChar = -not $cMostrar.Checked }
  $tAccClave.UseSystemPasswordChar = -not $cMostrar.Checked
})
$pClaves.Controls.Add($cMostrar)
$pClaves.Controls.Add((Nuevo-Label 'Podés dejar campos vacíos y completarlos después editando el archivo .env de la carpeta de instalación.' 36 ($y + 100) 690 22 $fChica $cGris))

# ---- pagina: administrador ----
$pAdmin = Nueva-Pagina
$pAdmin.Controls.Add((Nuevo-Label 'Administrador del sistema' 36 22 600 36 $fTitulo $cHeader))
$pAdmin.Controls.Add((Nuevo-Label 'Creá el usuario administrador. Con él vas a entrar a la página para administrar los usuarios, la lista de productos y los permisos.' 36 64 690 44 $fNormal $cTexto))
$pAdmin.Controls.Add((Nuevo-Label 'Usuario' 36 125 170 24 $fGrande $cTexto))
$pAdmin.Controls.Add((Nuevo-Label 'Clave (4 números)' 36 167 170 24 $fGrande $cTexto))
$pAdmin.Controls.Add((Nuevo-Label 'Repetir la clave' 36 209 170 24 $fGrande $cTexto))
$tAdmUser = Nuevo-Texto 212 122 260; $tAdmUser.Text = 'admin'
$tAdmClave = Nuevo-Texto 212 164 260 -Clave
$tAdmClave2 = Nuevo-Texto 212 206 260 -Clave
$tAdmClave.MaxLength = 4; $tAdmClave2.MaxLength = 4
$pAdmin.Controls.AddRange(@($tAdmUser, $tAdmClave, $tAdmClave2))
$cMostrarAdm = New-Object Windows.Forms.CheckBox
$cMostrarAdm.Text = 'Mostrar la clave'; $cMostrarAdm.Location = New-Object Drawing.Point(212, 244); $cMostrarAdm.Size = New-Object Drawing.Size(240, 26); $cMostrarAdm.Font = $fChica
$cMostrarAdm.Add_CheckedChanged({ $tAdmClave.UseSystemPasswordChar = -not $cMostrarAdm.Checked; $tAdmClave2.UseSystemPasswordChar = -not $cMostrarAdm.Checked })
$pAdmin.Controls.Add($cMostrarAdm)
$notaAdm = Nuevo-Label 'Usuario: 3 a 30 letras minúsculas, números, punto, guion o guion bajo. Clave: exactamente 4 números.' 36 286 690 22 $fChica $cGris
$pAdmin.Controls.Add($notaAdm)
$pAdmin.Controls.Add((Nuevo-Label 'Al entrar vas a ver una pestaña Usuarios para crear encargados (usan la lista de faltas) y usuarios comunes (solo miran el stock). Ver el stock no necesita usuario.' 36 316 690 44 $fChica $cGris))

# ---- pagina: progreso ----
$pProg = Nueva-Pagina
$tituloProg = Nuevo-Label 'Instalando...' 36 22 600 36 $fTitulo $cHeader
$pProg.Controls.Add($tituloProg)
$barra = New-Object Windows.Forms.ProgressBar
$barra.Location = New-Object Drawing.Point(36, 72); $barra.Size = New-Object Drawing.Size(688, 20); $barra.Minimum = 0; $barra.Maximum = 100
$log = New-Object Windows.Forms.TextBox
$log.Multiline = $true; $log.ReadOnly = $true; $log.ScrollBars = 'Vertical'; $log.BackColor = [Drawing.Color]::FromArgb(248, 250, 252)
$log.Font = New-Object Drawing.Font('Consolas', 9.5); $log.Location = New-Object Drawing.Point(36, 106); $log.Size = New-Object Drawing.Size(688, 262)
$pProg.Controls.AddRange(@($barra, $log))

# ---- pagina: cliente ----
$pCli = Nueva-Pagina
$pCli.Controls.Add((Nuevo-Label 'Conectar con el servidor' 36 22 600 36 $fTitulo $cHeader))
$pCli.Controls.Add((Nuevo-Label 'Buscamos en tu red la PC que tiene el servidor. Si la encuentra, solo tenés que continuar.' 36 68 690 24 $fNormal $cTexto))
$cDir = New-Object Windows.Forms.ComboBox
$cDir.Location = New-Object Drawing.Point(36, 116); $cDir.Size = New-Object Drawing.Size(450, 28); $cDir.Font = $fNormal; $cDir.DropDownStyle = 'DropDown'
$bBuscar = Nuevo-Boton 'Buscar en la red' 500 113 160
$estadoCli = Nuevo-Label '' 36 160 690 48 $fNormal $cGris
$pCli.Controls.AddRange(@($cDir, $bBuscar, $estadoCli))
$pCli.Controls.Add((Nuevo-Label 'También podés escribir la dirección a mano, por ejemplo 192.168.1.10 o el nombre de la PC servidor.' 36 220 690 40 $fChica $cGris))

# ---- pagina: final ----
$pFin = Nueva-Pagina
$tituloFin = Nuevo-Label '¡Listo!' 36 22 600 36 $fTitulo $cAccent
$textoFin = Nuevo-Label '' 36 76 690 220 $fNormal $cTexto
$bAbrir = Nuevo-Boton 'Abrir la página' 36 300 180 -Principal
$bAbrir.Visible = $false
$pFin.Controls.AddRange(@($tituloFin, $textoFin, $bAbrir))
$script:urlFinal = ''
$bAbrir.Add_Click({ if ($script:urlFinal) { Start-Process $script:urlFinal } })

# ---------- logica de red ----------
function Buscar-Servidor {
  $cfg = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1
  if (-not $cfg) { return @() }
  $ip = $cfg.IPv4Address.IPAddress
  $base = $ip.Substring(0, $ip.LastIndexOf('.') + 1)
  $t = 1..254 | ForEach-Object { $c = New-Object Net.Sockets.TcpClient; [pscustomobject]@{ ip = "$base$_"; c = $c; t = $c.ConnectAsync("$base$_", $PUERTO) } }
  for ($i = 0; $i -lt 22; $i++) { Pump; Start-Sleep -Milliseconds 100 }
  $hall = @($t | Where-Object { $_.t.Status -eq 'RanToCompletion' -and $_.c.Connected } | ForEach-Object { $_.ip })
  $t | ForEach-Object { $_.c.Dispose() }
  $hall
}
function Buscar-Y-Mostrar {
  $bBuscar.Enabled = $false; $bSig.Enabled = $false
  $estadoCli.ForeColor = $cGris; $estadoCli.Text = 'Buscando el servidor en la red...'
  $hall = @(Buscar-Servidor)
  $cDir.Items.Clear()
  if ($hall.Count -ge 1) {
    $hall | ForEach-Object { [void]$cDir.Items.Add($_) }
    $cDir.SelectedIndex = 0
    $estadoCli.ForeColor = $cAccent
    $estadoCli.Text = $(if ($hall.Count -eq 1) { "Servidor encontrado: $($hall[0])" } else { "Se encontraron $($hall.Count) equipos. Elegí el servidor de la lista." })
  } else {
    $estadoCli.ForeColor = [Drawing.Color]::FromArgb(220, 38, 38)
    $estadoCli.Text = "No se encontró el servidor. Revisá que esté encendido y en la misma red, o escribí su dirección."
  }
  $bBuscar.Enabled = $true; $bSig.Enabled = $true
}
$bBuscar.Add_Click({ Buscar-Y-Mostrar })

function Normalizar-Direccion([string]$d) {
  $d = $d.Trim()
  if ($d -eq '') { $d = 'localhost' }
  if ($d -notmatch '^(?i)https?://') { $d = "http://$d" }
  if ($d -notmatch ':\d+$') { $d = "${d}:$PUERTO" }
  $d
}

# ---------- instalacion del servidor ----------
function Paso([int]$n, [string]$t) { $script:ultimoPaso = $t; $barra.Value = [Math]::Min(100, $n); $log.AppendText("$t`r`n"); Pump }

# Guarda el detalle de un error (paso, linea y pila) en %TEMP%\stock-instalacion.log y devuelve un resumen para mostrar.
function Registrar-Error($e) {
  $linea = "$($e.InvocationInfo.Line)".Trim()
  $donde = "paso: $script:ultimoPaso | linea $($e.InvocationInfo.ScriptLineNumber): $linea"
  $ruta = Join-Path $env:TEMP 'stock-instalacion.log'
  try { Add-Content -LiteralPath $ruta -Encoding UTF8 -Value "[$(Get-Date -Format s)] $($e.Exception.Message)`r`n  $donde`r`n$("$($e.ScriptStackTrace)")`r`n" } catch { $ruta = '' }
  [pscustomobject]@{ Donde = $donde; Archivo = $ruta }
}

function Valor-Env([string]$v) {
  if ($v -match '[#\s''"`]') {
    if ($v -notmatch '"') { return "`"$v`"" }
    if ($v -notmatch "'") { return "'$v'" }
  }
  $v
}
function Set-Env($lineas, [string]$k, [string]$v) {
  $nuevo = "$k=$(Valor-Env $v)"
  for ($i = 0; $i -lt $lineas.Count; $i++) {
    if ($lineas[$i] -match ('^' + [regex]::Escape($k) + '=')) { $lineas[$i] = $nuevo; return }
  }
  $lineas.Add($nuevo)
}

function Instalar-Servidor([string]$dest, [string]$admUsuario, [string]$admClave) {
  Paso 3 "Instalando en $dest"
  New-Item -ItemType Directory -Force $dest | Out-Null
  Paso 8 'Copiando archivos del programa...'
  Expand-Archive -LiteralPath (Join-Path $PSScriptRoot 'payload.zip') -DestinationPath $dest -Force

  # Node.js
  Paso 30 'Verificando Node.js...'
  $nodeExe = (Get-Command node -ErrorAction SilentlyContinue).Source
  if (-not $nodeExe -and (Test-Path "$env:ProgramFiles\nodejs\node.exe")) { $nodeExe = "$env:ProgramFiles\nodejs\node.exe" }
  if ($nodeExe) { Paso 45 "Node.js ya instalado: $(& $nodeExe -v)" }
  else {
    $msi = Get-ChildItem (Join-Path $dest 'instaladores') -Filter 'node-*.msi' -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $msi) {
      Paso 33 'Descargando Node.js desde nodejs.org (32 MB)...'
      New-Item -ItemType Directory -Force (Join-Path $dest 'instaladores') | Out-Null
      $archivo = Join-Path $dest 'instaladores\node-v24.21.0-x64.msi'
      $job = Start-Job { param($u, $f) [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $ProgressPreference = 'SilentlyContinue'; Invoke-WebRequest $u -OutFile $f -UseBasicParsing } -ArgumentList $NODE_URL, $archivo
      while ($job.State -eq 'Running') { Pump; Start-Sleep -Milliseconds 150 }
      try { Receive-Job $job -ErrorAction Stop | Out-Null } catch { throw "No se pudo descargar Node.js: $($_.Exception.Message)" } finally { Remove-Job $job -Force }
      if ((Get-FileHash $archivo -Algorithm SHA256).Hash -ne $NODE_SHA) { Remove-Item $archivo -Force; throw 'La descarga de Node.js no coincide con el SHA-256 esperado.' }
      $msi = Get-Item $archivo
    }
    Paso 40 'Instalando Node.js, puede tardar un minuto...'
    $p = Start-Process msiexec.exe -ArgumentList '/i', "`"$($msi.FullName)`"", '/qn', '/norestart' -PassThru
    $null = $p.Handle   # evita el ExitCode vacio de Start-Process -PassThru
    while (-not $p.HasExited) { Pump; Start-Sleep -Milliseconds 200 }
    $p.WaitForExit()
    if ($p.ExitCode -notin 0, 3010) { throw "La instalacion de Node.js fallo (codigo $($p.ExitCode))." }
    Paso 55 'Node.js instalado.'
    $nodeExe = "$env:ProgramFiles\nodejs\node.exe" # recien instalado: el PATH de esta ventana todavia no lo conoce
  }

  # .env
  Paso 62 'Guardando la configuración (.env)...'
  $envPath = Join-Path $dest '.env'
  if (-not (Test-Path $envPath)) { Copy-Item (Join-Path $dest '.env.example') $envPath }
  $lineas = New-Object 'System.Collections.Generic.List[string]'
  $lineas.AddRange([string[]][IO.File]::ReadAllLines($envPath))
  $mapa = @{ suizo = 'SUIZO'; asoprofarma = 'ASOPROFARMA'; delsud = 'DELSUD' }
  foreach ($k in $mapa.Keys) {
    if ($campos[$k][0].Text.Trim()) { Set-Env $lineas "$($mapa[$k])_USER" $campos[$k][0].Text.Trim() }
    if ($campos[$k][1].Text) { Set-Env $lineas "$($mapa[$k])_PASS" $campos[$k][1].Text }
  }
  if ($tAccUser.Text.Trim()) { Set-Env $lineas 'ACCESO_USUARIO' $tAccUser.Text.Trim() }
  if ($tAccClave.Text) { Set-Env $lineas 'ACCESO_CLAVE' $tAccClave.Text }
  [IO.File]::WriteAllLines($envPath, $lineas, (New-Object Text.UTF8Encoding $false))

  # Administrador: lo crea un script que guarda SOLO el hash de la clave (la clave no se escribe en el .env).
  if ($admClave) {
    Paso 66 'Creando el usuario administrador...'
    $env:ADMIN_USUARIO = $admUsuario; $env:ADMIN_CLAVE = $admClave
    $antes = $ErrorActionPreference; $ErrorActionPreference = 'Continue'   # un aviso de node por stderr no debe cortar la instalacion
    Push-Location $dest
    try {
      # Se llama a node directamente y no con Start-Process: asi $LASTEXITCODE es confiable (Start-Process -PassThru
      # puede devolver el codigo de salida vacio). El texto se arma como cadena para no llamar .Trim() sobre un valor vacio.
      $textoAdmin = "$(& $nodeExe 'src\crear-admin.js' 2>&1 | Out-String)".Trim()
      $codigoAdmin = $LASTEXITCODE
    } finally {
      Pop-Location
      $ErrorActionPreference = $antes
      Remove-Item Env:\ADMIN_USUARIO, Env:\ADMIN_CLAVE -ErrorAction SilentlyContinue
    }
    if ($codigoAdmin -ne 0) { throw "No se pudo crear el administrador (codigo $codigoAdmin). $textoAdmin" }
    if ($textoAdmin) { Paso 68 $textoAdmin }
  }

  # Firewall
  Paso 70 "Abriendo el puerto $PUERTO en el firewall (redes privadas y de dominio)..."
  & netsh advfirewall firewall delete rule name="Stock Droguerias" | Out-Null
  & netsh advfirewall firewall add rule name="Stock Droguerias" dir=in action=allow protocol=TCP localport=$PUERTO profile=private,domain | Out-Null

  # Inicio automatico
  Paso 78 'Configurando el inicio automático con Windows...'
  $vbs = Join-Path $dest 'scripts\servidor-oculto.vbs'
  Unregister-ScheduledTask -TaskName 'Stock Droguerias' -Confirm:$false -ErrorAction SilentlyContinue
  $accion = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`""
  $disp = New-ScheduledTaskTrigger -AtStartup
  $prin = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  $conf = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
  Register-ScheduledTask -TaskName 'Stock Droguerias' -Action $accion -Trigger $disp -Principal $prin -Settings $conf | Out-Null

  # Direccion para los clientes
  Paso 86 'Preparando la dirección del servidor...'
  $ip = $null
  try { $ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4Address.IPAddress } catch {}
  if (-not $ip) { $ip = $env:COMPUTERNAME }

  # Arranque
  Paso 92 'Iniciando el servidor...'
  Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$env:ProgramFiles\nodejs\*" } | ForEach-Object { try { if ((Get-CimInstance Win32_Process -Filter "ProcessId=$($_.Id)").CommandLine -like "*server.js*") { $_ | Stop-Process -Force } } catch {} }
  Start-ScheduledTask -TaskName 'Stock Droguerias'
  $arriba = $false
  for ($i = 0; $i -lt 40 -and -not $arriba; $i++) {
    Pump; Start-Sleep -Milliseconds 250
    try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1', $PUERTO); $arriba = $c.Connected; $c.Dispose() } catch {}
  }
  Paso 100 $(if ($arriba) { 'Servidor funcionando.' } else { 'El servidor todavía no responde; revisá servidor.log en la carpeta de instalación.' })
  [pscustomobject]@{ Url = "http://${ip}:$PUERTO"; Arriba = $arriba; Carpeta = $dest }
}

function Crear-Acceso([string]$url) {
  $esc = [Environment]::GetFolderPath('Desktop')
  [IO.File]::WriteAllText((Join-Path $esc 'Stock Droguerias.url'), "[InternetShortcut]`r`nURL=$url`r`n", [Text.Encoding]::ASCII)
}

# ---------- navegacion ----------
$paginas = @{ modo = $pModo; carpeta = $pCarpeta; claves = $pClaves; admin = $pAdmin; prog = $pProg; cliente = $pCli; fin = $pFin }
$script:ruta = @('modo'); $script:pos = 0; $script:ocupado = $false; $script:cerrarAlFinal = $false

function Mostrar {
  $k = $script:ruta[$script:pos]
  foreach ($n in $paginas.Keys) { $paginas[$n].Visible = ($n -eq $k) }
  $bAtras.Enabled = ($script:pos -gt 0) -and ($k -ne 'prog') -and ($k -ne 'fin') -and -not ($Modo -and $script:pos -le 1)
  $bAtras.Visible = $k -ne 'fin'
  $bCanc.Visible = $k -ne 'fin'
  $bSig.Text = switch ($k) { 'admin' { 'Instalar' } 'cliente' { 'Crear acceso' } 'fin' { 'Finalizar' } 'prog' { 'Instalando...' } default { 'Siguiente' } }
  $bSig.Enabled = $k -ne 'prog'
  $bSig.Location = $(if ($k -eq 'fin') { New-Object Drawing.Point(610, 15) } else { New-Object Drawing.Point(500, 15) })
}

function Ruta-Servidor { @('modo', 'carpeta', 'claves', 'admin', 'prog', 'fin') }
function Ruta-Cliente  { @('modo', 'cliente', 'fin') }

$bAtras.Add_Click({ if ($script:pos -gt 0) { $script:pos--; Mostrar } })
$bCanc.Add_Click({ if ($script:ocupado) { return }; $form.Close() })
$form.Add_FormClosing({ param($s, $e) if ($script:ocupado) { $e.Cancel = $true } })

$bSig.Add_Click({
  $k = $script:ruta[$script:pos]
  switch ($k) {
    'modo' {
      if ($rServidor.Checked) {
        if (-not (Es-Admin)) {
          $form.Hide()
          try {
            Start-Process powershell.exe -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', "`"$PSCommandPath`"", '-Modo', 'servidor' -Verb RunAs -Wait
            $form.Close()
          } catch {
            $form.Show()
            [void][Windows.Forms.MessageBox]::Show('Para instalar el servidor se necesitan permisos de administrador.', 'Stock Droguerías', 'OK', 'Information')
          }
          return
        }
        $script:ruta = Ruta-Servidor
      } else {
        $script:ruta = Ruta-Cliente
      }
      $script:pos = 1; Mostrar
      if ($script:ruta[1] -eq 'cliente') { Buscar-Y-Mostrar }
    }
    'carpeta' {
      $d = $tCarpeta.Text.Trim().Trim('"')
      $q = try { Split-Path $d -Qualifier -ErrorAction Stop } catch { '' }
      if (-not $d -or -not $q -or -not (Test-Path "$q\")) {
        [void][Windows.Forms.MessageBox]::Show('Escribí una ruta válida con letra de disco, por ejemplo D:\StockDrogueria.', 'Stock Droguerías', 'OK', 'Warning'); return
      }
      $tCarpeta.Text = $d; $script:pos++; Mostrar
    }
    'claves' { $script:pos++; Mostrar }
    'admin' {
      # Actualizacion sobre una instalacion que ya tiene usuarios: se conservan (no se crea otro administrador).
      $yaHay = Test-Path (Join-Path $tCarpeta.Text 'datos\usuarios.json')
      $admUser = $tAdmUser.Text.Trim().ToLower()
      $quiereCrear = -not $yaHay
      if ($yaHay -and ($tAdmClave.Text -or $tAdmClave2.Text)) {
        [void][Windows.Forms.MessageBox]::Show('En esa carpeta ya hay usuarios creados: se conservan tal cual. Para cambiar una clave, entrá a la página como administrador (pestaña Usuarios).', 'Stock Droguerías', 'OK', 'Information')
      }
      if ($quiereCrear) {
        $problema = $null
        if ($admUser -notmatch '^[a-z0-9._-]{3,30}$') { $problema = 'El usuario debe tener entre 3 y 30 letras minúsculas, números, punto, guion o guion bajo.' }
        elseif ($tAdmClave.Text -notmatch '^\d{4}$') { $problema = 'La clave debe ser de 4 números (solo dígitos).' }
        elseif ($tAdmClave.Text -ne $tAdmClave2.Text) { $problema = 'Las dos claves no coinciden.' }
        if ($problema) { [void][Windows.Forms.MessageBox]::Show($problema, 'Stock Droguerías', 'OK', 'Warning'); return }
      }
      $admClave = $(if ($quiereCrear) { $tAdmClave.Text } else { '' })
      $script:pos++; Mostrar
      $script:ocupado = $true; $bAtras.Enabled = $false; $bCanc.Enabled = $false
      try {
        $res = Instalar-Servidor $tCarpeta.Text $admUser $admClave
        $script:urlFinal = $res.Url
        $tituloFin.Text = '¡Listo!'; $tituloFin.ForeColor = $cAccent
        $textoFin.Text = "El servidor quedó instalado en
$($res.Carpeta)

Dirección del servidor:
$($res.Url)

$(if ($admClave) { "Administrador: $admUser (entrá con ese usuario para crear a los demás desde la pestaña Usuarios)." } else { 'Se conservaron los usuarios que ya existían.' })

Arranca solo al prender esta PC.
En las demás PCs de la empresa ejecutá este instalador y elegí CLIENTE.

Recomendado: reservá esta IP fija en el router para que no cambie."
        if (-not $res.Arriba) { $textoFin.Text += "

Aviso: el servidor no respondió todavía. Revisá servidor.log en la carpeta de instalación." }
        $bAbrir.Visible = $true
      } catch {
        $err = Registrar-Error $_
        $log.AppendText("`r`nERROR: $($_.Exception.Message)`r`n$($err.Donde)`r`n")
        $tituloFin.Text = 'No se pudo instalar'; $tituloFin.ForeColor = [Drawing.Color]::FromArgb(220, 38, 38)
        $textoFin.Text = "Ocurrió un error durante la instalación:`r`n`r`n$($_.Exception.Message)`r`n`r`n$($err.Donde)$(if ($err.Archivo) { "`r`n`r`nDetalle guardado en: $($err.Archivo)" })"
        $bAbrir.Visible = $false
      }
      $script:ocupado = $false; $bCanc.Enabled = $true
      $script:pos++; Mostrar
    }
    'cliente' {
      $url = Normalizar-Direccion $cDir.Text
      try {
        Crear-Acceso $url
        $script:urlFinal = $url
        $tituloFin.Text = '¡Listo!'; $tituloFin.ForeColor = $cAccent
        $textoFin.Text = "Se creó el icono ""Stock Droguerias"" en el escritorio.

Abre:
$url

Ver el stock es libre. Para usar la lista de faltas, ingresá con tu usuario (te lo crea el administrador)."
        $bAbrir.Visible = $true
      } catch {
        $tituloFin.Text = 'No se pudo crear el icono'; $tituloFin.ForeColor = [Drawing.Color]::FromArgb(220, 38, 38)
        $textoFin.Text = $_.Exception.Message; $bAbrir.Visible = $false
      }
      $script:pos++; Mostrar
    }
    'fin' { $form.Close() }
  }
})

# ---------- arranque ----------
if ($Modo -eq 'servidor') { $script:ruta = Ruta-Servidor; $script:pos = 1 }
elseif ($Modo -eq 'cliente') { $script:ruta = Ruta-Cliente; $script:pos = 1 }

if ($Captura) {
  # Modo de prueba: guarda una imagen de cada pagina y sale.
  New-Item -ItemType Directory -Force $Captura | Out-Null
  $form.Show(); Pump
  $script:ruta = @('modo', 'carpeta', 'claves', 'admin', 'prog', 'cliente', 'fin')
  $cDir.Items.Add('192.168.1.25') | Out-Null; $cDir.SelectedIndex = 0
  $estadoCli.ForeColor = $cAccent; $estadoCli.Text = 'Servidor encontrado: 192.168.1.25'
  $log.Text = "Instalando en D:\StockDrogueria
Copiando archivos del programa...
Node.js ya instalado: v24.21.0
Guardando la configuración (.env)...
"; $barra.Value = 62
  $textoFin.Text = "El servidor quedó instalado en
D:\StockDrogueria

Dirección del servidor:
http://192.168.1.25:3000

Arranca solo al prender esta PC."; $bAbrir.Visible = $true
  for ($i = 0; $i -lt $script:ruta.Count; $i++) {
    $script:pos = $i; Mostrar; Pump
    $bmp = New-Object Drawing.Bitmap($form.Width, $form.Height)
    $form.DrawToBitmap($bmp, (New-Object Drawing.Rectangle(0, 0, $form.Width, $form.Height)))
    $bmp.Save((Join-Path $Captura "$($script:ruta[$i]).png")); $bmp.Dispose()
  }
  $form.Close(); return
}

Mostrar
[void]$form.ShowDialog()
