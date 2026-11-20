import { buildCallerBundle } from '../scripts/caller-share-bundle.js'

const handler = async (m, { conn, text, usedPrefix }) => {
  if (String(text || '').trim().toLowerCase() !== 'caller') {
    return conn.reply(m.chat, `Uso: ${usedPrefix}sharecode caller`, m)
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

handler.help = ['sharecode caller']
handler.tags = ['owner']
handler.command = ['sharecode']
handler.rowner = true

export default handler
