import { downloadContentFromMessage, normalizeMessageContent } from '@whiskeysockets/baileys'
import sharp from 'sharp'
import { toVideo } from '../lib/converter.js'
import { isAnimatedStickerWebP } from '../lib/sound-sticker.js'

const getStickerPayload = (quoted) => {
  const source = quoted?.vM?.message || quoted?.message || {}
  const normalized = normalizeMessageContent(source) || source
  const sticker = normalized.stickerMessage || normalized.soundStickerMessage?.message?.stickerMessage ||
    quoted?.stickerMessage || quoted?.soundStickerMessage?.message?.stickerMessage ||
    (quoted?.mtype === 'stickerMessage' || quoted?.mtype === 'soundStickerMessage' ? quoted : null)
  return sticker ? { sticker, audio: sticker.audioMessage || null } : null
}

const collectStream = async (media, type) => {
  const stream = await downloadContentFromMessage(media, type)
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}

const handler = async (m, { conn, usedPrefix, command }) => {
  const payload = getStickerPayload(m.quoted)
  if (!payload) return conn.reply(m.chat, `Respondé a un sticker y usa *${usedPrefix}${command}*.`, m)

  await m.react('⏳')
  let audioBuffer
  try {
    let stickerBuffer
    if (typeof m.quoted.download === 'function') {
      try { stickerBuffer = await m.quoted.download() } catch {}
    }
    if (!Buffer.isBuffer(stickerBuffer) || !stickerBuffer.length) {
      stickerBuffer = await collectStream(payload.sticker, 'sticker')
    }
    if (!Buffer.isBuffer(stickerBuffer) || !stickerBuffer.length) throw new Error('No pude descargar el sticker.')

    const animated = isAnimatedStickerWebP(stickerBuffer)
    const audio = payload.audio
    if (audio) {
      try { audioBuffer = await collectStream(audio, 'audio') }
      catch (error) { console.warn('[TO-STICKER-MEDIA] No se pudo descargar el audio incrustado:', error?.message || error) }
    }

    if (command === 'tovideo') {
      if (!animated) throw new Error('Ese sticker no tiene movimiento. Usa toimg para convertirlo en imagen.')
      const converted = await toVideo(stickerBuffer, 'webp')
      try {
        await conn.sendMessage(m.chat, { video: converted.data, mimetype: 'video/mp4', caption: '🎞️ Sticker convertido a video.' }, { quoted: m })
      } finally {
        await converted.delete().catch(() => {})
      }
    } else {
      const image = await sharp(stickerBuffer, { animated: false }).png().toBuffer()
      await conn.sendMessage(m.chat, { image, mimetype: 'image/png', caption: '🖼️ Sticker convertido a imagen.' }, { quoted: m })
    }

    if (audioBuffer?.length) {
      await conn.sendMessage(m.chat, {
        audio: audioBuffer,
        mimetype: audio.mimetype || 'audio/ogg; codecs=opus',
        ptt: Boolean(audio.ptt),
      }, { quoted: m })
    } else if (audio) {
      await conn.reply(m.chat, 'Pude convertir la parte visual, pero WhatsApp no dejó descargar el audio del sticker.', m)
    }
    await m.react('✔️')
  } catch (error) {
    await m.react('✖️').catch(() => {})
    return conn.reply(m.chat, `No pude convertir ese sticker.\n> ${error?.message || error}`, m)
  }
}

handler.help = ['toimg', 'tovideo']
handler.tags = ['tools', 'sticker']
handler.command = ['toimg', 'jpg', 'img', 'tovideo']

export default handler
