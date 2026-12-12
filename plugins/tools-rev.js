import { normalizeMessageContent } from '@whiskeysockets/baileys'

const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
const digitsFrom = (value) => String(value || '').replace(/\D/g, '')

const getTarget = async (m, text) => {
  const mentioned = await m.mentionedJid
  if (Array.isArray(mentioned) && mentioned[0]) {
    const jid = normalizeJid(mentioned[0])
    return { jid, digits: digitsFrom(jid) }
  }
  const identifier = String(text || '').trim()
  if (/^@?\+?[\d\s().-]{5,25}$/.test(identifier)) {
    const digits = digitsFrom(identifier)
    return digits ? { jid: `${digits}@s.whatsapp.net`, digits } : null
  }
  const quotedSender = await m.quoted?.sender
  if (quotedSender) return { jid: normalizeJid(quotedSender), digits: digitsFrom(quotedSender) }
  return null
}

const getTargetAliases = (target, groupMetadata) => {
  const aliases = new Set([target.jid].filter(Boolean))
  const participants = Array.isArray(groupMetadata?.participants) ? groupMetadata.participants : []
  const targetDigits = target.digits
  for (const participant of participants) {
    const identities = [participant.id, participant.jid, participant.lid, participant.phoneNumber]
      .filter(Boolean).map(normalizeJid)
    const matches = identities.some((jid) => jid === target.jid || (targetDigits && digitsFrom(jid) === targetDigits))
    if (matches) for (const jid of identities) aliases.add(jid)
  }
  return aliases
}

const getAuthor = (cached) => normalizeJid(cached?.sender || cached?.key?.participant ||
  (!String(cached?.key?.remoteJid || '').endsWith('@g.us') ? cached?.key?.remoteJid : ''))

const handler = async (m, { conn, text, groupMetadata }) => {
  const mentioned = await m.mentionedJid
  const quotedSender = await m.quoted?.sender
  const target = await getTarget(m, text)
  if (!target) return conn.reply(m.chat, 'Responde a un mensaje de la persona o usa %rev @persona / %rev número.', m)

  const textWithoutMentions = String(text || '').replace(/@\d+/g, ' ').trim()
  const lastToken = textWithoutMentions.split(/\s+/).at(-1) || ''
  const index = (mentioned?.[0] || quotedSender) && /^[1-9]\d*$/.test(lastToken)
    ? Math.min(100, Number(lastToken))
    : 1

  const aliases = getTargetAliases(target, groupMetadata)
  const history = global.__antideleteMessages
  const seen = new Set()
  const deletedMessages = []
  if (history instanceof Map) {
    for (const [key, cached] of history) {
      const id = cached?.key?.id || cached?.id
      const chat = normalizeJid(cached?.key?.remoteJid || cached?.chat || cached?.remoteJid)
      if (!cached?.deletedAt || chat !== normalizeJid(m.chat) || !id || seen.has(id)) continue
      if (!aliases.has(getAuthor(cached))) continue
      seen.add(id)
      deletedMessages.push(cached)
    }
  }
  const previousMessage = deletedMessages
    .sort((a, b) => Number(b.deletedAt) - Number(a.deletedAt))[index - 1]
  if (!previousMessage?.message) {
    return conn.reply(m.chat, `No encontré el mensaje borrado número ${index} de esa persona en este chat.`, m)
  }
  const content = normalizeMessageContent(previousMessage.message)
  const image = content?.imageMessage
  const video = content?.videoMessage
  const media = image || video
  if (media) {
    if (typeof conn.downloadM !== 'function') throw new Error('La conexión no permite descargar los medios guardados.')
    const buffer = await conn.downloadM(media, image ? 'image' : 'video')
    if (!Buffer.isBuffer(buffer) || !buffer.length) {
      return conn.reply(m.chat, 'No pude descargar el medio guardado para recuperarlo.', m)
    }
    const payload = image
      ? { image: buffer, mimetype: image.mimetype, caption: image.caption }
      : { video: buffer, mimetype: video.mimetype, caption: video.caption, gifPlayback: Boolean(video.gifPlayback) }
    return conn.sendMessage(m.chat, payload, { quoted: m })
  }
  if (typeof conn.copyNForward !== 'function') throw new Error('La conexión no permite reenviar mensajes guardados.')
  return conn.copyNForward(m.chat, previousMessage, true)
}

handler.help = ['rev @persona [n] (1 = último mensaje borrado; 2 = anteúltimo; también responde a un mensaje y agrega n)']
handler.tags = ['tools']
handler.command = ['rev']
handler.group = true

export default handler
