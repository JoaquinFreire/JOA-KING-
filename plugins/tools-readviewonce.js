import {
  getQuotedMediaFromMessage,
  getViewOnceMediaFromMessage,
  getViewOnceText,
  getQuotedTextFromMessage,
  downloadQuotedMedia,
  downloadViewOnceSenderCopy,
  requestViewOnceResend,
} from '../lib/viewonce.js'
import { beginCommandExecution } from '../lib/command-execution.js'

const getSourceMessage = (m, conn) => {
  const quoted = m.quoted
  const context = m.msg?.contextInfo || m.message?.extendedTextMessage?.contextInfo || {}
  const id = context.stanzaId || quoted?.id
  const persistent = id && (
    global.__antideleteMessages?.get(`${m.chat}:${id}`) ||
    global.__antideleteMessages?.get(id)
  )
  const stored = id && [
    persistent,
    conn.chats?.[m.chat]?.messages?.[id],
    conn.chats?.[quoted?.sender]?.messages?.[id],
  ].find(message => message?.message && message?.key?.id === id)
  if (stored) return stored

  const base = quoted?.vM || {
    key: {},
    message: quoted?.message || quoted?.msg || quoted,
  }
  const key = {
    ...(base.key || {}),
    remoteJid: m.chat,
    id: id || base.key?.id,
    fromMe: quoted?.fromMe ?? base.key?.fromMe ?? false,
  }
  if (String(m.chat).endsWith('@g.us')) {
    key.participant = context.participant || quoted?.sender || base.key?.participant
  } else {
    delete key.participant
  }
  return { ...base, key, message: base.message || quoted?.message || quoted?.msg || quoted }
}

let handler = async (m, { conn, usedPrefix }) => {
  if (!m.quoted) {
    return conn.reply(m.chat, 'Responde a una imagen, video, audio o texto de una sola vez.', m)
  }

  const sourceMessage = getSourceMessage(m, conn)
  const media = getQuotedMediaFromMessage(sourceMessage) || getViewOnceMediaFromMessage(sourceMessage)
  const quotedText = getViewOnceText(sourceMessage) || getQuotedTextFromMessage(sourceMessage)
  if (!media && !quotedText) {
    return conn.reply(m.chat, 'No pude extraer el contenido citado. Responde directamente al mensaje de una sola vez e inténtalo otra vez.', m)
  }

  const execution = beginCommandExecution(m, 'readviewonce')
  if (!execution) return
  try {
    await m.react?.('⏳')
    if (!media) {
      await conn.sendMessage(m.chat, { text: quotedText }, { quoted: m })
    } else {
      let buffer
      let outputMedia = media.media
      try {
        buffer = await downloadQuotedMedia(conn, sourceMessage, media)
      } catch (directError) {
        const senderCopy = await downloadViewOnceSenderCopy(conn, sourceMessage, media).catch(() => null)
        if (senderCopy) {
          buffer = senderCopy.buffer
          outputMedia = senderCopy.media.media
        } else {
          const resent = await requestViewOnceResend(conn, sourceMessage)
          const resentMedia = resent && (getQuotedMediaFromMessage(resent) || getViewOnceMediaFromMessage(resent))
          if (!resentMedia) {
            throw new Error(`${directError?.message || 'Fallo la descarga directa.'} Baileys tampoco recibio una copia con claves al solicitar el reenvio del mensaje.`)
          }
          buffer = await downloadQuotedMedia(conn, resent, resentMedia)
          outputMedia = resentMedia.media
        }
      }
      if (media.type === 'videoMessage') {
        await conn.sendMessage(m.chat, {
          video: buffer,
          caption: outputMedia.caption || '',
          mimetype: outputMedia.mimetype || 'video/mp4',
        }, { quoted: m })
      } else if (media.type === 'imageMessage') {
        await conn.sendMessage(m.chat, { image: buffer, caption: outputMedia.caption || '' }, { quoted: m })
      } else if (media.type === 'audioMessage') {
        await conn.sendMessage(m.chat, {
          audio: buffer,
          mimetype: outputMedia.mimetype || 'audio/ogg; codecs=opus',
          ptt: outputMedia.ptt || false,
        }, { quoted: m })
      } else if (media.type === 'stickerMessage') {
        await conn.sendMessage(m.chat, { sticker: buffer }, { quoted: m })
      } else {
        await conn.sendMessage(m.chat, {
          document: buffer,
          fileName: outputMedia.fileName || 'view-once',
          mimetype: outputMedia.mimetype || 'application/octet-stream',
          caption: outputMedia.caption || '',
        }, { quoted: m })
      }
    }
    await m.react('✔️')
  } catch (e) {
    await m.react?.('✖️')
    await conn.reply(m.chat, `No se pudo recuperar el contenido citado.\n> ${e.message}\n> Usa *${usedPrefix}report* si el problema continúa.`, m)
  } finally {
    execution.finish()
  }
}

handler.help = ['read (responde a una imagen, video, audio o texto de una sola vez)']
handler.tags = ['tools']
handler.command = ['readviewonce', 'read', 'readvo']

export default handler
