import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { access, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import yts from 'yt-search'

const DOWNLOAD_TIMEOUT_MS = 120_000
const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TEST_DOWNLOADER_ROOT = path.join(PROJECT_ROOT, 'pruebas', 'descargasp')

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

async function getYoutubeCookiesPath(tempDir) {
  const configuredPath = String(process.env.YOUTUBE_COOKIES_PATH || '').trim()
  if (configuredPath) {
    const resolvedPath = path.resolve(configuredPath)
    await access(resolvedPath)
    return resolvedPath
  }

  const encodedCookies = String(process.env.YOUTUBE_COOKIES_BASE64 || '').trim()
  if (!encodedCookies) return undefined
  const cookies = Buffer.from(encodedCookies, 'base64')
  const firstLines = cookies.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/).slice(0, 5).join('\n')
  if (!/^\s*# Netscape HTTP Cookie File|^\s*# HTTP Cookie File/m.test(firstLines)) {
    throw new Error('YOUTUBE_COOKIES_BASE64 debe contener un archivo cookies.txt en formato Netscape.')
  }
  const cookiePath = path.join(tempDir, 'youtube-cookies.txt')
  await writeFile(cookiePath, cookies, { mode: 0o600 })
  return cookiePath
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
          console.warn(`[PLAYC] No se encontró ${executablePath}; probando: ${bundledPath}`)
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
    const outputTemplate = path.join(folder, 'audio.%(ext)s')
    const cookiesPath = await getYoutubeCookiesPath(folder)
    const args = [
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
      ...(cookiesPath ? ['--cookies', cookiesPath] : []),
      '-o', outputTemplate,
      song.url,
    ]

    console.log(`[PLAYC] Ejecutable yt-dlp: ${getYtDlpPath()}`)
    console.log('[PLAYC] Descargando:', song.title)
    await executeYtDlp(args)

    const files = await readdir(folder)
    const file = files.find((name) => /\.(m4a|mp3|webm|opus|ogg|aac)$/i.test(name))
    if (!file) throw new Error('yt-dlp no genero un archivo de audio.')

    const filePath = path.join(folder, file)
    const fileStats = await stat(filePath)
    if (fileStats.size > MAX_FILE_SIZE_BYTES) throw new Error('El archivo descargado supera el limite de 20 MB.')

    const extension = path.extname(file).slice(1).toLowerCase()
    const mimeTypes = {
      mp3: 'audio/mpeg',
      m4a: 'audio/mp4',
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
