import { downloadContentFromMessage, downloadMediaMessage, normalizeMessageContent } from '@whiskeysockets/baileys'

const mediaTypes = ['imageMessage', 'audioMessage', 'videoMessage', 'documentMessage', 'stickerMessage']
const senderCopiesBySocket = new WeakMap()
const SENDER_COPY_WINDOW_MS = 5 * 60 * 1000
const SENDER_COPY_CACHE_MS = 24 * 60 * 60 * 1000
const MAX_SENDER_COPIES_PER_ID = 10
const MAX_SENDER_IDS_PER_SOCKET = 5000

const messageTimeMs = (message) => {
  const raw = message?.messageTimestamp ?? message?.timestamp
  const value = typeof raw?.toNumber === 'function' ? raw.toNumber() : Number(raw)
  return Number.isFinite(value) && value > 0 ? (value < 1e12 ? value * 1000 : value) : 0
}

const senderAliases = (message, conn) => [...new Set([
  message?.key?.participant,
  message?.key?.participantAlt,
  message?.sender,
  message?.key?.senderPn,
  message?.key?.remoteJid?.endsWith('@g.us') ? null : message?.key?.remoteJid,
].filter(Boolean).flatMap((jid) => {
  const raw = String(jid).replace(/:\d+(?=@)/, '').trim().toLowerCase()
  const decoded = conn?.decodeJid?.(raw)
  return [raw, decoded ? String(decoded).replace(/:\d+(?=@)/, '').trim().toLowerCase() : null].filter(Boolean)
}))]

const hasCredential = (value) => {
  if (typeof value === 'string') return value.trim().length > 0
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return value.byteLength > 0
  return Boolean(value)
}
const hasMediaCredentials = (media) => Boolean(
  hasCredential(media?.url) || hasCredential(media?.directPath) || hasCredential(media?.mediaKey),
)

const toRawMessageSnapshot = (message) => ({
  key: { ...(message?.key || {}) },
  message: message?.message || {},
  messageTimestamp: message?.messageTimestamp,
  pushName: message?.pushName,
  participant: message?.participant,
  verifiedBizName: message?.verifiedBizName,
  statusKind: message?.statusKind,
})

const getSenderCopyStore = (conn) => {
  let store = senderCopiesBySocket.get(conn)
  if (!store) {
    store = new Map()
    senderCopiesBySocket.set(conn, store)
  }
  return store
}

/** Cache recent ordinary media so a keyed sender copy can rescue a keyless view-once. */
export function rememberViewOnceSenderCopy(conn, message) {
  if (!conn || !message?.message || message.key?.fromMe) return false
  if (getViewOnceMediaFromMessage(message) || getViewOnceMediaFromOwnMessage(message)) return false
  const media = getQuotedMediaFromMessage(message)
  if (!media || !hasMediaCredentials(media.media)) return false
  const aliases = senderAliases(message, conn)
  if (!aliases.length) return false

  const record = { message: toRawMessageSnapshot(message), media, aliases, chat: message.key?.remoteJid || message.chat || '', timestamp: messageTimeMs(message) || Date.now() }
  const store = getSenderCopyStore(conn)
  for (const alias of aliases) {
    const recent = (store.get(alias) || []).filter((entry) => Date.now() - entry.timestamp <= SENDER_COPY_CACHE_MS && entry.message?.key?.id !== message.key?.id)
    recent.unshift(record)
    store.set(alias, recent.slice(0, MAX_SENDER_COPIES_PER_ID))
    while (store.size > MAX_SENDER_IDS_PER_SOCKET) store.delete(store.keys().next().value)
  }
  return true
}

