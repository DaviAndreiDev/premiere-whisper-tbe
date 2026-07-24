# Instalador da extensao CEP - Whisper Captions para Premiere Pro
# NAO requer Creative Cloud. Basta executar e reiniciar o Premiere.

param(
    [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$extensaoId = "com.whisper.captions"
$extensaoNome = "Whisper Captions"

$cepUserPath   = "$env:APPDATA\Adobe\CEP\extensions\$extensaoId"
$cepSystemPath = "${env:ProgramFiles}\Common Files\Adobe\CEP\extensions\$extensaoId"
$cepSysX86Path = "${env:ProgramFiles(x86)}\Common Files\Adobe\CEP\extensions\$extensaoId"

# Remove instalacao antiga com nome da pasta do projeto
$legacyPath = "${env:ProgramFiles(x86)}\Common Files\Adobe\CEP\extensions\extensao_premiere_whisper"

if ($Uninstall) {
    Write-Host "=== Desinstalando $extensaoNome ==="
    foreach ($p in @($cepUserPath, $cepSystemPath, $cepSysX86Path, $legacyPath)) {
        if (Test-Path $p) {
            Remove-Item -Recurse -Force $p
            Write-Host "Removido: $p"
        }
    }
    Write-Host "Desinstalacao concluida. Reinicie o Premiere Pro."
    exit 0
}

Write-Host "========================================"
Write-Host "  $extensaoNome - Transcricao com Whisper"
Write-Host "  Premiere Pro (v15.0+)"
Write-Host "========================================"
Write-Host ""

# Habilita PlayerDebugMode (CEP unsigned) se ainda nao estiver
foreach ($ver in 9..14) {
    $regPath = "HKCU:\Software\Adobe\CSXS.$ver"
    if (-not (Test-Path $regPath)) {
        New-Item -Path $regPath -Force | Out-Null
    }
    New-ItemProperty -Path $regPath -Name "PlayerDebugMode" -Value "1" -PropertyType String -Force | Out-Null
}
Write-Host "PlayerDebugMode habilitado (CSXS.9-14)"

# Prefere pasta do usuario (nao precisa admin)
$destino = $cepUserPath
try {
    if (-not (Test-Path (Split-Path $cepSysX86Path -Parent))) {
        New-Item -ItemType Directory -Path (Split-Path $cepSysX86Path -Parent) -Force -ErrorAction Stop | Out-Null
    }
    # tenta sistema x86 tambem se tiver permissao
    $testWrite = Join-Path (Split-Path $cepSysX86Path -Parent) ".write_test"
    [IO.File]::WriteAllText($testWrite, "ok")
    Remove-Item $testWrite -Force
    $destino = $cepSysX86Path
} catch {
    $destino = $cepUserPath
}

Write-Host "Destino: $destino"

# Limpa instalacoes anteriores
foreach ($p in @($cepUserPath, $cepSystemPath, $cepSysX86Path, $legacyPath)) {
    if (Test-Path $p) {
        Write-Host "  removendo antigo: $p"
        Remove-Item -Recurse -Force $p
    }
}

New-Item -ItemType Directory -Path $destino -Force | Out-Null

$origem = $PSScriptRoot
$copiados = 0
$skip = @('install.ps1', 'README.md', '.git')
$skipDirs = @('client', 'host')

Get-ChildItem -Path $origem -Recurse -File | ForEach-Object {
    if ($skip -contains $_.Name) { return }

    $relativo = $_.FullName.Substring($origem.Length + 1)
    # ignora pastas legadas client/ e host/
    $top = ($relativo -split '[\\/]')[0]
    if ($skipDirs -contains $top) { return }

    $dest = Join-Path $destino $relativo
    $dirDest = Split-Path $dest -Parent
    if (-not (Test-Path $dirDest)) {
        New-Item -ItemType Directory -Path $dirDest -Force | Out-Null
    }
    Copy-Item $_.FullName $dest -Force
    Write-Host "  $relativo"
    $copiados++
}

Write-Host ""
Write-Host "=== Verificando dependencias Python / Whisper ==="

$pythonExe = ""
$pythonCmd = Get-Command "python" -ErrorAction SilentlyContinue
if (-not $pythonCmd) {
    $pythonCmd = Get-Command "python3" -ErrorAction SilentlyContinue
}

if ($pythonCmd) {
    $pythonExe = $pythonCmd.Source
} else {
    $candPaths = @(
        "$env:LOCALAPPDATA\Python\pythoncore-3.14-64\python.exe",
        "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe",
        "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe",
        "C:\Python311\python.exe"
    )
    foreach ($c in $candPaths) {
        if (Test-Path $c) {
            $pythonExe = $c
            break
        }
    }
}

if (-not $pythonExe) {
    Write-Host "Python nao encontrado. Tentando instalar via Winget..." -ForegroundColor Yellow
    try {
        winget install Python.Python.3.11 --silent --accept-package-agreements --accept-source-agreements
        $pythonExe = "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe"
    } catch {
        Write-Host "Aviso: Nao foi possivel instalar o Python automaticamente. Baixe em https://www.python.org" -ForegroundColor Red
    }
}

if ($pythonExe -and (Test-Path $pythonExe)) {
    Write-Host "Python encontrado: $pythonExe" -ForegroundColor Green
    Write-Host "Instalando/atualizando dependencias de IA (openai-whisper, faster-whisper, ffmpeg-python)..." -ForegroundColor Cyan
    try {
        & $pythonExe -m pip install --upgrade pip openai-whisper faster-whisper ffmpeg-python
        Write-Host "Dependencias instaladas com sucesso!" -ForegroundColor Green
    } catch {
        Write-Host "Erro ao instalar pacotes via pip: $_" -ForegroundColor Red
    }
}

Write-Host ""
Write-Host "=== $copiados arquivos copiados! ==="
Write-Host ""
Write-Host "PROXIMOS PASSOS:"
Write-Host "  1. FECHE e ABRA o Premiere Pro"
Write-Host "  2. Janela > Extensoes > Whisper Captions"
Write-Host ""
Write-Host "Para desinstalar: .\install.ps1 -Uninstall"
