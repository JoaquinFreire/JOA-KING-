import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import ffmpeg from 'fluent-ffmpeg'
import { fileTypeFromBuffer } from 'file-type'
import protobuf from 'protobufjs/minimal.js'
import { randomBytes } from 'node:crypto'
import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from '@whiskeysockets/baileys'
import { toPTT } from './converter.js'

const AUDIO_STICKER_FIELD = 26
const AUDIO_STICKER_TAG = (AUDIO_STICKER_FIELD << 3) | 2
const STICKER_PREMIUM_FIELD = 24
const STICKER_PREMIUM_TAG = STICKER_PREMIUM_FIELD << 3
const STICKER_AUDIO_ENCODER_PATCH = Symbol.for('joaking.baileys.sticker-audio-encoder')
const AUDIO_STICKER_WRAPPER_FIELD = 134
const AUDIO_STICKER_WRAPPER_TAG = (AUDIO_STICKER_WRAPPER_FIELD << 3) | 2
const MAX_SOUND_STICKER_BYTES = 500 * 1024
const SOUND_STICKER_ACK_TIMEOUT_MS = 30000
const AUDIO_STICKER_PROTO_PATCH = Symbol.for('joaking.baileys.sticker-audio-field-26')
const MESSAGE_AUDIO_STICKER_PATCH = Symbol.for('joaking.baileys.message-sticker-audio-fallback')
const MESSAGE_AUDIO_STICKER_ENCODER_PATCH = Symbol.for('joaking.baileys.message-audio-sticker-encoder')
const { Reader } = protobuf

/**
 * Extend only Baileys' runtime protobuf support for embedded sound stickers
 * and WhatsApp's soundStickerMessage wrapper.
 */