/** Find the closest same-sender, same-type media copy received near a keyless view-once. */
export function findViewOnceSenderCopy(conn, sourceMessage, detectedMedia = null, windowMs = SENDER_COPY_WINDOW_MS) {
  if (!conn || !sourceMessage) return null
  const sourceMedia = detectedMedia || getViewOnceMediaFromMessage(sourceMessage) || getViewOnceMediaFromOwnMessage(sourceMessage)
  if (!sourceMedia) return null
  const store = getSenderCopyStore(conn)
  const aliases = senderAliases(sourceMessage, conn)
  const sourceTime = messageTimeMs(sourceMessage)
  const sourceChat = sourceMessage.key?.remoteJid || sourceMessage.chat || ''
  const sourceHash = sourceMedia.media?.fileSha256 ? Buffer.from(sourceMedia.media.fileSha256).toString('hex') : ''
  const unique = new Map()
  for (const alias of aliases) {
    for (const entry of store.get(alias) || []) {
      if (sourceMessage.key?.id && entry.message?.key?.id === sourceMessage.key.id) continue
      if (entry.media?.type !== sourceMedia.type || !hasMediaCredentials(entry.media.media)) continue
      const delta = sourceTime ? Math.abs(sourceTime - entry.timestamp) : Math.abs(Date.now() - entry.timestamp)
      if (delta > windowMs) continue
      const copyHash = entry.media.media?.fileSha256 ? Buffer.from(entry.media.media.fileSha256).toString('hex') : ''
      if (sourceHash && copyHash && sourceHash !== copyHash) continue
      const id = entry.message?.key?.id || `${entry.timestamp}:${entry.chat}`
      const score = delta - (entry.chat === sourceChat ? Math.min(windowMs / 4, 60_000) : 0)
      const current = unique.get(id)
      if (!current || score < current.score) unique.set(id, { ...entry, score })
    }
  }
  return [...unique.values()].sort((a, b) => a.score - b.score)[0] || null
}

export async function downloadViewOnceSenderCopy(conn, sourceMessage, detectedMedia = null) {
  const copy = findViewOnceSenderCopy(conn, sourceMessage, detectedMedia)
  if (!copy) return null
  const buffer = await downloadQuotedMedia(conn, copy.message, copy.media)
  return { ...copy, buffer }
}

/** Ask the linked phone for the original message when a quoted view-once is only a placeholder. */
export async function requestViewOnceResend(conn, sourceMessage, timeoutMs = 10_000) {
  const key = sourceMessage?.key
  if (!conn?.requestPlaceholderResend || !key?.id || !key?.remoteJid || !conn.ev?.on) return null
  const originalMedia = getQuotedMediaFromMessage(sourceMessage) || getViewOnceMediaFromMessage(sourceMessage)
  // WhatsApp's view_once_unavailable_fanout has no payload to resend. Baileys
  // explicitly ACKs and excludes that notification from placeholder resend.
  if (!hasCredential(originalMedia?.media?.mediaKey)) return null
  const resendData = {
    key: {
      remoteJid: key.remoteJid,
      fromMe: Boolean(key.fromMe),
      id: key.id,
      participant: key.participant,
      participantAlt: key.participantAlt,
    },
    messageTimestamp: sourceMessage.messageTimestamp,
    pushName: sourceMessage.pushName,
    participant: sourceMessage.participant,
    verifiedBizName: sourceMessage.verifiedBizName,
    statusKind: sourceMessage.statusKind,
  }

  const sameMessage = (candidate) => candidate?.key?.id === key.id &&
    String(candidate?.key?.remoteJid || '').replace(/:\d+(?=@)/, '').toLowerCase() ===
      String(key.remoteJid).replace(/:\d+(?=@)/, '').toLowerCase()
  return new Promise((resolve) => {
    let settled = false
    const finish = (message) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { conn.ev.off?.('messages.upsert', onUpsert) } catch {}
      resolve(message || null)
    }
    const onUpsert = ({ messages = [] } = {}) => {
      const recovered = messages.find((message) => {
        if (!sameMessage(message)) return false
        const media = getViewOnceMediaFromMessage(message) || getViewOnceMediaFromOwnMessage(message)
        return hasMediaCredentials(media?.media)
      })
      if (recovered) finish(recovered)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    conn.ev.on('messages.upsert', onUpsert)
    Promise.resolve(conn.requestPlaceholderResend(resendData.key, resendData)).catch(() => finish(null))
  })
}

