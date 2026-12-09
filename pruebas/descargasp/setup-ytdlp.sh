#!/usr/bin/env sh
set -eu

mkdir -p bin
case "$(uname -m)" in
  aarch64|arm64) asset="yt-dlp_linux_aarch64" ;;
  x86_64|amd64) asset="yt-dlp_linux" ;;
  *)
    echo "Arquitectura Linux no soportada por este instalador: $(uname -m)" >&2
    exit 1
    ;;
esac

target="bin/yt-dlp"
echo "Descargando el ejecutable oficial $asset..."
curl -fL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/$asset" -o "$target"
chmod +x "$target"
echo "Probando yt-dlp..."
"$target" --version
echo "Instalacion verificada en $target"
