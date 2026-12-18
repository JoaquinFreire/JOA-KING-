import { evoGet, EvoGBError, sendEvoResult } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const query = String(text || '').trim()
  if (!query) {
    return conn.reply(m.chat, `❌ Ingresa una búsqueda.\nUso: *${usedPrefix}${command} <búsqueda>*\nEjemplo: *${usedPrefix}${command} flores*`, m)
  }

  await m.react('🔍')

  try {
    const result = await evoGet('/search/bingimage', { query })
    if (result.kind === 'media' || result.kind === 'json') {
      return sendEvoResult(conn, m.chat, result, {
        caption: `🔍 Bing Image: ${query}`,
        quoted: m,
      })
    }
    if (result.kind === 'text') {
      return conn.sendMessage(m.chat, { text: `🔍 *Bing Image: ${query}*\n\n${result.data}` }, { quoted: m })
    }
    return conn.reply(m.chat, `✅ Bing Image: ${JSON.stringify(result.data || result).slice(0, 800)}`, m)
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
