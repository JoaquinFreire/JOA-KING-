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

const getQuotedVideo = (quoted) => {
  const source = quoted?.vM?.message || quoted?.message || {}
  const normalized = normalizeMessageContent(source) || source
  return normalized.videoMessage || quoted?.videoMessage ||
    (quoted?.mtype === 'videoMessage' ? quoted : null)
}

const getVideoExtension = (video) => {
  const mime = String(video?.mimetype || '').toLowerCase().split(';')[0]
  const extensions = {
    'video/quicktime': 'mov',
    'video/mp4': 'mp4',
    'video/3gpp': '3gp',
    'video/webm': 'webm',
    'video/x-matroska': 'mkv',
    'video/x-msvideo': 'avi',
  }
  return extensions[mime] || 'mp4'
}

const collectStream = async (media, type) => {
  const stream = await downloadContentFromMessage(media, type)
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}

const convertStickerToVideo = async (buffer, audioBuffer = null) => {
  // Intenta pasar el WebP directamente a FFmpeg para conservar audio si lo tiene.
  // Si falla (build de FFmpeg sin WebP), cae a Sharp -> GIF (sin audio).
  try {
    return await toVideo(buffer, 'webp')
  } catch (webpError) {
    console.warn('[TOVIDEO] FFmpeg no leyó el WebP directamente, usando Sharp->GIF:', webpError?.message || webpError)
    const gifBuffer = await sharp(buffer, { animated: true }).gif({ loop: 0 }).toBuffer()
    return toVideo(gifBuffer, 'gif')
  }
}

const handler = async (m, { conn, usedPrefix, command }) => {
  const quotedVideo = getQuotedVideo(m.quoted)
  const payload = getStickerPayload(m.quoted)
  if (command === 'tovideo' && quotedVideo) {
    await m.react('⏳')
    let converted
    try {
      let sourceBuffer
      if (typeof m.quoted.download === 'function') {
        try { sourceBuffer = await m.quoted.download() } catch {}
      }
      if (!Buffer.isBuffer(sourceBuffer) || !sourceBuffer.length) {
        sourceBuffer = await collectStream(quotedVideo, 'video')
      }
      if (!Buffer.isBuffer(sourceBuffer) || !sourceBuffer.length) throw new Error('No pude descargar el video citado.')
      converted = await toVideo(sourceBuffer, getVideoExtension(quotedVideo))
      await conn.sendMessage(m.chat, {
        video: converted.data,
        mimetype: 'video/mp4',
        caption: '🎞️ Video convertido a MP4; se conservó el audio si el archivo lo tenía.',
      }, { quoted: m })
      await m.react('✔️')
    } catch (error) {
      await m.react('✖️').catch(() => {})
      return conn.reply(m.chat, `No pude convertir ese video.\n> ${error?.message || error}`, m)
    } finally {
      await converted?.delete?.().catch(() => {})
    }
    return
  }

  if (!payload) return conn.reply(m.chat, `Respondé a un sticker${command === 'tovideo' ? ' animado o a un video' : ''} y usa *${usedPrefix}${command}*.`, m)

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
      const converted = await convertStickerToVideo(stickerBuffer)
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
