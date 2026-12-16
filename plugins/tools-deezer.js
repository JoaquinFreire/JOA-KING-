import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const input = String(text || '').trim()
  if (!input) {
    return conn.reply(m.chat, `❌ Ingresa un enlace de Deezer o un término de búsqueda.\nUso: *${usedPrefix}${command} <enlace|canción>*\nEjemplo: *${usedPrefix}${command} https://www.deezer.com/track/123456789*\nEjemplo: *${usedPrefix}${command} Shakira*`, m)
  }

  await m.react('🔎')

  try {
    // Si parece un enlace de Deezer, usamos el downloader
    if (/deezer\.com/i.test(input)) {
      const result = await evoGet('/dl/deezer', { url: input })
      if (result.kind === 'json') {
        const d = result.data
        const texto = `🎵 *Deezer Track*\n${d.title ? `• Título: ${d.title}` : ''}\n${d.artist ? `• Artista: ${d.artist}` : ''}\n${d.album ? `• Álbum: ${d.album}` : ''}\n${d.url ? `• Enlace: ${d.url}` : ''}\n${d.preview ? `• Preview: ${d.preview}` : ''}`
        return conn.reply(m.chat, texto, m)
      }
      return conn.reply(m.chat, `✅ Deezer: ${JSON.stringify(result.data).slice(0, 800)}`, m)
    }

    // Búsqueda
    const result = await evoGet('/search/deezer', { query: input, limit: 10 })
    if (result.kind !== 'json') throw new EvoGBError('UNEXPECTED_CONTENT_TYPE')
    const data = result.data
    const tracks = Array.isArray(data) ? data : data?.results || data?.tracks || []
    if (!tracks.length) {
      return conn.reply(m.chat, `❌ No se encontraron resultados de Deezer para: ${input}`, m)
    }
    const lines = tracks.slice(0, 10).map((t, i) =>
      `${i + 1}. ${t.title || 'Sin título'} • ${t.artist || 'Desconocido'}${t.album ? ` (${t.album})` : ''}`
    ).join('\n')
    return conn.reply(m.chat, `🎵 *Deezer Search:* ${input}\n\n${lines}\n\nUsa *${usedPrefix}deezer <enlace>* para descargar un track.`, m)
  } catch (error) {
    console.error('[Deezer]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error consultando Deezer:\n${msg}`, m)
  }
}

handler.help = ['deezer <enlace|búsqueda>']
handler.tags = ['downloader']
handler.command = ['deezer']

export default handler
