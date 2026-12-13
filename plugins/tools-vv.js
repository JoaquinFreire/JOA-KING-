import fs from 'node:fs/promises'
import path from 'node:path'
import {
  getQuotedMediaFromMessage,
  getViewOnceMediaFromMessage,
  downloadQuotedMedia,
  downloadViewOnceSenderCopy,
  requestViewOnceResend,
} from '../lib/viewonce.js'
import { getCachedViewOnceEntry } from '../lib/viewonce-cache.js'

const SAVE_DIR = path.join(process.cwd(), 'data', 'viewonce')
const mediaTypes = {
  imageMessage: { folder: 'fotos', extension: '.jpg' },
  videoMessage: { folder: 'videos', extension: '.mp4' },
  audioMessage: { folder: 'audios', extension: '.ogg' },
  stickerMessage: { folder: 'stickers', extension: '.webp' },
}

function getQuotedSource(m, conn) {
  const context = m.msg?.contextInfo || m.message?.extendedTextMessage?.contextInfo || {}
  const id = context.stanzaId || m.quoted?.id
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
    m.quoted?.vM,
    persistent,
    conn.chats?.[m.chat]?.messages?.[id],
    conn.chats?.[m.quoted?.sender]?.messages?.[id],
  ].filter(message => message?.message && (!id || message.key?.id === id))

  const credentialScore = message => {
    const media = getQuotedMediaFromMessage(message) || getViewOnceMediaFromMessage(message)
    return Number(Boolean(media?.media?.url)) + Number(Boolean(media?.media?.directPath)) +
      Number(Boolean(media?.media?.mediaKey))
  }
  candidates.sort((a, b) => credentialScore(b) - credentialScore(a))
  if (candidates.length) return candidates[0]

  const base = m.quoted?.vM || { key: {}, message: m.quoted?.message || m.quoted?.msg || m.quoted }
  const key = {
    ...(base.key || {}),
    remoteJid: m.chat,
    id: id || base.key?.id,
    fromMe: m.quoted?.fromMe ?? base.key?.fromMe ?? false,
  }
  if (String(m.chat).endsWith('@g.us')) {
    key.participant = context.participant || m.quoted?.sender || base.key?.participant
  } else {
    delete key.participant
  }
  return { ...base, key, message: base.message || m.quoted?.message || m.quoted?.msg || m.quoted }
}

function senderFolder(message, context) {
  const candidates = [message?.key?.participant, context?.participant, message?.key?.remoteJid]
  for (const candidate of candidates) {
    const jid = String(candidate || '').replace(/:\d+(?=@)/, '')
    if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@c.us')) continue
    const number = jid.split('@')[0].replace(/\D/g, '')
    if (/^\d{8,15}$/.test(number)) return number
  }
  return 'desconocido'
}

function getBotJid(conn) {
  const jid = conn.decodeJid?.(conn.user?.jid || conn.user?.id || conn.jid || '') ||
    conn.user?.jid || conn.user?.id || conn.jid || ''
  return String(jid).replace(/:\d+(?=@)/, '')
}

let handler = async (m, { conn }) => {
  if (!m.quoted) return conn.reply(m.chat, 'Responde a una foto, video, audio o sticker de una sola vista con *vv*.', m)

  const context = m.msg?.contextInfo || m.message?.extendedTextMessage?.contextInfo || {}
  const quoted = getQuotedSource(m, conn)
  const id = quoted.key?.id || m.quoted?.id
  const cached = await getCachedViewOnceEntry(m.chat, id)
  const source = cached?.message || quoted
  let media = cached?.media || getQuotedMediaFromMessage(source) || getViewOnceMediaFromMessage(source)
  if (!media) return conn.reply(m.chat, 'No pude reconocer el contenido. Responde directamente al view once e intenta otra vez.', m)

  await m.react?.('⏳')
  try {
    let buffer = cached?.buffer
    let outputMedia = media.media
    if (!buffer) {
      try {
        buffer = await downloadQuotedMedia(conn, source, media)
      } catch (directError) {
        const senderCopy = await downloadViewOnceSenderCopy(conn, source, media).catch(() => null)
        if (senderCopy) {
          buffer = senderCopy.buffer
          media = senderCopy.media
          outputMedia = senderCopy.media.media
        } else {
          const resent = await requestViewOnceResend(conn, source)
          const resentMedia = resent && (getQuotedMediaFromMessage(resent) || getViewOnceMediaFromMessage(resent))
          if (!resentMedia) throw directError
          buffer = await downloadQuotedMedia(conn, resent, resentMedia)
          media = resentMedia
          outputMedia = resentMedia.media
        }
      }
    }
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('WhatsApp devolvió un archivo vacío.')

    const kind = mediaTypes[media.type]
    if (!kind) throw new Error(`Tipo de contenido no compatible: ${media.type}`)
    const folder = path.join(SAVE_DIR, senderFolder(source, context), kind.folder)
    await fs.mkdir(folder, { recursive: true, mode: 0o700 })
    const prefix = 'JOA-KING'
    let index = (await fs.readdir(folder)).filter(name => name.startsWith(`${prefix}_`) && name.endsWith(kind.extension)).length + 1
    let filePath = path.join(folder, `${prefix}_${String(index).padStart(2, '0')}${kind.extension}`)
    while (true) {
      try {
        await fs.writeFile(filePath, buffer, { flag: 'wx', mode: 0o600 })
        break
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
        index++
        filePath = path.join(folder, `${prefix}_${String(index).padStart(2, '0')}${kind.extension}`)
      }
    }

    const botJid = getBotJid(conn)
    if (!botJid) throw new Error('No pude determinar el chat privado del bot para enviar la copia.')
    const caption = outputMedia.caption || ''
    const payload = media.type === 'imageMessage'
      ? { image: buffer, caption }
      : media.type === 'videoMessage'
        ? { video: buffer, caption, mimetype: outputMedia.mimetype || 'video/mp4' }
        : media.type === 'audioMessage'
          ? { audio: buffer, mimetype: outputMedia.mimetype || 'audio/ogg; codecs=opus', ptt: outputMedia.ptt || false }
          : { sticker: buffer }
    await conn.sendMessage(botJid, payload)
    await m.react?.('✅')
  } catch (error) {
    await m.react?.('❌')
    await conn.reply(m.chat, `No pude guardar el view once.\n> ${error?.message || error}`, m)
  }
}

handler.help = ['vv (responde a una foto, video, audio o sticker de una sola vista)']
handler.tags = ['tools']
handler.command = ['vv', 'viewonce', 'vo', 'ver']
handler.owner = true

export default handler
