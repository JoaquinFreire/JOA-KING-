import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import youtubeDl from 'youtube-dl-exec'

const MAX_DURATION_SECONDS = 30 * 60
const MAX_FILE_SIZE = '49M'
const YOUTUBE_VIDEO_ID = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([a-zA-Z0-9_-]{11})/
const require = createRequire(import.meta.url)
const denoPackagePath = require.resolve('deno/package.json')
const denoPath = path.join(path.dirname(denoPackagePath), process.platform === 'win32' ? 'deno.exe' : 'deno')
let ytDlpUpdatePromise

const updateYtDlp = () => {
  if (!ytDlpUpdatePromise) {
    ytDlpUpdatePromise = youtubeDl.update().catch((error) => {
      console.warn('[PLAY] No se pudo actualizar yt-dlp; sigo con la versión instalada:', error?.message || error)
    })
  }
  return ytDlpUpdatePromise
}

export const isRetryableYoutubeError = (error) =>
  /requested format is not available|sign in to confirm|not a bot|login_required|confirm you.re not a bot/i
    .test(String(error?.stderr || error?.message || error || ''))

export const makeExtractorProfiles = (cookiesPath) => {
  const profiles = []
  if (cookiesPath) profiles.push({ cookies: cookiesPath })
  profiles.push({})
  if (cookiesPath) profiles.push({ cookies: cookiesPath, extractorArgs: ['youtube:player_client=android'] })
  profiles.push({ extractorArgs: ['youtube:player_client=android'] })
  return profiles
}

export const createYoutubeRunner = (profiles, downloader = youtubeDl) => {
  let nextProfile = 0
  return async (url, options) => {
    let lastError
    while (nextProfile < profiles.length) {
      const profile = profiles[nextProfile]
      try {
        return await downloader(url, { ...options, ...profile })
      } catch (error) {
        lastError = error
        if (!isRetryableYoutubeError(error) || nextProfile + 1 >= profiles.length) throw error
        nextProfile += 1
        console.warn(`[PLAY] Falló el perfil de YouTube; pruebo el perfil ${nextProfile + 1}/${profiles.length}.`)
      }
    }
    throw lastError
  }
}

const getYoutubeCookiesPath = async (tempDir) => {
  const configuredPath = String(process.env.YOUTUBE_COOKIES_PATH || '').trim()
  if (configuredPath) {
    const resolvedPath = path.resolve(configuredPath)
    await fs.access(resolvedPath)
    return { path: resolvedPath, configured: true }
  }

  const encodedCookies = String(process.env.YOUTUBE_COOKIES_BASE64 || '').trim()
  if (!encodedCookies) return { path: undefined, configured: false }
  const cookies = Buffer.from(encodedCookies, 'base64')
  const firstLines = cookies.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/).slice(0, 5).join('\n')
  if (!/^\s*# Netscape HTTP Cookie File|^\s*# HTTP Cookie File/m.test(firstLines)) {
    throw new Error('YOUTUBE_COOKIES_BASE64 no contiene un cookies.txt válido en formato Netscape.')
  }
  const cookiePath = path.join(tempDir, 'youtube-cookies.txt')
  await fs.writeFile(cookiePath, cookies, { mode: 0o600 })
  return { path: cookiePath, configured: true }
}

