import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import yts from 'yt-search'
import { getWebPoToken } from './youtubePoToken.js'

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

function getYtDlpRuntimeArgs() {
  const denoExecutable = process.platform === 'win32' ? 'deno.exe' : 'deno'
  const denoCandidates = [
    path.join(PROJECT_ROOT, 'node_modules', 'deno', denoExecutable),
    path.join(PROJECT_ROOT, 'node_modules', '.bin', denoExecutable),
  ]
  const denoPath = denoCandidates.find((candidate) => existsSync(candidate))
  if (denoPath) return ['--js-runtimes', `deno:${denoPath}`]

  const nodeMajor = Number(process.versions.node.split('.')[0])
  if (nodeMajor >= 22) return ['--js-runtimes', `node:${process.execPath}`]
  return ['--js-runtimes', 'node']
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
    const outputTemplate = path.join(folder, 'audio.%(ext)s')
    const commonArgs = [
      '--no-playlist',
      '--no-warnings',
      '--newline',
      '--progress',
      ...getYtDlpRuntimeArgs(),
      '--remote-components', 'ejs:npm',
    ]
    const formatArgs = [
      '-f', 'bestaudio/best',
      '--max-filesize', String(MAX_FILE_SIZE_BYTES),
      '--socket-timeout', '20',
      '--retries', '2',
      '-o', outputTemplate,
      song.url,
    ]
    const attempts = []
    let tokenError

    try {
      const token = await getWebPoToken(song.id)
      attempts.push(['mweb con PO token', [
        ...commonArgs,
        '--extractor-args', `youtube:player_client=mweb;po_token=mweb.gvs+${token}`,
        ...formatArgs,
      ]])
    } catch (error) {
      tokenError = error
      console.error('[PLAYC] No pude generar PO token; continúo con los clientes estándar:', error?.stack || error)
    }

    attempts.push(
      ['clientes alternativos', [
        ...commonArgs,
        '--extractor-args', 'youtube:player_client=android,ios,web_embedded,tv',
        ...formatArgs,
      ]],
      ['cliente predeterminado', [...commonArgs, ...formatArgs]],
    )

    console.log(`[PLAYC] Motor yt-dlp: ${getYtDlpPath()}`)
    let download
    let lastYtDlpError
    for (const [label, args] of attempts) {
      try {
        const previousFiles = await readdir(folder)
        await Promise.all(previousFiles.map((name) => rm(path.join(folder, name), { force: true })))
        await executeYtDlp(args)
        const files = await readdir(folder)
        const file = files.find((name) => /\.(m4a|mp3|webm|opus|ogg|aac|mp4)$/i.test(name))
        if (file) {
          download = { filePath: path.join(folder, file), extension: path.extname(file).slice(1).toLowerCase() }
          console.log(`[PLAYC] Descarga completada con ${label}.`)
          break
        }
        lastYtDlpError = new Error(`yt-dlp (${label}) terminó sin generar audio; archivos: ${files.join(', ') || '(carpeta vacía)'}`)
      } catch (error) {
        lastYtDlpError = error
        console.error(`[PLAYC] Falló yt-dlp con ${label}:`, error?.message || error)
        // When YouTube blocks this server IP, changing player clients does
        // not help. Stop retrying yt-dlp so the command can use its working
        // play.ts provider fallback immediately.
        if (/sign in to confirm|not a bot|login_required|confirm you.re not a bot/i.test(String(error?.message || error))) {
          console.warn('[PLAYC] YouTube bloqueó las descargas directas; paso al proveedor alternativo sin más reintentos.')
          break
        }
      }
    }

    if (!download) {
      throw new Error(
        `No se pudo descargar el audio. PO token: ${tokenError?.message || 'generado correctamente'}. yt-dlp: ${lastYtDlpError?.message || lastYtDlpError}`,
        { cause: lastYtDlpError || tokenError }
      )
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