export function enableSoundStickerProtocol() {
  const StickerMessage = proto.Message.StickerMessage
  const Message = proto.Message
  const hasNativeWrapper = Object.hasOwn(Message.prototype, 'soundStickerMessage') && !Message[MESSAGE_AUDIO_STICKER_PATCH]

  // Keep the embedded audio field and WhatsApp's newer sound-sticker wrapper
  // available on Baileys versions whose generated schema predates them.
  if (!hasNativeWrapper && !Message.encode[MESSAGE_AUDIO_STICKER_ENCODER_PATCH]) {
    const originalMessageEncode = Message.encode
    const encodeMessageWithSoundSticker = function (message, writer) {
      const output = originalMessageEncode.call(this, message, writer)
      if (message?.soundStickerMessage?.message) {
        Message.FutureProofMessage.encode(
          message.soundStickerMessage,
          output.uint32(AUDIO_STICKER_WRAPPER_TAG).fork(),
        ).ldelim()
      }
      return output
    }
    Object.defineProperty(encodeMessageWithSoundSticker, MESSAGE_AUDIO_STICKER_ENCODER_PATCH, { value: true })
    Message.encode = encodeMessageWithSoundSticker
  }

  if (!hasNativeWrapper && !Message[MESSAGE_AUDIO_STICKER_PATCH]) {
    Message.prototype.soundStickerMessage = null
    const originalMessageFromObject = Message.fromObject
    Message.fromObject = function fromObjectWithAudioStickerWrapper(value) {
      const message = originalMessageFromObject.call(this, value)
      if (value?.soundStickerMessage) {
        message.soundStickerMessage = Message.FutureProofMessage.fromObject(value.soundStickerMessage)
      }
      return message
    }

    const originalMessageDecode = Message.decode
    Message.decode = function decodeWithAudioStickerWrapper(data, length, endTag) {
      const input = data instanceof Reader
        ? data.buf.subarray(data.pos, length == null ? data.len : data.pos + length)
        : length == null ? data : data.subarray(0, length)
      const reader = Reader.create(input)
      let soundStickerMessage
      while (reader.pos < reader.len) {
        const tag = reader.uint32()
        if ((tag >>> 3) === AUDIO_STICKER_WRAPPER_FIELD && (tag & 7) === 2) {
          soundStickerMessage = Message.FutureProofMessage.decode(reader, reader.uint32())
        } else {
          reader.skipType(tag & 7)
        }
      }
      const message = originalMessageDecode.call(this, data, length, endTag)
      if (soundStickerMessage) message.soundStickerMessage = soundStickerMessage
      return message
    }

    const originalMessageToObject = Message.toObject
    Message.toObject = function toObjectWithAudioStickerWrapper(message, options) {
      const output = originalMessageToObject.call(this, message, options)
      if (message?.soundStickerMessage) {
        output.soundStickerMessage = Message.FutureProofMessage.toObject(message.soundStickerMessage, options)
      }
      return output
    }
    Object.defineProperty(Message, MESSAGE_AUDIO_STICKER_PATCH, { value: true })
  }

  if (Object.hasOwn(StickerMessage.prototype, 'audioMessage') &&
      Object.hasOwn(StickerMessage.prototype, 'premium') &&
      !StickerMessage[AUDIO_STICKER_PROTO_PATCH]) return

  if (!StickerMessage.encode[STICKER_AUDIO_ENCODER_PATCH]) {
    const originalStickerEncode = StickerMessage.encode
    const encodeStickerWithAudio = function (message, writer) {
      const output = originalStickerEncode.call(this, message, writer)
      if (message?.audioMessage) {
        proto.Message.AudioMessage.encode(message.audioMessage, output.uint32(AUDIO_STICKER_TAG).fork()).ldelim()
      }
      if (Number.isInteger(message?.premium)) {
        output.uint32(STICKER_PREMIUM_TAG).int32(message.premium)
      }
      return output
    }
    Object.defineProperty(encodeStickerWithAudio, STICKER_AUDIO_ENCODER_PATCH, { value: true })
    StickerMessage.encode = encodeStickerWithAudio
  }

  if (StickerMessage[AUDIO_STICKER_PROTO_PATCH]) return

  // Baron declares this as `oneof audio { Message.AudioMessage audioMessage = 26; }`.
  // Add the same generated-code behavior to the installed rc14 protobuf without
  // replacing its other WhatsApp schema definitions.
  StickerMessage.prototype.audioMessage = null
  StickerMessage.prototype.premium = null
  Object.defineProperty(StickerMessage.prototype, '_audio', {
    configurable: true,
    get() { return this.audioMessage == null ? undefined : 'audioMessage' },
    set(value) {
      if (value !== 'audioMessage') delete this.audioMessage
    },
  })

  const originalFromObject = StickerMessage.fromObject
  StickerMessage.fromObject = function fromObjectWithAudioSticker(value) {
    const stickerMessage = originalFromObject.call(this, value)
    const audio = value?.audioMessage
    if (audio && !stickerMessage.audioMessage) {
      stickerMessage.audioMessage = proto.Message.AudioMessage.fromObject(audio)
    }
    if (value?.premium != null) stickerMessage.premium = Number(value.premium)
    return stickerMessage
  }

  const originalDecode = StickerMessage.decode
  StickerMessage.decode = function decodeWithAudioSticker(data, length, endTag) {
    const input = data instanceof Reader
      ? data.buf.subarray(data.pos, length == null ? data.len : data.pos + length)
      : length == null ? data : data.subarray(0, length)
    const reader = Reader.create(input)
    let audioMessage
    let premium
    while (reader.pos < reader.len) {
      const tag = reader.uint32()
      if ((tag >>> 3) === AUDIO_STICKER_FIELD && (tag & 7) === 2) {
        audioMessage = proto.Message.AudioMessage.decode(reader, reader.uint32())
      } else if ((tag >>> 3) === STICKER_PREMIUM_FIELD && (tag & 7) === 0) {
        premium = reader.int32()
      } else {
        reader.skipType(tag & 7)
      }
    }

    const stickerMessage = originalDecode.call(this, data, length, endTag)
    if (audioMessage) stickerMessage.audioMessage = audioMessage
    if (premium != null) stickerMessage.premium = premium
    return stickerMessage
  }

  const originalToObject = StickerMessage.toObject
  StickerMessage.toObject = function toObjectWithAudioSticker(message, options) {
    const output = originalToObject.call(this, message, options)
    if (message?.audioMessage) {
      output.audioMessage = proto.Message.AudioMessage.toObject(message.audioMessage, options)
      if (options?.oneofs) output._audio = 'audioMessage'
    }
    if (message?.premium != null) output.premium = message.premium
    return output
  }

  Object.defineProperty(StickerMessage, AUDIO_STICKER_PROTO_PATCH, { value: true })
}

function probe(inputPath) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(inputPath, (error, metadata) => error ? reject(error) : resolve(metadata))
  })
}

