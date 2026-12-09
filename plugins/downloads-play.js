import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import youtubeDl from 'youtube-dl-exec'
import yts from 'yt-search'
import { searchSong } from '../lib/youtubeDownloader.js'
import { downloadFromRemoteProviders } from '../lib/youtubeRemoteProviders.js'
import { downloadYouTubeMedia } from '../youtube-scraper.mjs'

const MAX_DURATION_SECONDS = 30 * 60
const MAX_FILE_SIZE = '49M'
const YOUTUBE_VIDEO_ID = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([a-zA-Z0-9_-]{11})/
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const packagedYtDlpPath = path.join(projectRoot, 'pruebas', 'descargasp', 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp')
const ytDlpPath = process.env.YT_DLP_PATH || (existsSync(packagedYtDlpPath) ? packagedYtDlpPath : youtubeDl.constants.YOUTUBE_DL_PATH)
const runYtDlp = ytDlpPath === youtubeDl.constants.YOUTUBE_DL_PATH ? youtubeDl : youtubeDl.create(ytDlpPath)
let ytDlpUpdatePromise

const updateYtDlp = () => {
  if (!ytDlpUpdatePromise) {
    ytDlpUpdatePromise = youtubeDl.update(ytDlpPath).catch((error) => {
      console.warn('[PLAY] No se pudo actualizar yt-dlp; sigo con la versión instalada:', error?.message || error)
    })
  }
  return ytDlpUpdatePromise
}

export const isRetryableYoutubeError = (error) =>
  /requested format is not available/i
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
  if (command === 'playc') {
    if (!query) return conn.reply(m.chat, `Uso: *${usedPrefix}playc nombre de la canción*`, m)
    let song
    try {
      await m.react('⏳')
      const found = await searchSong(query)
      const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'playc-snowping-'))
      try {
        const remote = await downloadFromRemoteProviders(found, 'audio', folder)
        song = {
          ...found,
          ...remote,
          cleanup: () => fs.rm(folder, { recursive: true, force: true }),
        }
      } catch (error) {
        await fs.rm(folder, { recursive: true, force: true })
        throw error
      }
      await conn.sendMessage(m.chat, {
        audio: { url: song.filePath },
        fileName: song.fileName,
        mimetype: song.mimetype,
        ptt: false,
      }, { quoted: m })
      await m.react('✅')
      console.log(`[PLAYC] ${song.title} | ${(song.elapsedMs / 1000).toFixed(2)}s | ${(song.size / 1048576).toFixed(2)} MB`)
    } catch (error) {
      console.error('[PLAYC ERROR]', error)
      await m.react('\u274C').catch(() => {})
      if (/sign in to confirm|not a bot|login_required|confirm you.re not a bot/i.test(String(error?.message || error))) {
        return conn.reply(m.chat, 'YouTube encontró el video, pero rechazó entregar el audio desde el servidor. No falta el ejecutable ni una variable de entorno; los métodos de descarga disponibles recibieron el bloqueo de YouTube.', m)
      }
      return conn.reply(m.chat, 'No se pudo descargar la cancion. Revisa el error en la consola.', m)
    } finally {
      if (song) await song.cleanup().catch((error) => console.error('[PLAYC CLEANUP ERROR]', error?.stack || error))
    }
    return
  }

  if (command === 'playc2' || command === 'playv2') {
    const isVideo = command === 'playv2'
    if (!query) return conn.reply(m.chat, `Uso: *${usedPrefix}${command} nombre o enlace de YouTube*`, m)
    let tempDir
    try {
      await m.react('⏳')
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), `joa-${command}-`))
      const media = await downloadYouTubeMedia(query, isVideo ? 'video' : 'audio', tempDir)
      const title = safeFilename(media.title)
      const details = `*${media.title}*\nCanal: ${media.channel || 'Desconocido'}\n${media.url}`
      if (isVideo) {
        await conn.sendMessage(m.chat, {
          video: { url: media.filePath },
          fileName: `${title}.${media.extension}`,
          caption: details,
          mimetype: media.mimetype,
        }, { quoted: m })
      } else {
        await conn.sendMessage(m.chat, {
          audio: { url: media.filePath },
          fileName: `${title}.${media.extension}`,
          mimetype: media.mimetype,
          ptt: false,
        }, { quoted: m })
        await conn.reply(m.chat, details, m)
      }
      await m.react('✅')
      console.log(`[${command.toUpperCase()}] ${media.title} | ${media.format.mime} | ${(media.size / 1048576).toFixed(2)} MB`)
    } catch (error) {
      console.error(`[${command.toUpperCase()} ERROR]`, error?.stack || error)
      await m.react('❌').catch(() => {})
      return conn.reply(m.chat, `El scraper de YouTube no pudo descargar el ${isVideo ? 'video' : 'audio'}: ${String(error?.message || error).slice(0, 900)}`, m)
    } finally {
      if (tempDir) await fs.rm(tempDir, { recursive: true, force: true }).catch((error) => console.error(`[${command.toUpperCase()} CLEANUP ERROR]`, error))
    }
    return
  }

  if (!query) {
    return conn.reply(m.chat, `❀ Indica una canción o un enlace de YouTube.\nEjemplos: *${usedPrefix}playc Soda Stereo De música ligera* o *${usedPrefix}playv https://youtu.be/VIDEO_ID*`, m)
  }

  const isVideo = ['playv', 'play2', 'ytv', 'ytmp4', 'mp4'].includes(command)
  let tempDir
  try {
    await m.react('🕒')

    await updateYtDlp()

    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'joa-king-youtube-'))
    const youtubeCookies = await getYoutubeCookiesPath(tempDir)
    const runYoutube = createYoutubeRunner(makeExtractorProfiles(youtubeCookies.path), runYtDlp)
    const videoMatch = query.match(YOUTUBE_VIDEO_ID)
    const youtubeUrl = /^(?:https?:\/\/)?(?:(?:www|m)\.)?(?:youtube\.com|youtu\.be)\//i.test(query)
    let result
    if (videoMatch || youtubeUrl) {
      const videoUrl = videoMatch ? `https://www.youtube.com/watch?v=${videoMatch[1]}` : (/^https?:\/\//i.test(query) ? query : `https://${query}`)
      try {
        result = await runYoutube(videoUrl, {
          dumpSingleJson: true,
          skipDownload: true,
          noPlaylist: true,
          noWarnings: true,
          quiet: true,
          socketTimeout: 30,
          retries: 2,
          jsRuntimes: 'node',
          remoteComponents: 'ejs:npm',
        })
      } catch (error) {
        if (!youtubeUrl) throw error
        const search = await yts(videoUrl)
        const found = search.videos?.find((item) => item.videoId === videoMatch?.[1]) || search.videos?.[0]
        if (!found) throw error
        result = found
      }
    } else {
      const search = await yts(query)
      const found = search.videos?.[0]
      if (found) result = {
        id: found.videoId,
        webpage_url: found.url,
        title: found.title,
        duration: found.seconds,
        duration_string: found.timestamp,
        uploader: found.author?.name,
        thumbnail: found.thumbnail,
      }
    }
    if (!result) throw new Error('YouTube no encontró resultados para esa búsqueda o enlace.')
    const videoUrl = result.webpage_url || result.original_url || result.url
    if (!videoUrl || !result.title) throw new Error('YouTube devolvió un resultado incompleto.')
    const durationSeconds = Number(result.duration || result.seconds || 0)
    if (durationSeconds > MAX_DURATION_SECONDS) {
      throw new Error('El contenido supera el límite de duración de 30 minutos.')
    }

    const output = path.join(tempDir, 'media.%(ext)s')
    const options = {
      jsRuntimes: 'node',
      remoteComponents: 'ejs:npm',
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

    try {
      if (isVideo) {
        await runYoutube(videoUrl, {
          ...options,
          format: 'best[ext=mp4][acodec!=none]/best[acodec!=none]/best',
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
    } catch (localError) {
      console.warn(`[PLAY ${isVideo ? 'VIDEO' : 'AUDIO'}] Falló yt-dlp; pruebo los proveedores del play.ts:`, localError?.message || localError)
      const incompleteFiles = await fs.readdir(tempDir)
      await Promise.all(incompleteFiles.filter((name) => name.startsWith('media.')).map((name) =>
        fs.rm(path.join(tempDir, name), { force: true })
      ))
      await downloadFromRemoteProviders({ url: videoUrl, title: result.title }, isVideo ? 'video' : 'audio', tempDir)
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
      return conn.reply(m.chat, `yt-dlp quedó bloqueado por YouTube y fallaron los proveedores alternativos del play.ts. Detalle: ${detail}`, m)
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
  'playc2', 'playv2',
  'play', 'yta', 'ytmp3', 'playaudio',
  'play2', 'ytv', 'ytmp4', 'mp4'
]
handler.tags = ['descargas']
handler.group = true

export default handler
