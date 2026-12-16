import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command, quoted }) => {
  const args = String(text || '').trim().split(/\s+/)
  const format = args[0]?.toLowerCase() || 'png'
  const width = args[1] || 'none'
  const height = args[2] || 'none'

  if (!['jpeg', 'png', 'webp', 'avif', 'tiff', 'gif', 'bmp', 'ico'].includes(format)) {
    return conn.reply(m.chat, `❌ Formato no válido. Usa: jpeg, png, webp, avif, tiff, gif, bmp, ico\nUso: *${usedPrefix}${command} <formato> [ancho] [alto]*`, m)
  }

  // Obtener imagen adjunta o citada
  let imageUrl = ''
  if (m.message && m.message.imageMessage) {
    imageUrl = m.message.imageMessage.url || ''
  } else if (quoted && quoted.message && quoted.message.imageMessage) {
    imageUrl = quoted.message.imageMessage.url || ''
  }

  if (!imageUrl) {
    return conn.reply(m.chat, `❌ Adjunta o cita una imagen.\nUso: *${usedPrefix}${command} <formato> [ancho] [alto]*\nEjemplo: *${usedPrefix}${command} webp 256 256*`, m)
  }

  await m.react('🔄')

  try {
    const result = await evoGet('/api/converter-img', {
      method: 'url',
      url: imageUrl,
      width,
      height,
      to: format
    })

    if (result.kind === 'media') {
      return conn.sendMessage(m.chat, { image: result.buffer, caption: `🖼️ Convertido a ${format.toUpperCase()}` }, { quoted: m })
    }
    if (result.kind === 'json') {
      const d = result.data
      const url = d.url || d.result_url || d.download_url || d.link
      if (url) {
        return conn.sendMessage(m.chat, { image: { url }, caption: `🖼️ Convertido a ${format.toUpperCase()}` }, { quoted: m })
      }
      return conn.reply(m.chat, `✅ Convertidor: ${JSON.stringify(d).slice(0, 800)}`, m)
    }
    return conn.reply(m.chat, `✅ Convertidor: ${JSON.stringify(result.data).slice(0, 800)}`, m)
  } catch (error) {
    console.error('[ConvertImg]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error convirtiendo imagen:\n${msg}`, m)
  }
}

handler.help = ['convertimg <formato> [ancho] [alto]']
handler.tags = ['convertidor']
handler.command = ['convertimg']

export default handler
