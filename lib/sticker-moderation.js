import { normalizeMessageContent } from '@whiskeysockets/baileys'

const wrappedMessageKeys = [
  'ephemeralMessage',
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'documentWithCaptionMessage',
  'editedMessage',
  'deviceSentMessage',
]

function findStickerMessage(message, seen = new Set()) {
  if (!message || typeof message !== 'object' || seen.has(message)) return null
  seen.add(message)

  const content = normalizeMessageContent(message) || message
  if (content.stickerMessage) return content.stickerMessage

  const soundSticker = content.soundStickerMessage?.message
  if (soundSticker) {
    const sticker = findStickerMessage(soundSticker, seen)
    if (sticker) return sticker
  }

  for (const key of wrappedMessageKeys) {
    const nested = content[key]?.message || content[key]
    if (!nested) continue
    const sticker = findStickerMessage(nested, seen)
    if (sticker) return sticker
  }

  return null
}

export function getStickerKind(message) {
  const sticker = findStickerMessage(message)
  if (!sticker) return null
  return sticker.audioMessage ? 'audio' : 'simple'
}
