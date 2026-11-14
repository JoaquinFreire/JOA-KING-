import { downloadContentFromMessage } from '@whiskeysockets/baileys'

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
  return visit(message)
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

export async function refreshViewOnceMedia(conn, sourceMessage, detectedMedia = null) {
  let media = detectedMedia || getViewOnceMediaFromMessage(sourceMessage)
  if (!media) throw new Error('El mensaje view once no contiene un medio reconocible.')
  if (media.media?.url || media.media?.directPath) return media
  if (!media.media?.mediaKey || typeof conn?.updateMediaMessage !== 'function') {
    throw new Error('El view once guardado no tiene URL, directPath ni mediaKey para recuperar el archivo.')
  }
  await conn.updateMediaMessage(sourceMessage)
  media = getViewOnceMediaFromMessage(sourceMessage)
  if (!media?.media?.url && !media?.media?.directPath) {
    throw new Error('WhatsApp no devolvió un enlace nuevo para el medio view once.')
  }
  return media
}

export async function downloadViewOnceMedia(media, type) {
  const stream = await downloadContentFromMessage(media, type.replace('Message', ''))
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}
