import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command, quoted }) => {
  let url = String(text || '').trim()

  // Si no hay texto, intentar usar imagen citada o adjunta
  if (!url) {
    if (m.message && m.message.imageMessage) {
      url = m.message.imageMessage.url || ''
    } else if (quoted && quoted.message && quoted.message.imageMessage) {
      url = quoted.message.imageMessage.url || ''
    }
  }

  if (!url || !/^https?:\/\//i.test(url)) {
    return conn.reply(m.chat, `❌ Adjunta/cita una imagen o envía una URL.\nUso: *${usedPrefix}${command} [url_imagen]*`, m)
  }

  await m.react('🔍')

  try {
    const result = await evoGet('/nsfw/detect-free', { url })

    if (result.kind === 'json') {
      const d = result.data
      const isNsfw = d.is_nsfw ?? d.nsfw ?? d.detected ?? d.unsafe ?? false
      const confidence = d.confidence ?? d.score ?? d.probability ?? 'N/A'
      const label = d.label ?? d.category ?? d.result ?? 'Desconocido'
      const texto = `🔞 *Detector NSFW Lite*\n\n📊 Resultado: ${isNsfw ? '⚠️ NSFW detectado' : '✅ Contenido seguro'}\n🏷️ Categoría: ${label}\n📈 Confianza: ${confidence}`
      return conn.reply(m.chat, texto, m)
    }
    if (result.kind === 'text') {
      return conn.reply(m.chat, `🔞 *Detector NSFW Lite*\n\n${result.data}`, m)
    }
    return conn.reply(m.chat, `🔞 *Detector NSFW Lite*\n\n✅ Análisis completado (formato no reconocido).`, m)
  } catch (error) {
    console.error('[DetectNsfw]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error en Detector NSFW:\n${msg}`, m)
  }
}

handler.help = ['detectnsfw [url_imagen]']
handler.tags = ['nsfw']
handler.command = ['detectnsfw']

export default handler
