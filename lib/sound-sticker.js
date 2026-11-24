import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import ffmpeg from 'fluent-ffmpeg'
import { fileTypeFromBuffer } from 'file-type'
import protobuf from 'protobufjs/minimal.js'
import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from '@whiskeysockets/baileys'
import { toPTT } from './converter.js'

const AUDIO_STICKER_FIELD = 26
const AUDIO_STICKER_TAG = (AUDIO_STICKER_FIELD << 3) | 2
const MAX_SOUND_STICKER_BYTES = 500 * 1024
const AUDIO_STICKER_PROTO_PATCH = Symbol.for('joaking.baileys.sticker-audio-field-26')
const MESSAGE_AUDIO_STICKER_PATCH = Symbol.for('joaking.baileys.message-sticker-audio-fallback')
const { Reader } = protobuf

/**
 * Baileys rc14's StickerMessage protobuf predates WhatsApp's embedded sound
 * sticker field. Extend only its runtime encoder/converter, leaving the rest
 * of the installed Baileys version and message pipeline intact.
 */
export function enableSoundStickerProtocol() {
  const StickerMessage = proto.Message.StickerMessage
  const Message = proto.Message

  // Some Baileys builds retain a reference to the original nested encoder.
  // Append a complete second stickerMessage field as a fallback; protobuf
  // decoders either merge duplicate singular messages or keep the last one.
  // The complete duplicate always carries both the WebP metadata and audio.
  if (!Message[MESSAGE_AUDIO_STICKER_PATCH]) {
    const originalMessageEncode = Message.encode
    Message.encode = function encodeMessageWithSoundSticker(message, writer) {
      const output = originalMessageEncode.call(this, message, writer)
      if (message?.stickerMessage?.audioMessage) {
        const stickerBytes = StickerMessage.encode(message.stickerMessage).finish()
        output.uint32((26 << 3) | 2).bytes(stickerBytes)
      }
      return output
    }
    Object.defineProperty(Message, MESSAGE_AUDIO_STICKER_PATCH, { value: true })
  }

  if (StickerMessage[AUDIO_STICKER_PROTO_PATCH]) return

  // Baron declares this as `oneof audio { Message.AudioMessage audioMessage = 26; }`.
  // Add the same generated-code behavior to the installed rc14 protobuf without
  // replacing its other WhatsApp schema definitions.
  StickerMessage.prototype.audioMessage = null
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
    return stickerMessage
  }

  const originalDecode = StickerMessage.decode
  StickerMessage.decode = function decodeWithAudioSticker(data, length, endTag) {
    const input = data instanceof Reader
      ? data.buf.subarray(data.pos, length == null ? data.len : data.pos + length)
      : length == null ? data : data.subarray(0, length)
    const reader = Reader.create(input)
    let audioMessage
    while (reader.pos < reader.len) {
      const tag = reader.uint32()
      if ((tag >>> 3) === AUDIO_STICKER_FIELD && (tag & 7) === 2) {
        audioMessage = proto.Message.AudioMessage.decode(reader, reader.uint32())
      } else {
        reader.skipType(tag & 7)
      }
    }

    const stickerMessage = originalDecode.call(this, data, length, endTag)
    if (audioMessage) stickerMessage.audioMessage = audioMessage
    return stickerMessage
  }

  const originalEncode = StickerMessage.encode
  StickerMessage.encode = function encodeWithAudioSticker(message, writer) {
    const output = originalEncode.call(this, message, writer)
    if (message?.audioMessage) {
      proto.Message.AudioMessage.encode(message.audioMessage, output.uint32(AUDIO_STICKER_TAG).fork()).ldelim()
    }
    return output
  }

  const originalToObject = StickerMessage.toObject
  StickerMessage.toObject = function toObjectWithAudioSticker(message, options) {
    const output = originalToObject.call(this, message, options)
    if (message?.audioMessage) {
      output.audioMessage = proto.Message.AudioMessage.toObject(message.audioMessage, options)
      if (options?.oneofs) output._audio = 'audioMessage'
    }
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

/** Returns null when the input video has no audio track. */
export async function extractSoundStickerAudio(videoBuffer, { durationSeconds = 4 } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'joaking-sound-sticker-'))
  const inputPath = path.join(directory, 'video.input')
  let converted

  try {
    await writeFile(inputPath, videoBuffer)
    const metadata = await probe(inputPath)
    const hasAudio = metadata.streams?.some(stream => stream.codec_type === 'audio')
    if (!hasAudio) return null

    const type = await fileTypeFromBuffer(videoBuffer)
    converted = await toPTT(videoBuffer, type?.ext || 'mp4', durationSeconds, {
      bitrate: '64k',
      channels: 1,
      sampleRate: 48000,
    })
    const audioBuffer = converted?.data
    if (!Buffer.isBuffer(audioBuffer) || !audioBuffer.length) throw new Error('FFmpeg no generó el audio del sticker.')
    if (audioBuffer.length > MAX_SOUND_STICKER_BYTES) {
      throw new Error('El audio convertido supera los 500 KB.')
    }
    return audioBuffer
  } finally {
    await converted?.delete?.().catch(() => {})
    await rm(directory, { recursive: true, force: true }).catch(() => {})
  }
}