function readEmbeddedStickerAudio(messageBytes) {
  const messageReader = Reader.create(messageBytes)
  while (messageReader.pos < messageReader.len) {
    const messageTag = messageReader.uint32()
    if ((messageTag >>> 3) === 26 && (messageTag & 7) === 2) {
      const stickerBytes = messageReader.bytes()
      const stickerReader = Reader.create(stickerBytes)
      let audioMessage
      while (stickerReader.pos < stickerReader.len) {
        const stickerTag = stickerReader.uint32()
        if ((stickerTag >>> 3) === AUDIO_STICKER_FIELD && (stickerTag & 7) === 2) {
          audioMessage = proto.Message.AudioMessage.decode(stickerReader, stickerReader.uint32())
        } else {
          stickerReader.skipType(stickerTag & 7)
        }
      }
      if (audioMessage) return audioMessage
    } else {
      messageReader.skipType(messageTag & 7)
    }
  }
  return null
}

function readWrappedSoundStickerAudio(messageBytes) {
  const messageReader = Reader.create(messageBytes)
  let audioMessage
  let premium
  while (messageReader.pos < messageReader.len) {
    const messageTag = messageReader.uint32()
    if ((messageTag >>> 3) !== AUDIO_STICKER_WRAPPER_FIELD || (messageTag & 7) !== 2) {
      messageReader.skipType(messageTag & 7)
      continue
    }
    const wrapperReader = Reader.create(messageReader.bytes())
    while (wrapperReader.pos < wrapperReader.len) {
      const wrapperTag = wrapperReader.uint32()
      if ((wrapperTag >>> 3) !== 1 || (wrapperTag & 7) !== 2) {
        wrapperReader.skipType(wrapperTag & 7)
        continue
      }
      const nestedMessageReader = Reader.create(wrapperReader.bytes())
      while (nestedMessageReader.pos < nestedMessageReader.len) {
        const nestedMessageTag = nestedMessageReader.uint32()
        if ((nestedMessageTag >>> 3) !== 26 || (nestedMessageTag & 7) !== 2) {
          nestedMessageReader.skipType(nestedMessageTag & 7)
          continue
        }
        const stickerReader = Reader.create(nestedMessageReader.bytes())
        while (stickerReader.pos < stickerReader.len) {
          const stickerTag = stickerReader.uint32()
          if ((stickerTag >>> 3) === AUDIO_STICKER_FIELD && (stickerTag & 7) === 2) {
            audioMessage = proto.Message.AudioMessage.decode(stickerReader, stickerReader.uint32())
          } else if ((stickerTag >>> 3) === STICKER_PREMIUM_FIELD && (stickerTag & 7) === 0) {
            premium = stickerReader.int32()
          } else {
            stickerReader.skipType(stickerTag & 7)
          }
        }
      }
    }
  }
  return audioMessage ? { audioMessage, premium } : null
}

export const MAX_SOUND_STICKER_DURATION_SECONDS = 10
export const DEFAULT_SOUND_STICKER_DURATION_SECONDS = 10
const selectedStickerAudio = new Map()
const SELECTED_AUDIO_TTL_MS = 5 * 60 * 1000

function selectionKey(chat, sender) { return `${chat}:${sender}` }

export function markSoundStickerAudio(chat, sender, buffer) {
  const key = selectionKey(chat, sender)
  const existing = selectedStickerAudio.get(key)
  if (existing) clearTimeout(existing.timer)
  const entry = { buffer, expiresAt: Date.now() + SELECTED_AUDIO_TTL_MS }
  entry.timer = setTimeout(() => selectedStickerAudio.delete(key), SELECTED_AUDIO_TTL_MS)
  entry.timer.unref?.()
  selectedStickerAudio.set(key, entry)
  return entry.expiresAt
}

export function getMarkedSoundStickerAudio(chat, sender) {
  const key = selectionKey(chat, sender)
  const entry = selectedStickerAudio.get(key)
  if (!entry) return null
  if (entry.expiresAt <= Date.now()) {
    clearTimeout(entry.timer)
    selectedStickerAudio.delete(key)
    return null
  }
  return entry.buffer
}

export function clearMarkedSoundStickerAudio(chat, sender) {
  const key = selectionKey(chat, sender)
  const entry = selectedStickerAudio.get(key)
  if (!entry) return false
  clearTimeout(entry.timer)
  selectedStickerAudio.delete(key)
  return true
}

export function isAnimatedStickerWebP(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') return false
  for (let offset = 12; offset + 8 <= buffer.length;) {
    const chunk = buffer.toString('ascii', offset, offset + 4)
    const size = buffer.readUInt32LE(offset + 4)
    if (chunk === 'ANIM' || chunk === 'ANMF') return true
    offset += 8 + size + (size & 1)
  }
  return false
}

