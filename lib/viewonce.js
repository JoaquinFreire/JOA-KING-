import { downloadContentFromMessage, downloadMediaMessage, normalizeMessageContent } from '@whiskeysockets/baileys'

const mediaTypes = ['imageMessage', 'audioMessage', 'videoMessage', 'documentMessage', 'stickerMessage']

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
  if (!media.media?.mediaKey || typeof conn?.updateMediaMessage !== 'function') {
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
    if (!media.media.mediaKey || typeof conn?.updateMediaMessage !== 'function') {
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
