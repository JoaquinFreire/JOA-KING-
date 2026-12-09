$ErrorActionPreference = "Stop"

$bin = Join-Path $PSScriptRoot "bin"
New-Item -ItemType Directory -Force -Path $bin | Out-Null

$target = Join-Path $bin "yt-dlp.exe"
$url = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"

Write-Host "Destino: $target"

try {
    Write-Host "Descargando yt-dlp desde el repositorio oficial..."
    Invoke-WebRequest -Uri $url -OutFile $target
    Unblock-File -Path $target -ErrorAction SilentlyContinue

    if (-not (Test-Path -LiteralPath $target)) {
        throw "La descarga terminó, pero el archivo no existe en $target"
    }

    $file = Get-Item -LiteralPath $target
    if ($file.Length -lt 1000000) {
        throw "El archivo descargado parece incompleto ($($file.Length) bytes)."
    }

    Write-Host ""
    Write-Host "Probando yt-dlp..."
    & $target --version

    if ($LASTEXITCODE -ne 0) {
        throw "yt-dlp.exe existe, pero devolvió código $LASTEXITCODE al ejecutarse."
    }

    Write-Host ""
    Write-Host "Instalación verificada:"
    Write-Host $target
    Write-Host "Ahora ejecuta: npm start"
}
catch {
    Write-Host ""
    Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "Comprueba si Windows Defender o el antivirus bloqueó yt-dlp.exe."
    exit 1
}
