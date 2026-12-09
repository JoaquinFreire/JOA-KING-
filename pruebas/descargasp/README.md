# YouTube Search + Downloader

Aplicación local para buscar vídeos de YouTube, elegir audio o vídeo y comparar dos métodos de descarga:

1. **Node.js:** `@distube/ytdl-core`.
2. **yt-dlp:** ejecutable oficial de yt-dlp.

Está pensada para colocarse en:

```text
mi-proyecto/
├── node_modules/
├── pruebas/
│   └── descargasp/
│       ├── bin/
│       ├── downloads/
│       ├── public/
│       ├── server.js
│       └── package.json
└── ...
```

## Requisitos

- Node.js 26 o superior.
- npm.
- Conexión a Internet.
- yt-dlp para habilitar el segundo método.

La versión actual de `@distube/ytdl-core` requiere Node 26 o superior.

## Instalación en Windows

Abre PowerShell dentro de `pruebas/descargasp`:

```powershell
npm install
powershell -ExecutionPolicy Bypass -File .\setup-ytdlp.ps1
npm start
```

Abre en el navegador:

```text
http://127.0.0.1:3035
```

## Instalación en Linux/macOS

Abre una terminal dentro de `pruebas/descargasp`:

```bash
npm install
sh ./setup-ytdlp.sh
npm start
```

Abre `http://127.0.0.1:3035`.

## Uso

1. Escribe el nombre de una canción o artista.
2. Selecciona el resultado correcto.
3. Elige **Audio** o **Vídeo**.
4. Descarga con Node.js o con yt-dlp.
5. Pulsa **Comparar velocidad** para ejecutar ambos métodos, uno después del otro, sobre el mismo vídeo.

Los archivos quedan guardados en `pruebas/descargasp/downloads/`.

## Cómo se mide

La aplicación registra:

- Tiempo total desde que empieza el método hasta que termina el archivo.
- Tamaño final.
- Velocidad media aproximada en MB/s.
- Formato/extensión elegidos.

La comparación es orientativa: YouTube puede ofrecer formatos distintos a cada motor, y el tamaño del archivo afecta al tiempo total. Para una prueba más justa, compara varias veces el mismo vídeo y la misma modalidad.

## Formatos

- **Audio:** descarga la pista de audio disponible, normalmente M4A o WEBM.
- **Vídeo:** prioriza un formato MP4 que ya incluya audio; si no está disponible, usa el mejor formato combinado disponible.

No se recodifica el archivo, por lo que no hace falta FFmpeg para esta versión. La extensión final depende del formato que entregue YouTube.

## Configuración opcional

Por defecto escucha solo en `127.0.0.1:3035`, para no exponer un descargador a otros equipos.

Puedes cambiar el puerto:

```powershell
$env:YT_SCRAPER_PORT=3040
npm start
```

Si instalaste yt-dlp en otra ruta:

```powershell
$env:YT_DLP_PATH="C:\ruta\a\yt-dlp.exe"
npm start
```

## Importante

Úsalo únicamente con contenido propio, de dominio público o para el que tengas autorización. Respeta los derechos de autor y las condiciones de YouTube. Esta herramienta no intenta saltarse DRM, restricciones de pago ni controles de acceso.