export async function normalizeSoundStickerAudio(audioBuffer, { ext = 'ogg', durationSeconds = DEFAULT_SOUND_STICKER_DURATION_SECONDS } = {}) {
  const converted = await toPTT(audioBuffer, ext, durationSeconds, {
    bitrate: '64k', channels: 1, sampleRate: 48000, application: 'voip',
    filter: 'aresample=48000:async=1:first_pts=0',
  })
  try {
    const output = converted?.data
    if (!Buffer.isBuffer(output) || !output.length) throw new Error('FFmpeg no genero el audio del sticker.')
    if (output.length > MAX_SOUND_STICKER_BYTES) throw new Error('El audio convertido supera los 500 KB.')
    return output
  } finally {
    await converted?.delete?.().catch(() => {})
  }
}

export async function getSoundStickerMediaDuration(mediaBuffer) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'joaking-sound-duration-'))
  const mediaPath = path.join(directory, 'media.input')
  try {
    await writeFile(mediaPath, mediaBuffer)
    const metadata = await probe(mediaPath)
    const duration = metadata.streams?.find(stream => stream.codec_type === 'video')?.duration ?? metadata.format?.duration
    return Number.isFinite(Number(duration)) && Number(duration) > 0 ? Number(duration) : MAX_SOUND_STICKER_DURATION_SECONDS
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {})
  }
}

export async function extractSoundStickerAudio(videoBuffer, { durationSeconds = DEFAULT_SOUND_STICKER_DURATION_SECONDS } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'joaking-sound-sticker-'))
  const inputPath = path.join(directory, 'video.input')
  try {
    await writeFile(inputPath, videoBuffer)
    const metadata = await probe(inputPath)
    if (!metadata.streams?.some(stream => stream.codec_type === 'audio')) return null
    const type = await fileTypeFromBuffer(videoBuffer)
    const videoDuration = Number(metadata.streams?.find(stream => stream.codec_type === 'video')?.duration ?? metadata.format?.duration)
    const maxDuration = Number(durationSeconds) > 0 ? Number(durationSeconds) : DEFAULT_SOUND_STICKER_DURATION_SECONDS
    const clipDuration = Number.isFinite(videoDuration) && videoDuration > 0 ? Math.min(videoDuration, maxDuration) : maxDuration
    return await normalizeSoundStickerAudio(videoBuffer, { ext: type?.ext || 'mp4', durationSeconds: clipDuration })
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {})
  }
}

async function getSoundStickerAudioSeconds(audioBuffer) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'joaking-sound-duration-'))
  const audioPath = path.join(directory, 'audio.ogg')
  try {
    await writeFile(audioPath, audioBuffer)
    const metadata = await probe(audioPath)
    const duration = metadata.streams?.find(stream => stream.codec_type === 'audio')?.duration ?? metadata.format?.duration
    return Number.isFinite(Number(duration)) ? Number(duration) : undefined
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {})
  }
}

