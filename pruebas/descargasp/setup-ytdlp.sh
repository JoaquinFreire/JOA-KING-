#!/usr/bin/env sh
set -eu

mkdir -p bin
echo "Descargando yt-dlp desde el repositorio oficial..."
curl -L "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp" -o "bin/yt-dlp"
chmod +x "bin/yt-dlp"
echo "yt-dlp instalado en bin/yt-dlp"
echo "Puedes iniciar la aplicación con: npm start"
