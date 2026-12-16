import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command, quoted }) => {
  let imageUrl = ''
  if (m.message && m.message.imageMessage) {
    imageUrl = m.message.imageMessage.url || ''
  } else if (quoted && quoted.message && quoted.message.imageMessage) {
    imageUrl = quoted.message.imageMessage.url || ''
  } else if (String(text || '').trim()) {
    imageUrl = String(text || '').trim()
  }

  if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) {
    return conn.reply(m.chat, `❌ Adjunta/cita una imagen o envía una URL.\nUso: *${usedPrefix}${command} [url_imagen]*`, m)
  }

  await m.react('🔍')

  try {
    const result = await evoGet('/tools/ocr', {
      method: 'url',
      url: imageUrl,
      model: 'ocr-normal',
      lang: 'es'
    })

    if (result.kind === 'json') {
      const d = result.data
      const texto = d.text || d.resultado || d.contenido || JSON.stringify(d).slice(0, 1200)
      return conn.reply(m.chat, `🔍 *OCR (EvoGB - Normal)*\n\n${texto}`, m)
    }
    if (result.kind === 'text') {
      return conn.reply(m.chat, `🔍 *OCR (EvoGB - Normal)*\n\n${result.data}`, m)
    }
    return conn.reply(m.chat, `🔍 *OCR (EvoGB - Normal)*\n\n${JSON.stringify(result.data).slice(0, 1200)}`, m)
  } catch (error) {
    console.error('[OCR]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error en OCR:\n${msg}`, m)
  }
}

handler.help = ['ocr [url_imagen]']
handler.tags = ['utilidades']
handler.command = ['ocr']

export default handler
