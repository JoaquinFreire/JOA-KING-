import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from '@whiskeysockets/baileys'
import { isAnimatedStickerWebP } from './sound-sticker.js'

export const sendStickerReaction = async (conn, chat, parentMessageKey, saved) => {
  const buffer = Buffer.from(saved?.data || '', 'base64')
  if (!buffer.length) throw new Error('El sticker guardado está dañado. Guardalo otra vez.')
  if (!parentMessageKey?.id) throw new Error('No pude identificar el mensaje que recibirá la reacción.')
  if (typeof conn.waUploadToServer !== 'function') {
    throw new Error('Baileys no tiene disponible la subida de stickers en esta conexión.')
  }

  const isAnimated = Boolean(saved.animated) || isAnimatedStickerWebP(buffer)
  const prepared = await prepareWAMessageMedia({ sticker: buffer, isAnimated }, {
    upload: conn.waUploadToServer,
    logger: conn.logger || console,
    options: conn.config?.options,
  })
  if (!prepared?.stickerMessage?.mediaKey || !prepared.stickerMessage.directPath) {
    throw new Error('Baileys no pudo preparar el sticker guardado para enviarlo.')
  }

  const outgoing = generateWAMessageFromContent(chat, {
    messageContextInfo: {
      messageAssociation: {
        associationType: 11,
        parentMessageKey,
      },
    },
    stickerMessage: prepared.stickerMessage,
  }, {
    userJid: conn.user?.id || conn.user?.jid,
    timestamp: new Date(),
  })

  const wireMessage = proto.Message.encode(outgoing.message).finish()
  const decodedMessage = proto.Message.decode(wireMessage)
  const association = decodedMessage.messageContextInfo?.messageAssociation
  if (association?.associationType !== 11 || association.parentMessageKey?.id !== parentMessageKey.id) {
    throw new Error('El protobuf de Baileys no conservó la asociación STICKER_ANNOTATION (11).')
  }
  if (!decodedMessage.stickerMessage?.mediaKey || !decodedMessage.stickerMessage.directPath) {
    throw new Error('El protobuf de Baileys no conservó los datos del sticker subido.')
  }

  await conn.relayMessage(chat, outgoing.message, { messageId: outgoing.key.id })
  return outgoing
}
