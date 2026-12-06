import protobuf from 'protobufjs/minimal.js'
import { proto } from '@whiskeysockets/baileys'

const { Reader } = protobuf
const MESSAGE_WRAPPER_FIELD = 134
const MESSAGE_DECODER_PATCH = Symbol.for('joaking.sharecode.antisticker.wrapper-decoder')
const STICKER_DECODER_PATCH = Symbol.for('joaking.sharecode.antisticker.audio-decoder')
const wrappedMessageKeys = [
  'ephemeralMessage',
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'documentWithCaptionMessage',
  'editedMessage',
  'deviceSentMessage',
]

function patchAudioStickerDecoders() {
  const Message = proto.Message
  const StickerMessage = Message.StickerMessage

  if (!Object.hasOwn(Message.prototype, 'soundStickerMessage') && !Message[MESSAGE_DECODER_PATCH]) {
    Message.prototype.soundStickerMessage = null
    const originalDecode = Message.decode
    Message.decode = function decodeWithSoundSticker(data, length, endTag) {
      const input = data instanceof Reader
        ? data.buf.subarray(data.pos, length == null ? data.len : data.pos + length)
        : length == null ? data : data.subarray(0, length)
      const reader = Reader.create(input)
      let soundStickerMessage
      while (reader.pos < reader.len) {
        const tag = reader.uint32()
        if ((tag >>> 3) === MESSAGE_WRAPPER_FIELD && (tag & 7) === 2) {
          soundStickerMessage = Message.FutureProofMessage.decode(reader, reader.uint32())
        } else {
          reader.skipType(tag & 7)
        }
      }
      const message = originalDecode.call(this, data, length, endTag)
      if (soundStickerMessage) message.soundStickerMessage = soundStickerMessage
      return message
    }
    Object.defineProperty(Message, MESSAGE_DECODER_PATCH, { value: true })
  }

  if (!Object.hasOwn(StickerMessage.prototype, 'audioMessage') && !StickerMessage[STICKER_DECODER_PATCH]) {
    StickerMessage.prototype.audioMessage = null
    const originalDecode = StickerMessage.decode
    StickerMessage.decode = function decodeWithStickerAudio(data, length, endTag) {
      const input = data instanceof Reader
        ? data.buf.subarray(data.pos, length == null ? data.len : data.pos + length)
        : length == null ? data : data.subarray(0, length)
      const reader = Reader.create(input)
      let audioMessage
      while (reader.pos < reader.len) {
        const tag = reader.uint32()
        if ((tag >>> 3) === 26 && (tag & 7) === 2) {
          audioMessage = Message.AudioMessage.decode(reader, reader.uint32())
        } else {
          reader.skipType(tag & 7)
        }
      }
      const sticker = originalDecode.call(this, data, length, endTag)
      if (audioMessage) sticker.audioMessage = audioMessage
      return sticker
    }
    Object.defineProperty(StickerMessage, STICKER_DECODER_PATCH, { value: true })
  }
}

function stickerKind(message, seen = new Set()) {
  if (!message || typeof message !== 'object' || seen.has(message)) return null
  seen.add(message)

  if (message.stickerMessage) {
    return message.stickerMessage.audioMessage ? 'audio' : 'simple'
  }

  const soundSticker = message.soundStickerMessage?.message
  if (soundSticker) {
    const kind = stickerKind(soundSticker, seen)
    if (kind) return kind
  }

  for (const key of wrappedMessageKeys) {
    const nested = message[key]?.message || message[key]
    if (!nested) continue
    const kind = stickerKind(nested, seen)
    if (kind) return kind
  }
  return null
}

patchAudioStickerDecoders()

const handler = async (m, { conn, command, args, chat, isAdmin, isOwner, isROwner }) => {
  const action = String(command || '').toLowerCase()
  if (!['on', 'off'].includes(action) || String(args[0] || '').toLowerCase() !== 'antisticker') return
  if (!m.isGroup) return conn.reply(m.chat, 'Este ajuste solo se puede usar en grupos.', m)
  if (!isAdmin && !isOwner && !isROwner) return conn.reply(m.chat, 'Solo un administrador puede cambiar Anti-Sticker.', m)

  const variant = String(args[1] || '').toLowerCase()
  if (!['', 'audio', 'simple'].includes(variant)) {
    return conn.reply(m.chat, 'Usa on/off antisticker [audio|simple].', m)
  }
  const settings = chat || (global.db.data.chats[m.chat] || (global.db.data.chats[m.chat] = {}))
  const currentMode = ['all', 'audio', 'simple'].includes(settings.antiStickerMode)
    ? settings.antiStickerMode
    : 'off'
  let nextMode = currentMode
  if (action === 'on') nextMode = variant || 'all'
  else if (!variant) nextMode = 'off'
  else if (currentMode === 'all') nextMode = variant === 'audio' ? 'simple' : 'audio'
  else if (currentMode === variant) nextMode = 'off'
  if (nextMode === currentMode) return conn.reply(m.chat, `Anti-Sticker ya está en modo ${currentMode}.`, m)

  settings.antiStickerMode = nextMode
  await global.db.write()
  const descriptions = {
    off: 'desactivado',
    all: 'bloquea stickers con y sin audio',
    audio: 'bloquea solo stickers con audio',
    simple: 'bloquea solo stickers sin audio',
  }
  return conn.reply(m.chat, `Anti-Sticker ${descriptions[nextMode]}.`, m)
}

handler.before = async (m, { conn, chat, isBotAdmin }) => {
  if (!m?.isGroup || !m.key?.id || m.fromMe || m.key.fromMe) return
  const mode = chat?.antiStickerMode
  if (!['all', 'audio', 'simple'].includes(mode)) return

  const kind = stickerKind(m.message)
  if (!kind || (mode !== 'all' && mode !== kind) || !isBotAdmin) return
  try {
    await conn.sendMessage(m.chat, { delete: m.key })
  } catch (error) {
    console.error('[ANTISTICKER SHARECODE] No se pudo borrar el sticker:', error)
  }
  return true
}

handler.help = ['on antisticker', 'off antisticker', 'on antisticker audio', 'off antisticker audio', 'on antisticker simple', 'off antisticker simple']
handler.tags = ['group']
handler.command = ['on', 'off']

export default handler
