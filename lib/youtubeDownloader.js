import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createWriteStream } from 'node:fs'
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { Readable, Transform } from 'node:stream'
import yts from 'yt-search'
import { Innertube, Platform } from 'youtubei.js/web'

const DOWNLOAD_TIMEOUT_MS = 120_000
const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TEST_DOWNLOADER_ROOT = path.join(PROJECT_ROOT, 'pruebas', 'descargasp')
let innertubePromise

Platform.shim.eval = async (data) => new Function(data.output)()

function getInnertube() {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      lang: 'es',
      location: 'AR',
      retrieve_player: true,
      enable_session_cache: true,
    })
  }
  return innertubePromise
}

export function getYtDlpPath() {
  const configuredPath = String(process.env.YT_DLP_PATH || '').trim()
  if (configuredPath) return configuredPath

  const executable = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'
  const localBin = path.join(PROJECT_ROOT, 'pruebas', 'descargasp', 'bin')
  const candidates = [
    path.join(localBin, executable),
    ...(process.platform === 'linux' && process.arch === 'arm64'
      ? [path.join(localBin, 'yt-dlp_linux_aarch64')]
      : []),
  ]
  // The test page uses yt-dlp from PATH when no platform binary is bundled.
  // Keep that resolution order so both paths use the same executable on hosts.
  return candidates.find((candidate) => existsSync(candidate)) || executable
}

function getBundledYtDlpPath() {
  const executable = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'
  const bundledPath = path.join(PROJECT_ROOT, 'node_modules', 'youtube-dl-exec', 'bin', executable)
  return existsSync(bundledPath) ? bundledPath : null
}

export async function searchSong(query) {
  const searchQuery = String(query || '').trim()
  if (!searchQuery) throw new Error('Escribe el nombre de una cancion.')

  const result = await yts(searchQuery)
  const videos = Array.isArray(result.videos) ? result.videos : []
  const video = videos.find((item) =>
    item?.videoId &&
    item.live !== true &&
    item.type !== 'live' &&
    item.type !== 'upcoming'
  )
  if (!video) {
    if (videos.length) throw new Error('La busqueda solo devolvio transmisiones en vivo o proximas.')
    throw new Error(`yt-search no devolvio videos para: ${searchQuery}`)
  }

  return {
    id: video.videoId,
    title: video.title,
    url: `https://www.youtube.com/watch?v=${video.videoId}`,
    duration: video.timestamp,
    seconds: video.seconds,
    thumbnail: video.thumbnail,
    channel: video.author?.name || 'Desconocido',
  }
}

async function downloadSongWithInnertube(song, folder) {
  const innertube = await getInnertube()
  const clients = ['ANDROID', 'IOS', 'TV', 'WEB_EMBEDDED', 'WEB']
  const errors = []

  for (const client of clients) {
    let filePath
    try {
      const info = await innertube.getInfo(song.id, { client })
      const format = info.chooseFormat({ type: 'audio', quality: 'best', format: 'any' })
      if (!format?.itag) {
        errors.push(`${client}: no ofrece audio compatible`)
        continue
      }

      const mimeType = String(format.mime_type || '').toLowerCase()
      const extension = mimeType.includes('webm') ? 'webm'
        : mimeType.includes('ogg') ? 'ogg'
          : 'm4a'
      if (Number(format.content_length) > MAX_FILE_SIZE_BYTES) {
        errors.push(`${client}: audio mayor a 20 MB`)
        continue
      }

      filePath = path.join(folder, `audio-${client}.${extension}`)
      const webStream = await info.download({
        itag: format.itag,
        type: 'audio',
        quality: 'best',
        format: 'any',
      })
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS)
      timer.unref?.()
      let downloadedBytes = 0
      const sizeLimit = new Transform({
        transform(chunk, encoding, callback) {
          downloadedBytes += chunk.length
          if (downloadedBytes > MAX_FILE_SIZE_BYTES) {
            callback(new Error('El audio descargado supera el límite de 20 MB.'))
            return
          }
          callback(null, chunk)
        },
      })

      try {
        await pipeline(Readable.fromWeb(webStream), sizeLimit, createWriteStream(filePath), { signal: controller.signal })
      } finally {
        clearTimeout(timer)
      }

      return { filePath, extension }
    } catch (error) {
      if (filePath) await rm(filePath, { force: true }).catch(() => {})
      errors.push(`${client}: ${error?.message || error}`)
    }
  }

  throw new Error(`YouTube.js no pudo descargar audio con ${clients.join(', ')}. ${errors.join(' | ')}`)
}

