import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import spotifyUrlInfo from 'spotify-url-info'
import { searchSong } from '../lib/youtubeDownloader.js'
import { downloadFromRemoteProviders } from '../lib/youtubeRemoteProviders.js'

const { getPreview, getTracks } = spotifyUrlInfo(globalThis.fetch)
const SPOTIFY_URL = /^https?:\/\/(?:open\.)?spotify\.com\/(?:intl-[a-z]{2}\/)?(track|album|playlist)\/([a-zA-Z0-9]+)/i
const MAX_TRACKS = 5

const safeFilename = (value) => String(value || 'spotify-audio')
  .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
  .trim()
  .slice(0, 100) || 'spotify-audio'

const handler = async (m, { conn, text, usedPrefix }) => {
  const query = String(text || '').trim()
  if (!query) return conn.reply(m.chat, `❀ Indica una canción o enlace de Spotify.\nEjemplo: *${usedPrefix}splay Soda Stereo De música ligera*`, m)

  let tracks = []
  try {
    await m.react('⏳')
    const match = query.match(SPOTIFY_URL)
    let spotifyLink
    if (match) {
      spotifyLink = `https://open.spotify.com/${match[1].toLowerCase()}/${match[2]}`
      if (match[1].toLowerCase() === 'track') {
        const preview = await getPreview(spotifyLink)
        tracks = [{ title: preview.track || preview.title, artist: preview.artist, image: preview.image, url: preview.link || spotifyLink }]
      } else {
        tracks = (await getTracks(spotifyLink)).slice(0, MAX_TRACKS)
        tracks = tracks.map((track) => ({ title: track.name, artist: track.artist, url: spotifyLink }))
      }
    } else {
      const found = await searchSong(query)
      tracks = [{ title: found.title, artist: found.channel, url: found.url }]
    }
    if (!tracks.length) throw new Error('Spotify no devolvió canciones para ese enlace.')

    for (const track of tracks) {
      const queryText = [track.title, track.artist].filter(Boolean).join(' ')
      const found = await searchSong(queryText)
      const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'joa-splay-'))
      try {
        const audio = await downloadFromRemoteProviders(found, 'audio', folder)
        await conn.sendMessage(m.chat, {
          audio: { url: audio.filePath },
          fileName: `${safeFilename(track.title || audio.title)}.${audio.extension}`,
          mimetype: audio.mimetype || 'audio/mpeg',
          ptt: false,
        }, { quoted: m })
        await conn.reply(m.chat, `🎵 *${track.title || audio.title}*${track.artist ? ` — ${track.artist}` : ''}${track.url ? `\n${track.url}` : ''}`, m)
      } finally {
        await fs.rm(folder, { recursive: true, force: true })
      }
    }
    if (match && ['album', 'playlist'].includes(match[1].toLowerCase())) {
      const total = (await getTracks(spotifyLink)).length
      if (total > MAX_TRACKS) await conn.reply(m.chat, `Descargué las primeras ${MAX_TRACKS} canciones de ${total}.`, m)
    }
    await m.react('✅')
  } catch (error) {
    console.error('[SPLAY ERROR]', error?.stack || error)
    await m.react('❌').catch(() => {})
    return conn.reply(m.chat, `No pude obtener o descargar la música. ${String(error?.message || error).slice(0, 500)}`, m)
  }
}

handler.help = ['splay <canción o enlace de Spotify>']
handler.tags = ['download']
handler.command = ['spotify', 'splay']
handler.group = true

export default handler
