#!/usr/bin/env sh
set -eu

mkdir -p bin
target="bin/yt-dlp"
echo "Descargando yt-dlp desde el repositorio oficial..."
curl -fL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp" -o "$target"
chmod +x "$target"
echo "Probando yt-dlp..."
"$target" --version
echo "Instalación verificada en $target"
