import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, usedPrefix, command }) => {
  await m.react('🔞')

  try {
    const result = await evoGet('/nsfw/random/femboy', {})

    if (result.kind === 'media') {
      return conn.sendMessage(m.chat, { image: result.buffer, caption: '🔞 *Femboy Anime (Random)*' }, { quoted: m })
    }
    if (result.kind === 'json') {
      const d = result.data
      const url = d.url || d.image || d.file_url || d.link || ''
      if (url) {
        return conn.sendMessage(m.chat, { image: { url }, caption: '🔞 *Femboy Anime (Random)*' }, { quoted: m })
      }
      const texto = JSON.stringify(d).slice(0, 1000)
      return conn.reply(m.chat, `🔞 *Femboy Anime (Random)*\n\n${texto}`, m)
    }
    if (result.kind === 'text') {
      return conn.reply(m.chat, `🔞 *Femboy Anime (Random)*\n\n${result.data}`, m)
    }
    return conn.reply(m.chat, `🔞 *Femboy Anime (Random)*\n\n✅ Contenido obtenido (formato no reconocido).`, m)
  } catch (error) {
    console.error('[Femboy]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error en Femboy Anime:\n${msg}`, m)
  }
}

handler.help = ['femboy']
handler.tags = ['nsfw']
handler.command = ['femboy']

export default handler
