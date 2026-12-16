import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const type = String(text || '').trim() || ''

  await m.react('🔞')

  try {
    const params = type ? { type } : {}
    const result = await evoGet('/nsfw/random/hentai', params)

    if (result.kind === 'media') {
      return conn.sendMessage(m.chat, { image: result.buffer, caption: `🔞 *Hentai (Random)*${type ? ` - Tipo: ${type}` : ''}` }, { quoted: m })
    }
    if (result.kind === 'json') {
      const d = result.data
      const url = d.url || d.image || d.file_url || d.link || ''
      if (url) {
        return conn.sendMessage(m.chat, { image: { url }, caption: `🔞 *Hentai (Random)*${type ? ` - Tipo: ${type}` : ''}` }, { quoted: m })
      }
      const texto = JSON.stringify(d).slice(0, 1000)
      return conn.reply(m.chat, `🔞 *Hentai (Random)*${type ? ` - Tipo: ${type}` : ''}\n\n${texto}`, m)
    }
    if (result.kind === 'text') {
      return conn.reply(m.chat, `🔞 *Hentai (Random)*${type ? ` - Tipo: ${type}` : ''}\n\n${result.data}`, m)
    }
    return conn.reply(m.chat, `🔞 *Hentai (Random)*${type ? ` - Tipo: ${type}` : ''}\n\n✅ Contenido obtenido (formato no reconocido).`, m)
  } catch (error) {
    console.error('[Hentai]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error en Hentai:\n${msg}`, m)
  }
}

handler.help = ['hentai [type]']
handler.tags = ['nsfw']
handler.command = ['hentai']

export default handler
