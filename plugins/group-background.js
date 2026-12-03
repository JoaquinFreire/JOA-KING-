import {
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  proto as baileysProto,
  MEDIA_HKDF_KEY_MAPPING,
  MEDIA_PATH_MAP,
} from '@whiskeysockets/baileys'
import { proto as themeProto } from '@yudzxml/baileys/WAProto/index.js'

const CHAT_THEME_FIELD_TAG = 242 // ProtocolMessage.chatThemeSetting, protobuf field 30
const patchedProtocol = Symbol.for('joaKing.chatThemeProtocolPatched')

// Custom chat wallpapers use a dedicated encryption key domain. Baileys v7
// doesn't include this media type yet, so extend its shared maps before upload.
MEDIA_PATH_MAP['chat-wallpaper'] ||= '/mms/image'
MEDIA_HKDF_KEY_MAPPING['chat-wallpaper'] ||= 'Chat Wallpaper'

const patchChatThemeEncoding = () => {
  const protocol = baileysProto.Message?.ProtocolMessage
  if (!protocol || protocol[patchedProtocol]) return
  const baseEncode = protocol.encode
  protocol.encode = function (message, writer) {
    const encoded = baseEncode.call(this, message, writer)
    if (message?.chatThemeSetting) {
      themeProto.Message.ChatThemeSetting
        .encode(message.chatThemeSetting, encoded.uint32(CHAT_THEME_FIELD_TAG).fork())
        .ldelim()
    }
    return encoded
  }
  protocol[patchedProtocol] = true
}

const toBytes = (value) => {
  if (value instanceof Uint8Array) return value
  if (typeof value === 'string') return Buffer.from(value, 'base64')
  return new Uint8Array()
}

const getImageSource = (m) => {
  if (m.quoted?.mediaType === 'imageMessage') return m.quoted
  if (m.mediaType === 'imageMessage') return m
  return null
}

const applyGroupBackground = async (conn, chatJid, imageBuffer, dimLevel = 0) => {
  if (typeof conn.waUploadToServer !== 'function') {
    throw new Error('La conexión no tiene configurado el cargador multimedia de Baileys.')
  }

  const uploaded = await prepareWAMessageMedia(
    { image: imageBuffer },
    {
      upload: (filePath, options) => conn.waUploadToServer(filePath, { ...options, mediaType: 'chat-wallpaper' }),
      mediaTypeOverride: 'chat-wallpaper',
    },
  )
  const image = uploaded?.imageMessage
  if (!image?.directPath || !image.mediaKey || !image.fileEncSha256 || !image.fileSha256) {
    throw new Error('Baileys no devolvió las claves necesarias para el fondo.')
  }

  patchChatThemeEncoding()
  const setting = {
    settingTimestampMs: Date.now(),
    customImage: {
      directPath: image.directPath,
      mediaKey: toBytes(image.mediaKey),
      fileEncSha256: toBytes(image.fileEncSha256),
      fileSha256: toBytes(image.fileSha256),
      dimLevel,
    },
  }
  const msg = generateWAMessageFromContent(
    chatJid,
    { protocolMessage: { type: 34 } },
    { userJid: conn.user?.id || conn.user?.jid || chatJid },
  )
  if (!msg.message || !msg.key?.id || !msg.message.protocolMessage) {
    throw new Error('No se pudo construir el cambio de fondo del grupo.')
  }

  // The installed Baileys proto predates this field; the patched encoder adds it on the wire.
  msg.message.protocolMessage.chatThemeSetting = setting
  await conn.relayMessage(chatJid, msg.message, {
    messageId: msg.key.id,
    additionalAttributes: { type: 'media', mediatype: 'chat_theme' },
  })
}

const handler = async (m, { conn, command, text = '', isAdmin, isOwner, isROwner, isBotAdmin }) => {
  if (command !== 'edit' || !/^background\s+group(?:\s|$)/i.test(String(text).trim())) return
  if (!m.chat?.endsWith('@g.us')) return conn.reply(m.chat, 'Este comando solo funciona en grupos.', m)
  if (!isAdmin && !isOwner && !isROwner) return conn.reply(m.chat, 'Solo los administradores del grupo pueden cambiar el fondo.', m)
  if (isBotAdmin === false) return conn.reply(m.chat, 'El bot necesita ser administrador del grupo para cambiar el fondo.', m)

  const imageSource = getImageSource(m)
  if (!imageSource) {
    return conn.reply(m.chat, 'Envía una imagen junto con %edit background group o responde a una imagen con ese comando.', m)
  }

  const optionText = String(text).trim().replace(/^background\s+group/i, '').trim()
  const dimMatch = /^(?:dim\s+)?(0(?:\.\d+)?|1(?:\.0+)?)$/i.exec(optionText)
  const dimLevel = dimMatch ? Math.max(0, Math.min(1, Number(dimMatch[1]))) : 0

  try {
    await m.react?.('⏳')
    const image = await imageSource.download()
    if (!image?.length) throw new Error('No pude descargar la imagen del mensaje.')
    await applyGroupBackground(conn, m.chat, image, dimLevel)
    await m.react?.('✅')
    return conn.reply(m.chat, 'Fondo de imagen aplicado al grupo.', m)
  } catch (error) {
    console.error('[BACKGROUND-GROUP]', error?.stack || error)
    await m.react?.('❌')
    return conn.reply(m.chat, `No se pudo cambiar el fondo del grupo: ${error?.message || error}`, m)
  }
}

handler.help = ['edit background group (responde o adjunta una imagen)']
handler.tags = ['group']
handler.command = ['edit']

export { applyGroupBackground, patchChatThemeEncoding }
export default handler
