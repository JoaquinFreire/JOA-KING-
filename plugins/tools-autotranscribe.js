import { transcribeAudio, warmUpTranscription } from '../lib/node-transcription.js'
export { warmUpTranscription }
const handledMessages = new Set()

function transcriptionFailure(error) {
  const detail = String(error?.message || error)
  if (/huggingface|download|connection|network|fetch failed/i.test(detail)) {
    return 'Whisper no pudo descargar su modelo inicial. Comprueba la conexión a Internet y el espacio disponible, y vuelve a enviar la nota.'
  }
  if (/ffmpeg|ENOENT/i.test(detail)) {
    return 'No se pudo preparar el audio. Verificá que FFmpeg esté instalado y disponible en el servidor.'
  }
  return `No se pudo transcribir esta nota de voz: ${detail.slice(0, 240)}`
}

const handler = () => {}

handler.before = async function (m, { conn, chat }) {
  if (!chat?.autoTranscribe || m.fromMe || m.mtype !== 'audioMessage' || m.msg?.ptt !== true) return

  const messageId = m.key?.id || m.id
  if (messageId && handledMessages.has(messageId)) return
  if (messageId) {
    handledMessages.add(messageId)
    if (handledMessages.size > 500) handledMessages.delete(handledMessages.values().next().value)
  }

  void (async () => {
    try {
      const audio = await m.download()
      if (!Buffer.isBuffer(audio) || audio.length === 0) throw new Error('Baileys no descargó el audio.')
      const text = (await transcribeAudio(audio)).trim()
      if (!text) {
        await conn.reply(m.chat, 'No detecté palabras en esta nota de voz.', m)
        return
      }
      await conn.reply(m.chat, `📝 Transcripción:\n${text}`, m)
    } catch (error) {
      console.error('[AUTO-TRANSCRIBE] Error:', error?.stack || error)
      await conn.reply(m.chat, transcriptionFailure(error), m).catch(() => {})
    }
  })()

  return true
}

handler.help = ['on autotranscribe', 'off autotranscribe']
handler.tags = ['tools']
handler.command = []

export default handler