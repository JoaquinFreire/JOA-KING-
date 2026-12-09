# YouTube Search + Downloader 1.1.0

Esta versión implementa los **dos métodos que se comparan**:

- **Método A, Scraper Node.js:** búsqueda mediante `yt-search` (HTTP + análisis de resultados HTML de YouTube) y descarga mediante `@distube/ytdl-core`.
- **Método B, yt-dlp:** descarga con el ejecutable oficial `yt-dlp.exe`.

Ambos motores descargan el mismo vídeo seleccionado. La búsqueda se hace una sola vez con el scraper para que los dos métodos reciban el mismo ID.

## Estructura

Coloca esta carpeta dentro de tu proyecto, al mismo nivel que `node_modules`:

```text
JOA-KING/
├── node_modules/                 # se reutiliza este
├── package.json                  # package.json principal
├── pruebas/
│   └── descargasp/
│       ├── bin/
│       │   └── yt-dlp.exe
│       ├── downloads/
│       ├── public/
│       ├── server.js
│       ├── package.json
│       └── setup-ytdlp.ps1
```

**No ejecutes `npm install` dentro de `pruebas/descargasp`.** El package.json de esta carpeta no tiene dependencias: Node resuelve los paquetes desde `JOA-KING/node_modules`.

## Instalación en Windows

1. Abre PowerShell en la raíz `JOA-KING`, donde ya existe `node_modules`.
2. Ejecuta una sola vez:

```powershell
npm install yt-search@2.13.1 @distube/ytdl-core@4.16.12
```

Esto instala las dos dependencias en el `node_modules` de la raíz. No crea otra carpeta de módulos en `pruebas/descargasp`.

3. Entra a la aplicación:

```powershell
cd .\pruebas\descargasp
```

4. Instala y verifica yt-dlp:

```powershell
powershell -ExecutionPolicy Bypass -File .\setup-ytdlp.ps1
```

El script comprueba que el ejecutable existe, que no parece incompleto y que responde a `--version`.

5. Comprueba sintaxis e inicia:

```powershell
npm run check
npm start
```

Abre `http://127.0.0.1:3035`.

## Si yt-dlp sigue sin aparecer

Desde `pruebas/descargasp`, ejecuta:

```powershell
Test-Path .\bin\yt-dlp.exe
Get-Item .\bin\yt-dlp.exe | Select-Object FullName,Length
& .\bin\yt-dlp.exe --version
```

La primera línea debe devolver `True`, la segunda debe mostrar un tamaño de varios MB y la tercera una versión. Si el archivo existe pero no se ejecuta, revisa Windows Defender o el antivirus y conserva el error completo.

La interfaz ahora muestra el motivo real de fallo (ruta, archivo ausente o error al iniciar), en lugar de ocultarlo como “yt-dlp no encontrado”.

## Qué compara

- Tiempo total desde el inicio de cada método hasta que se completa el archivo.
- Tamaño final.
- Velocidad media aproximada en MB/s.
- Formato final.

La comparación ejecuta ambos métodos **en secuencia**, sobre el mismo vídeo y modalidad. No es un benchmark perfectamente idéntico si los motores eligen formatos o tamaños diferentes, así que revisa también esos datos.

## Formatos

- Audio: se descarga la pista disponible en su formato original (normalmente M4A o WEBM). No se convierte a MP3.
- Vídeo: se prioriza un formato MP4 con audio. El método Node usa un formato combinado para evitar FFmpeg; la resolución máxima puede ser menor que la del método yt-dlp.
- No se recodifican archivos. FFmpeg no es necesario para esta versión.

## Configuración

Por defecto escucha solo en `127.0.0.1:3035`.

Para indicar una ruta manual de yt-dlp:

```powershell
$env:YT_DLP_PATH="C:\ruta\yt-dlp.exe"
npm start
```

Para cambiar el puerto:

```powershell
$env:YT_SCRAPER_PORT=3040
npm start
```

## Uso responsable

Úsalo solo con contenido propio, de dominio público o para el que tengas autorización. Respeta los derechos de autor y las condiciones de YouTube. No intenta saltarse DRM, restricciones de pago ni controles de acceso.
