import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const query = String(text || '').trim()
  if (!query) {
    return conn.reply(m.chat, `❌ Ingresa una búsqueda.\nUso: *${usedPrefix}${command} <búsqueda>*\nEjemplo: *${usedPrefix}${command} flores*`, m)
  }

  await m.react('🔍')

  try {
    const result = await evoGet('/search/bingimage', { query })
    if (result.kind === 'media') {
      return conn.sendMessage(m.chat, { image: result.buffer, caption: `🔍 Bing Image: ${query}` }, { quoted: m })
    }
    if (result.kind === 'json') {
      const data = result.data
      const images = Array.isArray(data) ? data : data?.results || data?.images || []
      if (!images.length) {
        return conn.reply(m.chat, `❌ No se encontraron imágenes para: ${query}`, m)
      }
      const first = images[0]
      const url = first.url || first.link || first.thumbnail || first.contentUrl
      if (url) {
        return conn.sendMessage(m.chat, { image: { url }, caption: `🔍 Bing Image: ${query}` }, { quoted: m })
      }
      return conn.reply(m.chat, `✅ Bing Image: ${JSON.stringify(images.slice(0, 3)).slice(0, 800)}`, m)
    }
    return conn.reply(m.chat, `✅ Bing Image: ${JSON.stringify(result.data).slice(0, 800)}`, m)
  } catch (error) {
    console.error('[BingImg]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error consultando Bing Image:\n${msg}`, m)
  }
}

handler.help = ['bingimg <búsqueda>']
handler.tags = ['search']
handler.command = ['bingimg']

export default handler