const handler = async (m, { conn, text, usedPrefix, command }) => {
  const query = String(text || '').trim()
  if (!query) {
    return conn.reply(m.chat, `❀ Indica una canción o un enlace de YouTube.\nEjemplos: *${usedPrefix}playc Soda Stereo De música ligera* o *${usedPrefix}playv https://youtu.be/VIDEO_ID*`, m)
  }

  const isVideo = ['playv', 'play2', 'ytv', 'ytmp4', 'mp4'].includes(command)
  let tempDir
  let cookiesConfigured = false
  try {
    await m.react('🕒')

    await updateYtDlp()

    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'joa-king-youtube-'))
    const youtubeCookies = await getYoutubeCookiesPath(tempDir)
    cookiesConfigured = youtubeCookies.configured
    const runYoutube = createYoutubeRunner(makeExtractorProfiles(youtubeCookies.path))
    await fs.access(denoPath)

    const videoMatch = query.match(YOUTUBE_VIDEO_ID)
    const youtubeUrl = /^(?:https?:\/\/)?(?:(?:www|m)\.)?(?:youtube\.com|youtu\.be)\//i.test(query)
    const source = videoMatch
      ? `https://www.youtube.com/watch?v=${videoMatch[1]}`
      : youtubeUrl
        ? (/^https?:\/\//i.test(query) ? query : `https://${query}`)
        : `ytsearch1:${query}`
    const metadata = await runYoutube(source, {
      jsRuntimes: `deno:${denoPath}`,
      dumpSingleJson: true,
      skipDownload: true,
      noPlaylist: true,
      noWarnings: true,
      quiet: true,
      socketTimeout: 30,
      retries: 2,
    })
    const result = Array.isArray(metadata?.entries)
      ? metadata.entries.find((entry) => entry?.id || entry?.webpage_url)
      : metadata

    if (!result) throw new Error('YouTube no encontró resultados para esa búsqueda o enlace.')
    const videoUrl = result.webpage_url || result.original_url || result.url
    if (!videoUrl || !result.title) throw new Error('YouTube devolvió un resultado incompleto.')
    const durationSeconds = Number(result.duration || result.seconds || 0)
    if (durationSeconds > MAX_DURATION_SECONDS) {
      throw new Error('El contenido supera el límite de duración de 30 minutos.')
    }

    const output = path.join(tempDir, 'media.%(ext)s')
    const options = {
      jsRuntimes: `deno:${denoPath}`,
      noPlaylist: true,
      noWarnings: true,
      quiet: true,
      maxFilesize: MAX_FILE_SIZE,
      output,
      socketTimeout: 30,
      retries: 3,
      fragmentRetries: 3,
      extractorRetries: 3,
    }

    if (isVideo) {
      await runYoutube(videoUrl, {
        ...options,
        format: 'bestvideo[height<=360]+bestaudio/best[height<=360]/best',
        mergeOutputFormat: 'mp4',
      })
    } else {
      await runYoutube(videoUrl, {
        ...options,
        format: 'bestaudio/best',
        extractAudio: true,
        audioFormat: 'mp3',
        audioQuality: 5
      })
    }

    const extension = isVideo ? '.mp4' : '.mp3'
    const mediaFile = (await fs.readdir(tempDir, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && path.extname(entry.name).toLowerCase() === extension)
      .map((entry) => path.join(tempDir, entry.name))[0]
    if (!mediaFile) {
      throw new Error(`yt-dlp no generó el archivo ${isVideo ? 'MP4' : 'MP3'} esperado.`)
    }

    const title = safeFilename(result.title)
    const author = result.uploader || result.channel || result.artist || 'No disponible'
    const duration = result.duration_string || formatDuration(durationSeconds) || 'No disponible'
    const details = `「✦」*${result.title}*\n> Canal: *${author}*\n> Duración: *${duration}*\n> Link: ${videoUrl}`

    if (isVideo) {
      await conn.sendMessage(m.chat, {
        video: { url: mediaFile },
        fileName: `${title}.mp4`,
        caption: details,
        mimetype: 'video/mp4'
      }, { quoted: m })
    } else {
      await conn.sendMessage(m.chat, {
        audio: { url: mediaFile },
        fileName: `${title}.mp3`,
        mimetype: 'audio/mpeg'
      }, { quoted: m })
      await conn.reply(m.chat, details, m)
    }

    await m.react('✔️')
  } catch (error) {
    await m.react('✖️')
    const detail = String(error?.stderr || error?.message || error || 'Error desconocido').trim().slice(0, 700)
    console.error(`[PLAY ${isVideo ? 'VIDEO' : 'AUDIO'}]`, detail)
    if (/sign in to confirm|not a bot|login_required|confirm you.re not a bot/i.test(detail)) {
      const cookieHelp = cookiesConfigured
        ? 'La cookie configurada fue rechazada o venció. Exporta una nueva cookie de YouTube en formato Netscape y actualiza YOUTUBE_COOKIES_BASE64 o YOUTUBE_COOKIES_PATH en Cafirexos.'
        : 'YouTube está bloqueando las solicitudes desde el servidor. Configura YOUTUBE_COOKIES_BASE64 en Cafirexos con una cookie Netscape exportada desde una sesión propia de YouTube; no la pegues en GitHub ni en el chat.'
      return conn.reply(m.chat, `YouTube pidió verificar el acceso. ${cookieHelp}`, m)
    }
    return conn.reply(m.chat, `⚠ No pude descargar el ${isVideo ? 'video' : 'audio'} de YouTube.\n${detail}`, m)
  } finally {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  }
}

const safeFilename = (value) => {
  const cleaned = String(value).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 100)
  return cleaned || 'youtube-media'
}

const formatDuration = (value) => {
  const seconds = Number(value)
  if (!Number.isFinite(seconds) || seconds <= 0) return ''
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainder = Math.floor(seconds % 60)
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${minutes}:${String(remainder).padStart(2, '0')}`
}

handler.command = handler.help = [
  'playc', 'playv',
  'play', 'yta', 'ytmp3', 'playaudio',
  'play2', 'ytv', 'ytmp4', 'mp4'
]
handler.tags = ['descargas']
handler.group = true

export default handler
