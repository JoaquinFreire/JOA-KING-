import { getViewOnceMediaFromMessage, getViewOnceMediaFromOwnMessage, getViewOnceText, getQuotedMediaFromMessage, downloadViewOnceMedia, refreshViewOnceMedia, rememberViewOnceSenderCopy, downloadViewOnceSenderCopy, downloadQuotedMedia, requestViewOnceResend } from '../lib/viewonce.js'
import { getPrimaryOwnerNumber } from '../lib/owner-management.js'
import { getCachedViewOnceBuffer } from '../lib/viewonce-cache.js'

const ownerLids = new Set(['114864672526580'])
const botLids = new Set(['29107664511194'])
const handledProtocolMessages = new Set()
const pendingViewOnceMedia = new Set()

const getOwnerNumbers = () => new Set((global.owner || []).map((number) => String(number).replace(/\D/g, '')).filter(Boolean))

export const formatViewOnceCaption = (mentionJid, chatName, timestamp) => {
  const numericTimestamp = Number(timestamp)
  const messageDate = new Date(Number.isFinite(numericTimestamp) && numericTimestamp > 0
    ? (numericTimestamp < 1e12 ? numericTimestamp * 1000 : numericTimestamp)
    : Date.now())
  const tag = mentionJid ? `@${mentionJid.split('@')[0]}` : '@desconocido'
  return `Tag: ${tag}\nChat: ${String(chatName || 'Chat privado').trim()}\nFecha: ${messageDate.toLocaleString('es-AR')}`
}

const getBotSettings = (conn) => {
  const data = global.db?.data
  if (!data) return {}
  const settings = data.settings || (data.settings = {})
  const botJid = conn?.user?.jid || conn?.user?.id || conn?.jid
  if (!botJid) return {}
  if (!settings[botJid] || typeof settings[botJid] !== 'object') settings[botJid] = {}
  return settings[botJid]
}

export const getViewOnceMediaKey = (sourceMessage, protocolKey) => {
  const remoteJid = String(sourceMessage?.key?.remoteJid || sourceMessage?.chat || protocolKey?.remoteJid || '')
    .replace(/:\d+(?=@)/, '')
    .toLowerCase()
  const messageId = sourceMessage?.key?.id || protocolKey?.id
  return remoteJid && messageId ? `${remoteJid}:${messageId}` : null
}

export const hasAlreadySentViewOnce = (conn, mediaKey) => {
  if (!mediaKey) return false
  const sent = getBotSettings(conn).captureViewOnceSent
  return Array.isArray(sent) && sent.includes(mediaKey)
}

export const rememberSentViewOnce = async (conn, mediaKey) => {
  if (!mediaKey) return
  const settings = getBotSettings(conn)
  const sent = Array.isArray(settings.captureViewOnceSent) ? settings.captureViewOnceSent : []
  settings.captureViewOnceSent = [...new Set([...sent, mediaKey])].slice(-1000)
  await global.db.write()
}

export const getQuotedViewOnceSource = (m) => {
  const quotedContext = [
    m?.msg,
    ...Object.values(m?.message || {}),
    ...Object.values(m?.msg || {}),
    m?.quoted?.msg,
    m?.quoted,
  ].map((content) => content?.contextInfo).find((context) => context?.quotedMessage && context?.stanzaId)
  const quotedMessage = quotedContext?.quotedMessage || m?.quoted?.vM?.message || m?.quoted?.message || m?.quoted?.mediaMessage
  const messageId = quotedContext?.stanzaId || m?.quoted?.id || m?.quoted?.key?.id
  if (!quotedMessage || !messageId) return null
  const media = getViewOnceMediaFromMessage(quotedMessage)
  if (!media) return null
  const sender = quotedContext?.participant || m?.quoted?.sender || m?.quoted?.key?.participant || m.sender
  return {
    media,
    sourceMessage: {
      key: { id: messageId, remoteJid: m.chat, participant: sender },
      chat: m.chat,
      sender,
      messageTimestamp: m?.quoted?.messageTimestamp || m?.quoted?.timestamp,
      message: quotedMessage,
    },
  }
}

export const resolveOwnerJids = async () => {
  const primaryOwnerNumber = getPrimaryOwnerNumber()
  if (primaryOwnerNumber) return [`${primaryOwnerNumber}@s.whatsapp.net`]
  return [...new Set([
    ...ownerLids,
    ...((global.ownerLids || []).map((lid) => String(lid).replace(/\D/g, ''))),
  ].filter(Boolean).map((lid) => `${lid}@lid`))]
}

