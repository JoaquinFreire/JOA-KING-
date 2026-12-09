$ErrorActionPreference = "Stop"

$bin = Join-Path $PSScriptRoot "bin"
New-Item -ItemType Directory -Force -Path $bin | Out-Null

$target = Join-Path $bin "yt-dlp.exe"
$url = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"

Write-Host "Descargando yt-dlp desde el repositorio oficial..."
Invoke-WebRequest -Uri $url -OutFile $target

Write-Host ""
Write-Host "yt-dlp instalado en:"
Write-Host $target
Write-Host "Puedes iniciar la aplicación con: npm start"