export function unwrapViewOnce(message) {
  const visit = (current, inheritedViewOnce = false, seen = new Set()) => {
    if (!current || typeof current !== 'object' || seen.has(current)) return null
    seen.add(current)
    const currentViewOnce = inheritedViewOnce || current.viewOnce === true
    for (const key of ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'ephemeralMessage']) {
      const nested = current[key]?.message
      const result = visit(nested, currentViewOnce || key !== 'ephemeralMessage', seen)
      if (result) return result
    }
    const directType = mediaTypes.find((candidate) => current[candidate]?.viewOnce === true)
    if (directType) return { [directType]: current[directType] }
    const type = mediaTypes.find((candidate) => current[candidate])
    if (type && currentViewOnce) return current
    for (const value of Object.values(current)) {
      const result = visit(value, currentViewOnce, seen)
      if (result) return result
    }
    return null
  }
  return visit(message?.message || message?.msg || message)
}

export function getViewOnceMedia(message) {
  const unwrapped = unwrapViewOnce(message)
  if (!unwrapped) return null
  const type = mediaTypes.find((candidate) => unwrapped[candidate])
  return type ? { type, media: unwrapped[type] } : null
}

export function getViewOnceMediaFromMessage(message) {
  for (const candidate of [message?.message, message?.msg, message?.vM?.message, message?.mediaMessage, message]) {
    const media = getViewOnceMedia(candidate)
    if (media) return media
  }
  return null
}

// Quoted view-once messages are often reduced by WhatsApp to the inner media
// proto. Normalize the original WAMessage instead of relying on a viewOnce
// flag surviving inside contextInfo.quotedMessage.
export function getQuotedMediaFromMessage(message) {
  const content = normalizeMessageContent(message?.message || message?.msg || message)
  if (!content) return null
  const type = mediaTypes.find((candidate) => content[candidate])
  return type ? { type, media: content[type] } : null
}

export function getViewOnceMediaFromOwnMessage(message) {
  const visit = (current, inheritedViewOnce = false) => {
    if (!current || typeof current !== 'object') return null
    const viewOnce = inheritedViewOnce || current.viewOnce === true
    for (const key of ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'ephemeralMessage']) {
      const nested = current[key]?.message
      const result = visit(nested, viewOnce || key !== 'ephemeralMessage')
      if (result) return result
    }
    const directType = mediaTypes.find((candidate) => current[candidate]?.viewOnce === true)
    if (directType) return { type: directType, media: current[directType] }
    if (viewOnce) {
      const type = mediaTypes.find((candidate) => current[candidate])
      if (type) return { type, media: current[type] }
    }
    return null
  }

  return visit(message?.message || message?.msg || message)
}

export function getViewOnceText(message) {
  const visit = (current, inheritedViewOnce = false, seen = new Set()) => {
    if (!current || typeof current !== 'object' || seen.has(current)) return ''
    seen.add(current)
    const currentViewOnce = inheritedViewOnce || current.viewOnce === true
    for (const key of [
      'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'ephemeralMessage',
      'documentWithCaptionMessage', 'editedMessage', 'associatedChildMessage',
    ]) {
      const nested = current[key]?.message
      if (!nested) continue
      const isViewOnceWrapper = key.startsWith('viewOnceMessage')
      const result = visit(nested, currentViewOnce || isViewOnceWrapper, seen)
      if (result) return result
    }
    if (currentViewOnce) {
      const content = current.conversation || current.extendedTextMessage?.text ||
        current.imageMessage?.caption || current.videoMessage?.caption || current.documentMessage?.caption
      if (typeof content === 'string' && content.trim()) return content.trim()
    }
    return ''
  }
  return visit(message?.message || message?.msg || message)
}