/** Uploads the audio with Baileys' media encryption and embeds its proto in a sticker. */
export async function sendSoundSticker(conn, chat, stickerBuffer, audioBuffer, options = {}) {
  if (typeof conn.waUploadToServer !== 'function' || typeof conn.relayMessage !== 'function' || typeof conn.waitForMessage !== 'function') {
    throw new Error('Esta conexión de Baileys no permite enviar y confirmar el sticker sonoro.')
  }

  enableSoundStickerProtocol()
  const mediaOptions = {
    upload: conn.waUploadToServer,
    logger: conn.logger || console,
    options: conn.config?.options,
  }
  const [preparedSticker, preparedAudio, audioDuration] = await Promise.all([
    prepareWAMessageMedia({
      sticker: stickerBuffer,
      isAnimated: options.isAnimated !== false,
    }, mediaOptions),
    prepareWAMessageMedia({
      audio: audioBuffer,
      mimetype: 'audio/ogg; codecs=opus',
    }, mediaOptions),
    getSoundStickerAudioSeconds(audioBuffer).catch(() => undefined),
  ])
  if (!preparedSticker?.stickerMessage) {
    throw new Error('Baileys no pudo preparar el WebP del sticker.')
  }
  if (!preparedAudio?.audioMessage?.mediaKey || !preparedAudio.audioMessage.directPath) {
    throw new Error('Baileys no pudo preparar el audio cifrado para el sticker.')
  }

  const audioMessage = proto.Message.AudioMessage.fromObject(preparedAudio.audioMessage)
  const durationSeconds = audioDuration ?? audioMessage.seconds
  if (Number.isFinite(durationSeconds) && durationSeconds > 0) audioMessage.seconds = Math.max(1, Math.round(durationSeconds))
  preparedSticker.stickerMessage.audioMessage = audioMessage
  const premium = options.premium !== false
  const legacyField26 = options.legacyField26 === true || !premium
  if (premium) preparedSticker.stickerMessage.premium = 1
  const messageSecret = randomBytes(32)
  const outgoing = generateWAMessageFromContent(chat, {
    messageContextInfo: { messageSecret },
    stickerMessage: preparedSticker.stickerMessage,
  }, {
    quoted: options.quoted,
    userJid: conn.user?.id,
    messageId: options.messageId,
    timestamp: new Date(),
  })
  const stickerMessage = outgoing.message.stickerMessage
  if (!legacyField26) {
    delete outgoing.message.stickerMessage
    outgoing.message.soundStickerMessage = proto.Message.FutureProofMessage.create({
      message: proto.Message.create({ stickerMessage }),
    })
    // Baileys checks stickerMessage to label the encrypted payload as a sticker.
    // The protobuf encoder only writes own fields, so the audio stays in wrapper 134.
    Object.setPrototypeOf(outgoing.message, Object.create(Object.getPrototypeOf(outgoing.message), {
      stickerMessage: { value: stickerMessage },
    }))
  }

  // Verify the exact full Message relayMessage will serialize. This catches a
  // field lost during message generation before it can become a plain sticker.
  let wireBytes = proto.Message.encode(outgoing.message).finish()
  const wrappedStickerAudio = legacyField26 ? null : readWrappedSoundStickerAudio(wireBytes)
  let wireAudio = legacyField26 ? readEmbeddedStickerAudio(wireBytes) : wrappedStickerAudio?.audioMessage || readEmbeddedStickerAudio(wireBytes)
  let sendFormat = legacyField26 ? 'stickerMessage#26 requested' : 'soundStickerMessage#134'
  const validAudio = audio => Boolean(audio?.mediaKey && audio.directPath && audio.mimetype === 'audio/ogg; codecs=opus')
  if (!legacyField26 && (!validAudio(wireAudio) || (premium && wrappedStickerAudio?.premium !== 1))) {
    const fallbackMessage = proto.Message.create({
      messageContextInfo: { messageSecret },
      stickerMessage,
    })
    const fallbackBytes = proto.Message.encode(fallbackMessage).finish()
    const fallbackAudio = readEmbeddedStickerAudio(fallbackBytes)
    if (validAudio(fallbackAudio)) {
      outgoing.message = fallbackMessage
      wireBytes = fallbackBytes
      wireAudio = fallbackAudio
      sendFormat = 'stickerMessage#26 fallback'
      console.warn('[SOUND STICKER] El runtime no conservó el wrapper 134; envío el sticker sonoro compatible con el campo 26.')
    }
  }
  if (!validAudio(wireAudio)) {
    const sourceAudio = stickerMessage.audioMessage
    const describe = audio => audio ? {
      present: true,
      mediaKey: Boolean(audio.mediaKey),
      directPath: Boolean(audio.directPath),
      ptt: audio.ptt,
      seconds: audio.seconds,
    } : { present: false }
    throw new Error(`El protobuf final no conserva audio StickerMessage.audioMessage#26 ni en wrapper ni en fallback. source=${JSON.stringify(describe(sourceAudio))} wire=${JSON.stringify(describe(wireAudio))} messageBytes=${wireBytes.length}`)
  }
  console.info(`[SOUND STICKER] protobuf OK formato=${sendFormat} audio=StickerMessage.audioMessage#26 segundos=${wireAudio.seconds || 0} premium=${wrappedStickerAudio?.premium ?? 'sin premium'} bytes=${wireBytes.length}`)

  const messageId = outgoing.key.id
  const [ack] = await Promise.all([
    conn.waitForMessage(messageId, SOUND_STICKER_ACK_TIMEOUT_MS),
    conn.relayMessage(chat, outgoing.message, { messageId }),
  ])
  if (ack?.tag !== 'ack' || ack.attrs?.class !== 'message') {
    throw new Error('WhatsApp no confirmó el sticker sonoro. Revisá el chat antes de volver a enviarlo.')
  }
  if (ack.attrs.error) {
    throw new Error(`WhatsApp rechazó el sticker sonoro (código ${ack.attrs.error}).`)
  }
  console.info(`[SOUND STICKER] WhatsApp confirmó el envío id=${messageId} audio=${wireAudio.seconds || 0}s`)
  return outgoing
}