export const sendToOwner = async (conn, destination, payload, options) => {
  try {
    return await conn.sendMessage(destination, payload, options)
  } catch (initialError) {
    const ownerLidJids = [...new Set([
      ...ownerLids,
      ...((global.ownerLids || []).map((lid) => String(lid).replace(/\D/g, ''))),
    ])].filter(Boolean).map((lid) => `${lid}@lid`)
    for (const ownerLid of ownerLidJids) {
      if (ownerLid === destination) continue
      try {
        return await conn.sendMessage(ownerLid, payload, options)
      } catch {}
    }
    throw initialError
  }
}

const getCachedOriginalMessage = async (conn, protocolKey) => {
  if (!protocolKey?.id) return null
  const cache = global.__antideleteMessages
  const cachedCandidates = [
    cache?.get(`${protocolKey.remoteJid || ''}:${protocolKey.id}`),
    cache?.get(protocolKey.id),
  ]
  const matchesProtocolKey = (candidate) => {
    if (candidate?.key?.id !== protocolKey.id) return false
    const cachedChat = String(candidate.key.remoteJid || candidate.chat || '')
    const protocolChat = String(protocolKey.remoteJid || '')
    return !cachedChat || !protocolChat || cachedChat.replace(/:\d+(?=@)/, '').toLowerCase() === protocolChat.replace(/:\d+(?=@)/, '').toLowerCase()
  }
  const cached = cachedCandidates.find(matchesProtocolKey)
  if (cached) return cached
  if (typeof conn.loadMessage !== 'function') return null
  try {
    const original = await conn.loadMessage(protocolKey.id)
    return matchesProtocolKey(original) ? original : null
  } catch (error) {
    console.warn(`[VIEW-ONCE] No se pudo recuperar el mensaje original ${protocolKey.id}:`, error?.message || error)
    return null
  }
}

const resolveGroupMetadata = async (conn, groupJid) => {
  if (!groupJid?.endsWith('@g.us')) return null
  return conn.chats?.[groupJid]?.metadata || null
}

const resolvePhoneNumber = async (conn, sourceMessage, protocolKey, groupMetadata) => {
  const groupCandidates = (groupMetadata?.participants || []).filter((participant) => {
    const messageSender = [
      sourceMessage?.key?.participant,
      sourceMessage?.sender,
      sourceMessage?.participant,
      protocolKey?.participant,
    ].filter(Boolean).map((jid) => String(jid).replace(/:\d+/g, '').toLowerCase())
    const participantIds = [participant?.id, participant?.jid, participant?.lid]
      .filter(Boolean)
      .map((jid) => String(jid).replace(/:\d+/g, '').toLowerCase())
    return participantIds.some((jid) => messageSender.includes(jid))
  })
  const candidates = [
    ...groupCandidates.flatMap((participant) => [participant?.phoneNumber, participant?.jid, participant?.id]),
    sourceMessage?.key?.senderPn,
    sourceMessage?.key?.remoteJidAlt,
    sourceMessage?.key?.participant,
    sourceMessage?.sender,
    sourceMessage?.participant,
    protocolKey?.participant,
    sourceMessage?.key?.remoteJid?.endsWith('@g.us') ? null : sourceMessage?.key?.remoteJid,
    protocolKey?.remoteJid?.endsWith('@g.us') ? null : protocolKey?.remoteJid,
  ].filter(Boolean)

  for (const candidate of candidates) {
    let jid = conn.decodeJid?.(String(candidate)) || String(candidate)
    if (jid.endsWith('@lid')) {
      try {
        jid = await conn.signalRepository?.lidMapping?.getPNForLID?.(jid) || jid
      } catch (error) {
        console.warn('[VIEW-ONCE] No se pudo resolver el número del remitente:', error?.message || error)
      }
    }
    const number = String(jid).split('@')[0].replace(/\D/g, '')
    if (number.length >= 7) return `+${number}`
  }
  return 'Número no disponible'
}

