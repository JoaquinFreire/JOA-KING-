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
import { getCachedViewOnceEntry } from '../lib/viewonce-cache.js'

const getSourceMessage = (m, conn) => {
  const quoted = m.quoted
  const context = m.msg?.contextInfo || m.message?.extendedTextMessage?.contextInfo || {}
  const id = context.stanzaId || quoted?.id
  // Match GhostSaver's manual .vv path: download the quotedMessage carried by
  // this exact reply before consulting reconstructed/cached messages.
  const directQuote = context.quotedMessage && id ? {
    key: {
      remoteJid: m.chat,
      id,
      fromMe: false,
      ...(String(m.chat).endsWith('@g.us') && context.participant ? { participant: context.participant } : {}),
    },
    message: context.quotedMessage,
  } : null
  const persistent = id && (
    global.__antideleteMessages?.get(`${m.chat}:${id}`) ||
    global.__antideleteMessages?.get(id)
  )
  const candidates = [
    directQuote,
    quoted?.vM,
    persistent,
    conn.chats?.[m.chat]?.messages?.[id],
    conn.chats?.[quoted?.sender]?.messages?.[id],
  ].filter(message => message?.message && (!id || message?.key?.id === id))
  const credentialScore = (message) => {
    const media = getQuotedMediaFromMessage(message) || getViewOnceMediaFromMessage(message)
    return Number(Boolean(media?.media?.url)) + Number(Boolean(media?.media?.directPath)) +
      Number(Boolean(media?.media?.mediaKey && (media.media.mediaKey.byteLength ?? media.media.mediaKey.length ?? 1) > 0))
  }
  candidates.sort((first, second) => credentialScore(second) - credentialScore(first))
  if (candidates.length) return candidates[0]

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

  const quotedSource = getSourceMessage(m, conn)
  const cachedEntry = await getCachedViewOnceEntry(m.chat, quotedSource.key?.id || m.quoted?.id)
  const sourceMessage = cachedEntry?.message || quotedSource
  const media = cachedEntry?.media || getQuotedMediaFromMessage(sourceMessage) || getViewOnceMediaFromMessage(sourceMessage)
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
        buffer = cachedEntry?.buffer
          || await downloadQuotedMedia(conn, sourceMessage, media)
      } catch (directError) {
        const senderCopy = await downloadViewOnceSenderCopy(conn, sourceMessage, media).catch(() => null)
        if (senderCopy) {
          buffer = senderCopy.buffer
          outputMedia = senderCopy.media.media
        } else {
          const resent = await requestViewOnceResend(conn, sourceMessage)
          const resentMedia = resent && (getQuotedMediaFromMessage(resent) || getViewOnceMediaFromMessage(resent))
          if (!resentMedia) {
            const mediaKey = media.media?.mediaKey
            const hasMediaKey = typeof mediaKey === 'string'
              ? mediaKey.trim().length > 0
              : Boolean(mediaKey && (mediaKey.byteLength ?? mediaKey.length ?? 1) > 0)
            const canRequestResend = typeof conn.requestPlaceholderResend === 'function'
            throw new Error(!hasMediaKey
              ? 'La cita cruda tampoco trae mediaKey, URL ni directPath. No esperé el reenvío porque WhatsApp/Baileys no admite pedirlo para un aviso view-once vacío.'
              : canRequestResend
                ? `${directError?.message || 'Falló la descarga directa.'} El teléfono no devolvió una copia con claves al pedir el reenvío.`
                : 'La cita tiene mediaKey, pero esta sesión de Baileys no expone requestPlaceholderResend.')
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