function executeYtDlp(args, executablePath = getYtDlpPath(), allowBundledFallback = true) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(executablePath, args, {
        cwd: TEST_DOWNLOADER_ROOT,
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      reject(error)
      return
    }

    let stdout = ''
    let stderr = ''
    let timedOut = false
    let spawnErrorHandled = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, DOWNLOAD_TIMEOUT_MS)
    timer.unref?.()

    child.stdout.on('data', (chunk) => { stdout = (stdout + chunk.toString()).slice(-8000) })
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-8000) })
    child.once('error', (error) => {
      spawnErrorHandled = true
      clearTimeout(timer)
      if (error?.code === 'ENOENT') {
        const bundledPath = !process.env.YT_DLP_PATH && allowBundledFallback
          ? getBundledYtDlpPath()
          : null
        if (bundledPath && bundledPath !== executablePath) {
          console.log(`[PLAYC] ${executablePath} no está en PATH; usando el respaldo instalado: ${bundledPath}`)
          executeYtDlp(args, bundledPath, false).then(resolve, reject)
          return
        }
        const platformHint = process.platform === 'linux' && process.arch === 'arm64'
          ? 'Instala yt-dlp_linux_aarch64 en pruebas/descargasp/bin o agrega yt-dlp al PATH.'
          : 'Instala yt-dlp en pruebas/descargasp/bin o agrega el ejecutable al PATH.'
        reject(new Error(
          `No se encontro yt-dlp en "${executablePath}" ni en node_modules/youtube-dl-exec/bin. ${platformHint}`,
          { cause: error }
        ))
        return
      }
      reject(error)
    })
    child.once('close', (code, signal) => {
      clearTimeout(timer)
      // spawn emits "error" and then "close" with code -2 when the binary
      // cannot be started. The error handler owns the fallback/rejection path.
      if (spawnErrorHandled) return
      if (timedOut) return reject(new Error(`Tiempo de descarga agotado tras ${DOWNLOAD_TIMEOUT_MS / 1000} segundos.`))
      if (code !== 0) {
        const details = stderr.trim() || stdout.trim()
        return reject(new Error(details || `yt-dlp termino con codigo ${code}${signal ? ` (${signal})` : ''}.`))
      }
      resolve(stdout)
    })
  })
}

function safeFileBaseName(value) {
  return String(value || 'audio')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100) || 'audio'
}

export async function downloadSong(query) {
  const startedAt = Date.now()
  const song = await searchSong(query)
  const folder = await mkdtemp(path.join(os.tmpdir(), 'playc-'))

  try {
    console.log('[PLAYC] Descargando:', song.title)
    let download
    try {
      console.log('[PLAYC] Motor: youtubei.js (igual que el scraper de pruebas)')
      download = await downloadSongWithInnertube(song, folder)
    } catch (innertubeError) {
      console.error('[PLAYC] Falló youtubei.js; pruebo yt-dlp:', innertubeError?.stack || innertubeError)
      const outputTemplate = path.join(folder, 'audio.%(ext)s')
      const baseArgs = [
        '--no-playlist',
        '--no-warnings',
        '--newline',
        '--progress',
        '--js-runtimes', 'node',
        '--remote-components', 'ejs:npm',
        '-f', 'bestaudio/best',
        '--max-filesize', String(MAX_FILE_SIZE_BYTES),
        '--socket-timeout', '20',
        '--retries', '2',
        '-o', outputTemplate,
        song.url,
      ]
      console.log(`[PLAYC] Motor de respaldo yt-dlp: ${getYtDlpPath()}`)
      const attempts = [
        ['clientes alternativos', [
          ...baseArgs.slice(0, 8),
          '--extractor-args', 'youtube:player_client=android,ios,web_embedded,tv',
          ...baseArgs.slice(8),
        ]],
        ['cliente predeterminado', baseArgs],
      ]
      let lastYtDlpError
      for (const [label, args] of attempts) {
        try {
          await executeYtDlp(args)
          const files = await readdir(folder)
          const file = files.find((name) => /\.(m4a|mp3|webm|opus|ogg|aac|mp4)$/i.test(name))
          if (file) {
            download = { filePath: path.join(folder, file), extension: path.extname(file).slice(1).toLowerCase() }
            break
          }
          lastYtDlpError = new Error(`yt-dlp (${label}) terminó sin generar audio; archivos: ${files.join(', ') || '(carpeta vacía)'}`)
        } catch (error) {
          lastYtDlpError = error
          console.error(`[PLAYC] Falló yt-dlp con ${label}:`, error?.message || error)
        }
      }
      if (!download) {
        throw new Error(
          `Fallaron los dos motores. YouTube.js: ${innertubeError?.message || innertubeError}. yt-dlp: ${lastYtDlpError?.message || lastYtDlpError}`,
          { cause: lastYtDlpError }
        )
      }
    }

    const { filePath, extension } = download
    const fileStats = await stat(filePath)
    if (fileStats.size > MAX_FILE_SIZE_BYTES) throw new Error('El archivo descargado supera el limite de 20 MB.')

    const mimeTypes = {
      mp3: 'audio/mpeg',
      m4a: 'audio/mp4',
      mp4: 'audio/mp4',
      webm: 'audio/webm',
      ogg: 'audio/ogg',
      opus: 'audio/ogg',
      aac: 'audio/aac',
    }
    return {
      ...song,
      filePath,
      fileName: `${safeFileBaseName(song.title)}.${extension}`,
      folder,
      extension,
      mimetype: mimeTypes[extension] || 'application/octet-stream',
      size: fileStats.size,
      elapsedMs: Date.now() - startedAt,
      cleanup: () => rm(folder, { recursive: true, force: true }),
    }
  } catch (error) {
    await rm(folder, { recursive: true, force: true }).catch((cleanupError) => {
      console.error('[PLAYC] No se pudo borrar el directorio temporal:', cleanupError)
    })
    throw error
  }
}