export function getQuotedTextFromMessage(message) {
  const content = normalizeMessageContent(message?.message || message?.msg || message)
  if (!content) return ''
  const text = content.conversation || content.extendedTextMessage?.text ||
    content.imageMessage?.caption || content.videoMessage?.caption || content.documentMessage?.caption
  return typeof text === 'string' ? text.trim() : ''
}

export async function refreshViewOnceMedia(conn, sourceMessage, detectedMedia = null) {
  let media = detectedMedia || getViewOnceMediaFromMessage(sourceMessage)
  if (!media) throw new Error('El mensaje view once no contiene un medio reconocible.')
  if (media.media?.url || media.media?.directPath) return media
  if (!hasCredential(media.media?.mediaKey) || typeof conn?.updateMediaMessage !== 'function') {
    throw new Error('El view once guardado no tiene URL, directPath ni mediaKey para recuperar el archivo.')
  }
  const updatedMessage = await conn.updateMediaMessage(sourceMessage)
  media = getViewOnceMediaFromMessage(updatedMessage) || getViewOnceMediaFromMessage(sourceMessage)
  if (!media?.media?.url && !media?.media?.directPath) {
    throw new Error('WhatsApp no devolvió un enlace nuevo para el medio view once.')
  }
  return media
}

export async function downloadViewOnceMedia(media, type, conn = null, sourceMessage = null) {
  let streamError
  try {
    const stream = await downloadContentFromMessage(media, type.replace('Message', ''))
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    const buffer = Buffer.concat(chunks)
    if (buffer.length) return buffer
    streamError = new Error('El stream de Baileys no devolvio datos.')
  } catch (error) {
    streamError = error
  }

  if (sourceMessage) {
    try {
      const buffer = await downloadMediaMessage(sourceMessage, 'buffer', {}, {
        logger: conn?.logger || { info() {} },
        reuploadRequest: conn?.updateMediaMessage?.bind(conn),
      })
      const result = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || [])
      if (result.length) return result
      throw new Error('La descarga del mensaje original tampoco devolvio datos.')
    } catch (fallbackError) {
      throw new Error(`Fallaron las dos rutas de descarga del view once. Stream: ${streamError?.message || streamError}; mensaje original: ${fallbackError?.message || fallbackError}`, { cause: fallbackError })
    }
  }

  throw streamError
}

export async function downloadQuotedMedia(conn, sourceMessage, media) {
  if (!media?.media || !media.type) throw new Error('El mensaje citado no contiene un medio descargable.')
  let source = sourceMessage
  const requestReupload = async () => {
    if (!hasCredential(media.media.mediaKey) || typeof conn?.updateMediaMessage !== 'function') {
      throw new Error('WhatsApp no incluyó el enlace del medio y Baileys no pudo solicitar una copia al teléfono.')
    }
    source = await conn.updateMediaMessage(source) || source
    const refreshed = getQuotedMediaFromMessage(source)
    if (!refreshed?.media?.url && !refreshed?.media?.directPath) {
      throw new Error('WhatsApp no devolvió un enlace para descargar el medio. Comprueba que el teléfono vinculado conserve ese mensaje.')
    }
  }

  if (!media.media.url && !media.media.directPath) {
    await requestReupload()
  }

  const download = () => downloadMediaMessage(source, 'buffer', {}, {
    logger: conn?.logger || { info() {} },
    reuploadRequest: conn.updateMediaMessage?.bind(conn),
  })
  try {
    return await download()
  } catch (error) {
    // Baileys rc14 checks error.status, but its Boom HTTP errors expose
    // the status under error.output.statusCode. Retry those here explicitly.
    const status = error?.output?.statusCode || error?.status
    if (![403, 404, 410].includes(status)) throw error
    await requestReupload()
    return download()
  }
}