const resolveMentionJid = async (conn, sourceMessage, protocolKey, groupMetadata, senderNumber) => {
  const senderIds = [
    sourceMessage?.key?.participant,
    sourceMessage?.sender,
    sourceMessage?.participant,
    protocolKey?.participant,
  ].filter(Boolean).map((jid) => String(jid).replace(/:\d+/g, '').toLowerCase())
  const groupCandidates = (groupMetadata?.participants || []).filter((participant) =>
    [participant?.id, participant?.jid, participant?.lid]
      .filter(Boolean)
      .some((jid) => senderIds.includes(String(jid).replace(/:\d+/g, '').toLowerCase()))
  )
  const candidates = [
    ...groupCandidates.flatMap((participant) => [participant?.phoneNumber, participant?.jid, participant?.id, participant?.lid]),
    sourceMessage?.key?.senderPn,
    sourceMessage?.key?.remoteJidAlt,
    sourceMessage?.key?.participant,
    sourceMessage?.sender,
    sourceMessage?.participant,
    protocolKey?.participant,
    sourceMessage?.key?.remoteJid?.endsWith('@g.us') ? null : sourceMessage?.key?.remoteJid,
    protocolKey?.remoteJid?.endsWith('@g.us') ? null : protocolKey?.remoteJid,
  ].filter(Boolean)
  let lidFallback = null
  for (const candidate of candidates) {
    let jid = conn.decodeJid?.(String(candidate)) || String(candidate)
    if (jid.endsWith('@lid')) {
      lidFallback = lidFallback || jid
      try {
        const phoneJid = await conn.signalRepository?.lidMapping?.getPNForLID?.(jid)
        if (typeof phoneJid === 'string' && phoneJid) jid = phoneJid
      } catch (error) {
        console.warn('[VIEW-ONCE] No se pudo resolver la mención del remitente:', error?.message || error)
      }
    }
    if (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@c.us')) return jid
  }
  const digits = senderNumber.replace(/\D/g, '')
  return lidFallback || (digits.length >= 7 ? `${digits}@s.whatsapp.net` : null)
}

const isConfiguredOwner = async (conn, m, isROwner, isOwner) => {
  if (isROwner || isOwner || m.fromMe) return true
  const ownerNumbers = getOwnerNumbers()
  const configuredOwnerLids = new Set([
    ...ownerLids,
    ...((global.ownerLids || []).map((lid) => String(lid).replace(/\D/g, ''))),
    ...botLids,
  ])
  const candidates = [m.sender, m.key?.participant, m.key?.senderPn, m.key?.remoteJidAlt]
  const candidateNumbers = candidates.map((jid) => String(jid || '').replace(/\D/g, ''))
  if (candidateNumbers.some((number) => ownerNumbers.has(number) || configuredOwnerLids.has(number))) return true
  const botJids = [conn.user?.id, conn.user?.jid, conn.user?.lid]
  if (candidates.some((jid) => botJids.includes(jid))) return true
  if (typeof conn.onWhatsApp !== 'function') return false
  const resolved = await conn.onWhatsApp(m.sender).catch(() => [])
  return resolved.some(({ jid }) => ownerNumbers.has(String(jid || '').replace(/\D/g, '')))
}

const handler = async (m, { conn, text, command, isROwner, isOwner, chat }) => {
  const commandValue = (command || '').trim().toLowerCase()
  const textValue = (text || '').trim().toLowerCase()
  const isSetNoVerUna = ['set', 'edit'].includes(commandValue) && textValue === 'noveruna'
  const isInfoNoVerUna = commandValue === 'info' && textValue === 'noveruna'
  const isOnOffUnavez = ['on', 'off'].includes(commandValue) && ['noveruna', 'unavez', 'viewonce', 'view once'].includes(textValue)
  if (commandValue !== 'activarunavez' && !isOnOffUnavez && !isSetNoVerUna && !isInfoNoVerUna) return
  if (isInfoNoVerUna) {
    if (!isROwner) return conn.reply(m.chat, 'Solo el owner creador puede consultar el estado de noveruna.', m)
    const settings = getBotSettings(conn)
    const target = settings.captureViewOnceTarget
    const connections = [...new Set([conn, global.conn, ...(Array.isArray(global.conns) ? global.conns : [])].filter(Boolean))]
    const groupNames = new Map()
    const getGroupName = async (groupJid, state = {}) => {
      const storedName = state.subject || state.groupName || state.name
      if (storedName) return String(storedName).replace(/\s+/g, ' ').slice(0, 120)
      for (const connection of connections) {
        const cachedName = connection.chats?.[groupJid]?.subject || connection.chats?.[groupJid]?.name
        if (cachedName) return String(cachedName).replace(/\s+/g, ' ').slice(0, 120)
      }
      return 'Grupo (nombre no disponible)'
    }
    for (const [storedJid, state] of Object.entries(global.db.data.chats || {})) {
      const scopedSeparator = storedJid.lastIndexOf('::')
      const groupJid = scopedSeparator >= 0 ? storedJid.slice(scopedSeparator + 2) : storedJid
      if (!groupJid.endsWith('@g.us')) continue
      const group = groupNames.get(groupJid) || { enabled: false, state: state || {} }
      group.enabled = group.enabled || state?.captureViewOnce === true
      if (!group.state?.subject && (state?.subject || state?.groupName || state?.name)) group.state = state
      groupNames.set(groupJid, group)
    }
    const groupLines = []
    for (const [groupJid, state] of groupNames) {
      const groupName = await getGroupName(groupJid, state.state)
      groupLines.push(`${state.enabled ? '✅' : '❌'} ${groupName}`)
    }
    groupLines.sort((first, second) => first.localeCompare(second, 'es'))
    let destinationName = 'mensaje privado del owner (predeterminado)'
    if (target?.endsWith('@g.us')) {
      destinationName = await getGroupName(target, global.db.data.chats?.[target])
    } else if (target) {
      const userName = global.db.data.users?.[target]?.name || connections.map((connection) => connection.chats?.[target]?.name).find(Boolean)
      destinationName = userName ? String(userName).replace(/\s+/g, ' ').slice(0, 120) : 'chat privado configurado'
    }
    const reportLines = [
      'Estado de noveruna',
      `Destino: ${destinationName}`,
      'Grupos (✅ activo / ❌ desactivado):',
      ...(groupLines.length ? groupLines : ['ninguno.']),
    ]
    const chunks = []
    let currentChunk = ''
    for (const line of reportLines) {
      if (currentChunk && currentChunk.length + line.length + 1 > 3500) {
        chunks.push(currentChunk)
        currentChunk = ''
      }
      currentChunk += `${currentChunk ? '\n' : ''}${line}`
    }
    if (currentChunk) chunks.push(currentChunk)
    for (const [index, chunkText] of chunks.entries()) {
      await conn.reply(m.chat, chunkText, index === 0 ? m : undefined)
    }
    return
  }
  if (isSetNoVerUna) {
    if (!isROwner) return conn.reply(m.chat, 'Solo el owner creador puede configurar el destino de noveruna.', m)
    if (!m.chat || !/@(?:g\.us|s\.whatsapp\.net|c\.us|lid)$/.test(m.chat)) {
      return conn.reply(m.chat, 'No pude identificar este grupo o chat como destino.', m)
    }
    const settings = getBotSettings(conn)
    settings.captureViewOnceTarget = m.chat
    await global.db.write()
    return conn.reply(m.chat, `Destino de noveruna guardado en este ${m.chat.endsWith('@g.us') ? 'grupo' : 'chat privado'}.`, m)
  }
  const antiDeleteTargets = ['antidelete', 'antideleteprivate', 'antideleteprivado', 'antidelete private', 'antidelete privado']
  if ((commandValue === 'on' || commandValue === 'off') && antiDeleteTargets.includes(textValue)) return
  if (commandValue === 'on' && textValue === 'aternos') return
  if (!await isConfiguredOwner(conn, m, isROwner, isOwner)) return conn.reply(m.chat, 'Solo el dueño puede usar este comando.', m)

  const value = isOnOffUnavez ? commandValue : textValue
  const targetChat = chat || global.db.data.chats[m.chat] || (global.db.data.chats[m.chat] = {})
  const captureTarget = getBotSettings(conn).captureViewOnceTarget
  const destination = /^(destino|destination)\s+(bot|owner)$/.exec(value)
  if (destination) return conn.reply(m.chat, `El destino actual de noveruna es ${captureTarget || 'el owner'}.`, m)
  if (!['on', 'off', 'enable', 'disable', 'activar', 'desactivar'].includes(value)) {
    const status = targetChat.captureViewOnce ? 'activado' : 'desactivado'
    return conn.reply(m.chat, `Usa %on noveruna o %off noveruna.\nEstado actual: ${status}\nDestino: ${captureTarget || 'owner'}. El creador puede cambiarlo con %edit noveruna.`, m)
  }

  const enabled = ['on', 'enable', 'activar'].includes(value)
  targetChat.captureViewOnce = enabled
  await global.db.write()
  return conn.reply(
    m.chat,
    enabled
      ? `Captura de mensajes de una sola vez activada en este chat. Se reenviaran a ${getBotSettings(conn).captureViewOnceTarget || 'el owner'}.`
      : 'Captura de mensajes de una sola vez desactivada en este chat.',
    m
  )
}

handler.all = async function (m, context = {}) {
  const conn = context.conn || this
  const chat = context.chat
  if (!conn?.user && !conn?.jid) return
  if (!m?.key?.id || m.fromMe || m.key.fromMe) return
  if (m.key.remoteJid === 'status@broadcast') return
  const media = getViewOnceMediaFromMessage(m) || getViewOnceMediaFromOwnMessage(m)
  const text = getViewOnceText(m)
  if (!media && !text) {
    rememberViewOnceSenderCopy(conn, m)
    return
  }
  if (!chat?.captureViewOnce) return

  const mediaKey = getViewOnceMediaKey(m)
  if (!mediaKey || handledProtocolMessages.has(mediaKey) || pendingViewOnceMedia.has(mediaKey) || hasAlreadySentViewOnce(conn, mediaKey)) return
  pendingViewOnceMedia.add(mediaKey)
  try {
    const configuredTarget = getBotSettings(conn).captureViewOnceTarget
    const destination = configuredTarget || (await resolveOwnerJids())[0]
    if (!destination) throw new Error('No pude determinar el destino privado del owner.')

    const groupMetadata = await resolveGroupMetadata(conn, m.chat)
    const chatName = groupMetadata?.subject || conn.chats?.[m.chat]?.subject || m.chat
    const senderNumber = await resolvePhoneNumber(conn, m, m.key, groupMetadata)
    const mentionJid = await resolveMentionJid(conn, m, m.key, groupMetadata, senderNumber)
    const attribution = formatViewOnceCaption(mentionJid, chatName, m.messageTimestamp)
    const mentionOptions = mentionJid ? { mentions: [mentionJid] } : {}

    if (media) {
      let sourceMedia
      let sourceType
      let buffer
      try {
        buffer = await getCachedViewOnceBuffer(m.chat, m.key.id)
        if (buffer) {
          sourceMedia = media.media
          sourceType = media.type
        } else {
          const refreshed = await refreshViewOnceMedia(conn, m, media)
          buffer = await downloadViewOnceMedia(refreshed.media, refreshed.type, conn, m)
          sourceMedia = refreshed.media
          sourceType = refreshed.type
        }
      } catch (directError) {
        const senderCopy = await downloadViewOnceSenderCopy(conn, m, media).catch(() => null)
        if (senderCopy) {
          buffer = senderCopy.buffer
          sourceMedia = senderCopy.media.media
          sourceType = senderCopy.media.type
        } else {
          const resent = await requestViewOnceResend(conn, m)
          const resentMedia = resent && (getQuotedMediaFromMessage(resent) || getViewOnceMediaFromMessage(resent))
          if (resentMedia) {
            buffer = await downloadQuotedMedia(conn, resent, resentMedia)
            sourceMedia = resentMedia.media
            sourceType = resentMedia.type
          } else {
            const declaredLength = Number(media.media?.fileLength?.low ?? media.media?.fileLength) || 0
            console.warn(`[VIEW-ONCE] ${mediaKey}: sin mediaKey/url/directPath ni copia del remitente o reenvio del telefono (fileLength=${declaredLength} B; descarga=${directError?.message || 'fallida'}).`)
            return
          }
        }
      }
      const caption = [attribution, sourceMedia.caption].filter(Boolean).join('\n\n')
      let payload
      if (sourceType === 'imageMessage') payload = { image: buffer, caption, ...mentionOptions }
      else if (sourceType === 'videoMessage') payload = { video: buffer, caption, mimetype: sourceMedia.mimetype || 'video/mp4', ...mentionOptions }
      else if (sourceType === 'audioMessage') payload = { audio: buffer, mimetype: sourceMedia.mimetype || 'audio/ogg; codecs=opus', ptt: sourceMedia.ptt || false }
      else if (sourceType === 'stickerMessage') payload = { sticker: buffer }
      else payload = { document: buffer, fileName: sourceMedia.fileName || 'view-once', mimetype: sourceMedia.mimetype || 'application/octet-stream', caption, ...mentionOptions }
      await sendToOwner(conn, destination, payload)
    } else {
      await sendToOwner(conn, destination, { text: `${attribution}\n\n${text}`, ...mentionOptions })
    }

    handledProtocolMessages.add(mediaKey)
    if (handledProtocolMessages.size > 1000) handledProtocolMessages.delete(handledProtocolMessages.values().next().value)
    await rememberSentViewOnce(conn, mediaKey)
    console.log(`[VIEW-ONCE] Capturado y reenviado ${media ? media.type : 'texto'} chat=${m.chat} destino=${destination}`)
  } catch (error) {
    console.error(`[VIEW-ONCE] No se pudo capturar ${mediaKey}:`, error?.stack || error)
  } finally {
    pendingViewOnceMedia.delete(mediaKey)
  }
}

handler.help = ['on noveruna', 'off noveruna', 'edit noveruna', 'set noveruna', 'info noveruna', 'activarunavez on/off']
handler.tags = ['owner']
handler.command = ['activarunavez', /^on$/, /^off$/, /^set$/, /^edit$/, /^info$/]

export default handler
