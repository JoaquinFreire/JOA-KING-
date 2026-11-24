import { buildCallerBundle } from '../scripts/caller-share-bundle.js'
import { buildStickerAudioShareBundle } from '../scripts/sticker-audio-share-bundle.js'

const handler = async (m, { conn, text, usedPrefix }) => {
  const share = String(text || '').trim().toLowerCase()
  if (share === 'stickeraudio') {
    try {
      const bundle = await buildStickerAudioShareBundle()
      return conn.sendMessage(m.chat, {
        document: bundle,
        fileName: 'stickeraudio.js',
        mimetype: 'application/javascript',
        caption: 'Plugin autocontenido para generar stickers con audio. Requiere Node.js 20+, FFmpeg/FFprobe en PATH y @whiskeysockets/baileys. Copiá el archivo a la carpeta de plugins y reiniciá el bot.'
      }, { quoted: m })
    } catch (error) {
      console.error('[SHARECODE] No se pudo crear stickeraudio.js:', error)
      return conn.reply(m.chat, `No pude crear el archivo del sticker con audio: ${error?.message || String(error)}`, m)
    }
  }
  if (share !== 'caller') {
    return conn.reply(m.chat, `Uso: ${usedPrefix}sharecode caller | ${usedPrefix}sharecode stickeraudio`, m)
  }

  try {
    const bundle = await buildCallerBundle()
    return conn.sendMessage(m.chat, {
      document: bundle,
      fileName: 'caller-completo.js',
      mimetype: 'application/javascript',
      caption: 'Caller completo: llamadas directas y grupales, audio y música. Requiere Node.js 20+, ffmpeg y los paquetes indicados al inicio del archivo.'
    }, { quoted: m })
  } catch (error) {
    console.error('[SHARECODE] No se pudo crear caller-completo.js:', error)
    return conn.reply(m.chat, `No pude crear el archivo Caller: ${error?.message || String(error)}`, m)
  }
}

handler.help = ['sharecode caller', 'sharecode stickeraudio']
handler.tags = ['owner']
handler.command = ['sharecode']
handler.rowner = true

export default handler