/** Uploads the audio with Baileys' media encryption and embeds its proto in a sticker. */
export async function sendSoundSticker(conn, chat, stickerBuffer, audioBuffer, options = {}) {
  if (typeof conn.waUploadToServer !== 'function' || typeof conn.relayMessage !== 'function') {
    throw new Error('Esta conexión de Baileys no expone la subida cifrada y el envío de protocolo necesarios para el sticker sonoro.')
  }

  enableSoundStickerProtocol()
  const mediaOptions = {
    upload: conn.waUploadToServer,
    logger: conn.logger || console,
    options: conn.config?.options,
  }
  const [preparedSticker, preparedAudio] = await Promise.all([
    prepareWAMessageMedia({
      sticker: stickerBuffer,
      isAnimated: true,
    }, mediaOptions),
    prepareWAMessageMedia({
      audio: audioBuffer,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true,
    }, mediaOptions),
  ])
  if (!preparedSticker?.stickerMessage) {
    throw new Error('Baileys no pudo preparar el WebP del sticker.')
  }
  if (!preparedAudio?.audioMessage?.mediaKey || !preparedAudio.audioMessage.directPath) {
    throw new Error('Baileys no pudo preparar el audio cifrado para el sticker.')
  }

  preparedSticker.stickerMessage.audioMessage = proto.Message.AudioMessage.fromObject(preparedAudio.audioMessage)
  const outgoing = generateWAMessageFromContent(chat, preparedSticker, {
    quoted: options.quoted,
    userJid: conn.user?.id,
    messageId: options.messageId,
    timestamp: new Date(),
  })
  if (!outgoing?.message?.stickerMessage?.audioMessage) {
    throw new Error('El mensaje generado perdió el audio antes de enviarse.')
  }

  // Verify the exact full Message relayMessage will serialize. This catches a
  // field lost during message generation before it can become a plain sticker.
  const wireBytes = proto.Message.encode(outgoing.message).finish()
  const wireAudio = readEmbeddedStickerAudio(wireBytes)
  if (!wireAudio?.mediaKey || !wireAudio.directPath || wireAudio.ptt !== true) {
    const sourceAudio = outgoing.message.stickerMessage.audioMessage
    const describe = audio => audio ? {
      present: true,
      mediaKey: Boolean(audio.mediaKey),
      directPath: Boolean(audio.directPath),
      ptt: audio.ptt,
      seconds: audio.seconds,
    } : { present: false }
    throw new Error(`El protobuf final no conserva StickerMessage.audioMessage (campo 26). source=${JSON.stringify(describe(sourceAudio))} wire=${JSON.stringify(describe(wireAudio))} messageBytes=${wireBytes.length}`)
  }
  console.info(`[SOUND STICKER] protobuf OK campo=StickerMessage.audioMessage#26 segundos=${wireAudio.seconds || 0} bytes=${wireBytes.length}`)

  await conn.relayMessage(chat, outgoing.message, { messageId: outgoing.key.id })
  console.info(`[SOUND STICKER] relay enviado id=${outgoing.key.id} mediatype=sticker audio=${wireAudio.seconds || 0}s ptt=${wireAudio.ptt === true}`)
  return outgoing
}
