# Shinka intera su questo PC Windows (ADR 0070): il centro con la Home, il gateway con il vault, e il
# nodo di questo PC, già collegato. Prende la copia pubblica con la sua storia, come il fork per
# Docker (ADR 0059): l'installazione ha il suo progetto Shinka e riceve le versioni nuove
# dall'originale. Tutto gira con l'utente di Windows e parte all'accesso.
#
#   irm https://raw.githubusercontent.com/DarxKey/Shinka/main/installazione/windows/installa.ps1 | iex
#
# Arriva con `irm … | iex`: tutto sta in una funzione, e un errore la chiude con return, non con
# exit, che chiuderebbe la finestra di PowerShell. Scritto per Windows PowerShell 5.1. Si può
# rilanciare: dati, identità e versioni in funzione restano.
#
# Variabili che si possono dare prima del comando:
#   $env:SHINKA_CARTELLA    dove sta tutto (predefinita: ~\Shinka)
#   $env:SHINKA_ORIGINALE   la copia da cui prendere Shinka (predefinita: https://github.com/DarxKey/Shinka.git)
#   $env:SHINKA_PORTA       la porta del centro; il gateway usa la successiva, l'anteprima quella dopo (7850)
#   $env:SHINKA_ASCOLTO     0.0.0.0 per raggiungerla dagli altri dispositivi della rete, 127.0.0.1 solo da qui
#   $env:SHINKA_NOME        il nome di questo PC tra gli ambienti (predefinito: il nome del computer)
#   $env:SHINKA_SENZA_ESECUZIONE_AUTOMATICA  1 per non farla partire a ogni accesso (per le prove)

