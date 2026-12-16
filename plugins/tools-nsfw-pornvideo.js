import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, usedPrefix, command }) => {
  await m.react('🔞')

  try {
    const result = await evoGet('/porn/video/gay', {})

    if (result.kind === 'media') {
      return conn.sendMessage(m.chat, { video: result.buffer, caption: '🔞 *Video Porn Gay (Random)*' }, { quoted: m })
    }
    if (result.kind === 'json') {
      const d = result.data
      const url = d.url || d.video || d.file_url || d.link || ''
      if (url) {
        return conn.sendMessage(m.chat, { video: { url }, caption: '🔞 *Video Porn Gay (Random)*' }, { quoted: m })
      }
      const texto = JSON.stringify(d).slice(0, 1000)
      return conn.reply(m.chat, `🔞 *Video Porn Gay (Random)*\n\n${texto}`, m)
    }
    if (result.kind === 'text') {
      return conn.reply(m.chat, `🔞 *Video Porn Gay (Random)*\n\n${result.data}`, m)
    }
    return conn.reply(m.chat, `🔞 *Video Porn Gay (Random)*\n\n✅ Contenido obtenido (formato no reconocido).`, m)
  } catch (error) {
    console.error('[PornVideo]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error en Video Porn Gay:\n${msg}`, m)
  }
}

handler.help = ['pornvideo']
handler.tags = ['nsfw']
handler.command = ['pornvideo']

export default handler
