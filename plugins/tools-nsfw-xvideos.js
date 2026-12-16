import { evoGet, EvoGBError } from '../lib/evogb-client.js'

function formatXvideosResult(data) {
  if (!data) return '❌ No se encontraron resultados.'
  const items = Array.isArray(data) ? data : data?.results || data?.videos || data?.data || []
  if (!items.length) return '❌ No se encontraron resultados para esa búsqueda.'
  return items.slice(0, 8).map((item, i) => {
    const title = item.title || item.name || item.titulo || `Resultado ${i + 1}`
    const url = item.url || item.link || item.url_video || ''
    const views = item.views ? ` | 👁️ ${item.views}` : ''
    const duration = item.duration ? ` | ⏱️ ${item.duration}` : ''
    return `${i + 1}. *${title}*${views}${duration}\n   ${url || '(sin enlace disponible)'}`
  }).join('\n')
}

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const query = String(text || '').trim()
  if (!query) {
    return conn.reply(m.chat, `❌ Ingresa una búsqueda.\nUso: *${usedPrefix}${command} <búsqueda>*`, m)
  }

  await m.react('🔞')

  try {
    const result = await evoGet('/nsfw/search/xvideos', { query })

    if (result.kind === 'json') {
      const texto = formatXvideosResult(result.data)
      return conn.reply(m.chat, `🔞 *Xvideos Search:* ${query}\n\n${texto}`, m)
    }
    if (result.kind === 'text') {
      return conn.reply(m.chat, `🔞 *Xvideos Search:* ${query}\n\n${result.data}`, m)
    }
    return conn.reply(m.chat, `🔞 *Xvideos Search:* ${query}\n\n✅ Resultados obtenidos (formato no reconocido).`, m)
  } catch (error) {
    console.error('[Xvideos]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error en Xvideos Search:\n${msg}`, m)
  }
}

handler.help = ['xvideos <búsqueda>']
handler.tags = ['nsfw']
handler.command = ['xvideos']

export default handler