function Installa-Shinka {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'

  function Fallisci([string] $testo) {
    Write-Host ''
    Write-Host "Shinka non si installa: $testo" -ForegroundColor Red
  }
  function Passo([string] $testo) { Write-Host "· $testo" }
  function Togli([string] $percorso) {
    # rd regge i percorsi lunghi di node_modules meglio di Remove-Item.
    if (Test-Path -LiteralPath $percorso) { & cmd.exe /d /c "rd /s /q `"$percorso`"" | Out-Null }
  }
  function Ricarica-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
  function Con-Winget([string] $comando, [string] $pacchetto, [string] $nome) {
    if (Get-Command $comando -ErrorAction SilentlyContinue) { return $true }
    if (-not (Get-Command winget.exe -ErrorAction SilentlyContinue)) { return $false }
    Passo "Manca $nome`: lo installo con winget (Windows può chiedere il permesso)"
    & winget.exe install --id $pacchetto -e --silent --accept-source-agreements --accept-package-agreements | Out-Host
    Ricarica-Path
    return [bool](Get-Command $comando -ErrorAction SilentlyContinue)
  }

  if ($env:SHINKA_CARTELLA) { $base = $env:SHINKA_CARTELLA } else { $base = Join-Path $HOME 'Shinka' }
  if ($env:SHINKA_ORIGINALE) { $originale = $env:SHINKA_ORIGINALE } else { $originale = 'https://github.com/DarxKey/Shinka.git' }
  if ($env:SHINKA_PORTA) { $porta = [int]$env:SHINKA_PORTA } else { $porta = 7850 }
  if ($env:SHINKA_ASCOLTO) { $ascolto = $env:SHINKA_ASCOLTO } else { $ascolto = '0.0.0.0' }
  if ($env:SHINKA_NOME) { $nome = $env:SHINKA_NOME } else { $nome = $env:COMPUTERNAME }
  $centro = Join-Path $base 'centro'

  Write-Host "Shinka si installa su questo PC, in $base."

  if (-not (Con-Winget 'node.exe' 'OpenJS.NodeJS.LTS' 'Node.js')) { Fallisci 'manca Node.js. Serve la versione 22.18 o più recente: https://nodejs.org. Poi rilancia il comando in una finestra nuova.'; return }
  $node = (Get-Command node.exe).Source
  # Niente virgolette doppie nel codice per node -e: Windows PowerShell 5.1 le toglie passandolo a un programma.
  & $node -e 'const [a,b]=process.versions.node.split(''.'').map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)'
  if ($LASTEXITCODE -ne 0) { Fallisci "Node.js è alla versione $(& $node --version): serve la 22.18 o più recente."; return }
  if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { Fallisci 'manca npm, che arriva con Node.js.'; return }
  if (-not (Con-Winget 'git.exe' 'Git.Git' 'Git')) { Fallisci 'manca Git: https://git-scm.com. Poi rilancia il comando in una finestra nuova.'; return }
  if (-not (Get-Command tar.exe -ErrorAction SilentlyContinue)) { Fallisci 'manca tar.exe, che Windows ha dalla versione 10 1803.'; return }

  New-Item -ItemType Directory -Force -Path $centro | Out-Null
  $repository = Join-Path $centro 'repository.git'
  if (-not (Test-Path -LiteralPath $repository)) {
    Passo "Prendo Shinka con la sua storia da $originale"
    Togli "$repository.nuovo"
    & git.exe clone --quiet --bare $originale "$repository.nuovo"
    if ($LASTEXITCODE -ne 0) { Fallisci "Git non ha preso $originale."; return }
    Move-Item -LiteralPath "$repository.nuovo" -Destination $repository
  }

  $inFunzione = Join-Path $centro 'shinka'
  if (-not (Test-Path -LiteralPath (Join-Path $inFunzione 'versione.json'))) {
    Passo 'Preparo la prima versione: dipendenze e interfaccia, qualche minuto'
    $prima = "$inFunzione.prima"
    Togli $prima
    New-Item -ItemType Directory -Path $prima | Out-Null
    $archivio = Join-Path ([IO.Path]::GetTempPath()) ("shinka-" + [Guid]::NewGuid().ToString('N') + '.tar')
    & git.exe --git-dir=$repository archive --format=tar -o $archivio main
    if ($LASTEXITCODE -ne 0) { Fallisci 'Git non ha estratto la versione.'; return }
    & tar.exe -xf $archivio -C $prima
    Remove-Item -LiteralPath $archivio -Force
    $versione = (& git.exe --git-dir=$repository rev-parse main).Trim()
    Set-Content -LiteralPath (Join-Path $prima 'versione.json') -Encoding ASCII -Value "{`n  `"versione`": `"$versione`",`n  `"preparataIl`": `"$((Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'))`"`n}"
    Push-Location -LiteralPath $prima
    try {
      & npm.cmd ci --no-audit --no-fund --loglevel=error | Out-Host
      if ($LASTEXITCODE -ne 0) { Fallisci "npm non ha installato le dipendenze: guarda l'errore qui sopra."; return }
      & npm.cmd run costruisci | Out-Host
      if ($LASTEXITCODE -ne 0) { Fallisci "l'interfaccia non si è costruita: guarda l'errore qui sopra."; return }
    } finally { Pop-Location }
    Togli $inFunzione
    Move-Item -LiteralPath $prima -Destination $inFunzione
  }
  # Il guardiano sta fuori dalla versione in funzione: un'installazione non lo tocca.
  $guardiano = Join-Path $centro 'guardiano'
  if (-not (Test-Path -LiteralPath (Join-Path $guardiano 'avvio.ts'))) {
    Togli $guardiano
    Copy-Item -Recurse -LiteralPath (Join-Path $inFunzione 'src\guardiano') -Destination $guardiano
  }

  # L'indirizzo con cui gli altri dispositivi della rete raggiungono questo PC.
  $server = 'localhost'
  if ($ascolto -ne '127.0.0.1') {
    $rete = Get-NetIPConfiguration -ErrorAction SilentlyContinue | Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.IPv4Address } | Select-Object -First 1
    if ($rete) { $server = @($rete.IPv4Address)[0].IPAddress }
  }

  Passo 'Preparo il gateway e il nodo di questo PC'
  Push-Location -LiteralPath $inFunzione
  try {
    $uscita = & $node src/centro/installazione-windows.ts --cartella $base --nome $nome --porta $porta --ascolto $ascolto --server $server --originale $originale --node $node
    $riuscito = $LASTEXITCODE -eq 0
  } finally { Pop-Location }
  if (-not $riuscito) { Fallisci 'il gateway e il nodo non si sono preparati: guarda il messaggio qui sopra.'; return }
  $disposto = ($uscita | Select-Object -Last 1) | ConvertFrom-Json
  foreach ($d in @($disposto.dipendenze)) {
    Passo "Installo le dipendenze in $($d.cartella)"
    Push-Location -LiteralPath $d.cartella
    try { & npm.cmd @($d.argomenti) --loglevel=error | Out-Host } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { Fallisci "npm non ha installato le dipendenze: guarda l'errore qui sopra."; return }
  }

  $avvio = Join-Path $base 'avvia-shinka.ps1'
  $icona = Join-Path $base 'nodo\guardiano\icona-windows.ps1'
  $powershell = Join-Path $PSHOME 'powershell.exe'
  $argomentiIcona = "-NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File `"$icona`""
  if ($env:SHINKA_SENZA_ESECUZIONE_AUTOMATICA -ne '1') {
    Passo 'Faccio partire Shinka e il nodo a ogni accesso a Windows'
    $shell = New-Object -ComObject WScript.Shell
    $esecuzione = [Environment]::GetFolderPath('Startup')
    $c = $shell.CreateShortcut((Join-Path $esecuzione 'Shinka.lnk'))
    $c.TargetPath = $powershell
    $c.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$avvio`""
    $c.WorkingDirectory = $base
    $c.WindowStyle = 7
    $c.Description = 'Shinka: la Home e il vault'
    $c.Save()
    # Il collegamento del nodo ha un nome fisso: se c'è già quello di un altro nodo, non si tocca.
    $delNodo = Join-Path $esecuzione 'Shinka nodo.lnk'
    if ((Test-Path -LiteralPath $delNodo) -and ($shell.CreateShortcut($delNodo).Arguments -notlike "*$base*")) {
      Write-Host "  Su questo PC c'è già un altro nodo che parte all'accesso: il nodo di questa installazione lo avvii dall'icona, o dalla pagina Ambienti." -ForegroundColor Yellow
    } else {
      $n = $shell.CreateShortcut($delNodo)
      $n.TargetPath = $powershell
      $n.Arguments = $argomentiIcona
      $n.WorkingDirectory = Join-Path $base 'nodo'
      $n.WindowStyle = 7
      $n.Description = 'Nodo di Shinka'
      $n.Save()
    }
  }

  Passo 'Faccio partire il gateway e il centro'
  & $powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File $avvio
  $indirizzo = "http://127.0.0.1:$porta"
  $pronto = $false
  for ($i = 0; $i -lt 150 -and -not $pronto; $i++) {
    Start-Sleep -Seconds 2
    try { $pronto = (Invoke-WebRequest -UseBasicParsing -Uri "$indirizzo/api/stato" -TimeoutSec 3).StatusCode -eq 200 } catch { $pronto = $false }
  }
  if (-not $pronto) { Fallisci "il centro non risponde. Guarda $(Join-Path $base 'centro\centro.log')."; return }

  Passo 'Faccio partire il nodo, con la sua icona'
  Start-Process -FilePath $powershell -ArgumentList $argomentiIcona -WindowStyle Hidden
  $registroNodo = Join-Path $base 'nodo\nodo.log'
  $collegato = $false
  for ($i = 0; $i -lt 60 -and -not $collegato; $i++) {
    Start-Sleep -Seconds 2
    $collegato = (Test-Path -LiteralPath $registroNodo) -and (@(Get-Content -LiteralPath $registroNodo -Encoding UTF8 -ErrorAction SilentlyContinue | Where-Object { $_ -match 'Collegato:' }).Count -gt 0)
  }

  Write-Host ''
  Write-Host "Shinka è accesa: apri http://localhost:$porta" -ForegroundColor Green
  if ($server -ne 'localhost') { Write-Host "Dagli altri dispositivi della rete: http://$server`:$porta (Windows può chiedere se lasciar passare Node.js: rispondi di sì sulle reti private)." }
  $codice = Join-Path $centro 'dati\primo-avvio.txt'
  if (Test-Path -LiteralPath $codice) {
    Write-Host "Codice di primo avvio: $((Get-Content -LiteralPath $codice -Raw).Trim())"
    Write-Host 'La pagina te lo chiede per scegliere la password; poi ti guida per motore, accessi e vault.'
  }
  if ($collegato) { Write-Host "Il nodo di questo PC, «$nome», è collegato: nella pagina Ambienti lo trovi accanto all'ambiente della Home." }
  else { Write-Host "Il nodo di questo PC non si è ancora collegato: guarda $registroNodo." -ForegroundColor Yellow }
  Write-Host "La pagina del vault è su http://localhost:$($porta + 1)"
  Write-Host 'Le versioni nuove dell''originale arrivano come proposte di sviluppo nella Home.'
}

Installa-Shinka
