import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const type = String(text || '').trim() || ''

  await m.react('🔞')

  try {
    const params = type ? { type } : {}
    const result = await evoGet('/porn/image/gay', params)

    if (result.kind === 'media') {
      return conn.sendMessage(m.chat, { image: result.buffer, caption: `🔞 *Image Porn Gay*${type ? ` - Tipo: ${type}` : ''}` }, { quoted: m })
    }
    if (result.kind === 'json') {
      const d = result.data
      const url = d.url || d.image || d.file_url || d.link || ''
      if (url) {
        return conn.sendMessage(m.chat, { image: { url }, caption: `🔞 *Image Porn Gay*${type ? ` - Tipo: ${type}` : ''}` }, { quoted: m })
      }
      const texto = JSON.stringify(d).slice(0, 1000)
      return conn.reply(m.chat, `🔞 *Image Porn Gay*${type ? ` - Tipo: ${type}` : ''}\n\n${texto}`, m)
    }
    if (result.kind === 'text') {
      return conn.reply(m.chat, `🔞 *Image Porn Gay*${type ? ` - Tipo: ${type}` : ''}\n\n${result.data}`, m)
    }
    return conn.reply(m.chat, `🔞 *Image Porn Gay*${type ? ` - Tipo: ${type}` : ''}\n\n✅ Contenido obtenido (formato no reconocido).`, m)
  } catch (error) {
    console.error('[PornGay]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error en Image Porn Gay:\n${msg}`, m)
  }
}

handler.help = ['porngay [type]']
handler.tags = ['nsfw']
handler.command = ['porngay']

export default handler
